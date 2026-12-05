/*
 * Seeed XIAO ESP32S3 Sense — WiFi MJPEG camera server for Twitch relay.
 * Forwards skid-steer drive commands over UART to the ITEAD motor ESP.
 *
 * Endpoints:
 *   GET  /stream  multipart MJPEG (ffmpeg / browser)
 *   GET  /        single JPEG snapshot
 *   GET  /status  JSON status (incl. last drive command)
 *   POST /drive   body "V1 <l> <r>" or {"left":..,"right":..}
 *   POST /ota     raw firmware.bin + header X-OTA-Password (LAN only)
 * Also: ArduinoOTA on UDP/TCP 3232 (hostname OTA_HOSTNAME).
 */
#include "esp_camera.h"
#include <WiFi.h>
#include <ArduinoOTA.h>
#include <Update.h>
#include "esp_http_server.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "camera_pins.h"
#include "motor_link.h"
#include "wifi_secrets.h"

#ifndef OTA_HOSTNAME
#define OTA_HOSTNAME "robot-sense"
#endif
#ifndef OTA_PASSWORD
#error "OTA_PASSWORD missing — regenerate wifi_secrets.h via flash-esp32.sh"
#endif

// SVGA on PSRAM; JPEG quality number higher = smaller frames / steadier WiFi.
static framesize_t FRAME_SIZE = FRAMESIZE_SVGA;  // 800x600
static const int JPEG_QUALITY = 14;              // higher = smaller files
static const uint32_t TARGET_FRAME_MS = 66;       // ~15 fps
static const uint16_t HTTP_PORT = 81;
/** Separate server so /drive stays responsive while MJPEG clients hold /stream. */
static const uint16_t DRIVE_HTTP_PORT = 82;

httpd_handle_t stream_httpd = NULL;
httpd_handle_t drive_httpd = NULL;

static float last_left = 0.0f;
static float last_right = 0.0f;
static bool last_drive_ok = false;
static uint32_t last_drive_ms = 0;
static char usb_line[64];
static size_t usb_line_len = 0;

static float clampf(float v, float lo, float hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/** Normalize and send V1 line to the motor board over Serial1. */
static bool send_drive(float left, float right) {
  left = clampf(left, -1.0f, 1.0f);
  right = clampf(right, -1.0f, 1.0f);
  last_left = left;
  last_right = right;
  last_drive_ok = true;
  last_drive_ms = millis();
  Serial1.printf("V1 %.3f %.3f\n", left, right);
  Serial.printf("drive → motor L=%.3f R=%.3f\n", left, right);
  return true;
}

static bool parse_v1_line(const char *line, float *left, float *right) {
  float l = 0.0f, r = 0.0f;
  if (sscanf(line, "V1 %f %f", &l, &r) == 2) {
    *left = l;
    *right = r;
    return true;
  }
  return false;
}

/** Parse "V1 …" or JSON {"left":…,"right":…}. */
static bool parse_drive_body(const char *body, float *left, float *right) {
  while (*body == ' ' || *body == '\t' || *body == '\n' || *body == '\r') {
    body++;
  }
  if (parse_v1_line(body, left, right)) {
    return true;
  }
  // Minimal JSON: look for "left" and "right" numbers
  const char *lp = strstr(body, "\"left\"");
  const char *rp = strstr(body, "\"right\"");
  if (!lp || !rp) return false;
  lp = strchr(lp, ':');
  rp = strchr(rp, ':');
  if (!lp || !rp) return false;
  *left = strtof(lp + 1, nullptr);
  *right = strtof(rp + 1, nullptr);
  return true;
}

static void feed_usb_char(char c) {
  if (c == '\r') return;
  if (c == '\n') {
    if (usb_line_len > 0) {
      usb_line[usb_line_len] = '\0';
      float l, r;
      if (parse_v1_line(usb_line, &l, &r)) {
        send_drive(l, r);
      } else {
        Serial.printf("usb ignore: %s\n", usb_line);
      }
      usb_line_len = 0;
    }
    return;
  }
  if (usb_line_len + 1 < sizeof(usb_line)) {
    usb_line[usb_line_len++] = c;
  } else {
    usb_line_len = 0;
  }
}

static esp_err_t stream_handler(httpd_req_t *req) {
  camera_fb_t *fb = NULL;
  esp_err_t res = ESP_OK;
  char part_buf[128];

  static const char *STREAM_CONTENT_TYPE =
      "multipart/x-mixed-replace;boundary=frame";
  static const char *STREAM_BOUNDARY = "\r\n--frame\r\n";
  static const char *STREAM_PART =
      "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

  httpd_resp_set_type(req, STREAM_CONTENT_TYPE);
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store, no-cache");
  httpd_resp_set_hdr(req, "X-Framerate", "15");

  while (true) {
    uint32_t t0 = millis();

    fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println("Camera capture failed");
      delay(20);
      continue;
    }

    if (httpd_resp_send_chunk(req, STREAM_BOUNDARY, strlen(STREAM_BOUNDARY)) !=
        ESP_OK) {
      esp_camera_fb_return(fb);
      res = ESP_FAIL;
      break;
    }

    size_t hlen = snprintf(part_buf, sizeof(part_buf), STREAM_PART, fb->len);
    if (httpd_resp_send_chunk(req, part_buf, hlen) != ESP_OK) {
      esp_camera_fb_return(fb);
      res = ESP_FAIL;
      break;
    }

    if (httpd_resp_send_chunk(req, (const char *)fb->buf, fb->len) != ESP_OK) {
      esp_camera_fb_return(fb);
      res = ESP_FAIL;
      break;
    }

    esp_camera_fb_return(fb);

    // Yield so the drive httpd task on the other core can run.
    uint32_t elapsed = millis() - t0;
    if (elapsed < TARGET_FRAME_MS) {
      vTaskDelay(pdMS_TO_TICKS(TARGET_FRAME_MS - elapsed));
    } else {
      vTaskDelay(1);
    }
  }

  return res;
}

static esp_err_t capture_handler(httpd_req_t *req) {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  esp_err_t res =
      httpd_resp_send(req, (const char *)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return res;
}

static void stop_http_servers_for_ota() {
  if (stream_httpd) {
    httpd_stop(stream_httpd);
    stream_httpd = NULL;
  }
  if (drive_httpd) {
    httpd_stop(drive_httpd);
    drive_httpd = NULL;
  }
}

static esp_err_t status_handler(httpd_req_t *req) {
  char json[400];
  snprintf(json, sizeof(json),
           "{\"ip\":\"%s\",\"rssi\":%d,\"port\":%u,\"stream\":\"/stream\","
           "\"motor_uart\":true,\"ota\":{\"hostname\":\"%s\",\"http\":\"/ota\","
           "\"arduino_ota\":3232},\"drive\":{\"ok\":%s,\"left\":%.3f,\"right\":%.3f,"
           "\"age_ms\":%lu}}",
           WiFi.localIP().toString().c_str(), WiFi.RSSI(), HTTP_PORT, OTA_HOSTNAME,
           last_drive_ok ? "true" : "false", last_left, last_right,
           last_drive_ok ? (unsigned long)(millis() - last_drive_ms) : 0UL);
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  return httpd_resp_send(req, json, HTTPD_RESP_USE_STRLEN);
}

/** POST raw .bin with header X-OTA-Password. LAN only — do not proxy publicly. */
static esp_err_t ota_handler(httpd_req_t *req) {
  char pwd[64] = {0};
  if (httpd_req_get_hdr_value_str(req, "X-OTA-Password", pwd, sizeof(pwd)) !=
          ESP_OK ||
      strcmp(pwd, OTA_PASSWORD) != 0) {
    httpd_resp_set_status(req, "401 Unauthorized");
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(req, "{\"ok\":false,\"error\":\"bad password\"}",
                           HTTPD_RESP_USE_STRLEN);
  }

  int total = req->content_len;
  if (total <= 0) {
    httpd_resp_set_status(req, "400 Bad Request");
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(req, "{\"ok\":false,\"error\":\"empty body\"}",
                           HTTPD_RESP_USE_STRLEN);
  }

  Serial.printf("HTTP OTA: %d bytes\n", total);
  // Free MJPEG workers/RAM; keep this drive server alive until we reply + reboot.
  if (stream_httpd) {
    httpd_stop(stream_httpd);
    stream_httpd = NULL;
  }

  if (!Update.begin((size_t)total)) {
    Update.printError(Serial);
    httpd_resp_set_status(req, "500 Internal Server Error");
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(req, "{\"ok\":false,\"error\":\"Update.begin failed\"}",
                           HTTPD_RESP_USE_STRLEN);
  }

  char buf[1436];
  int remaining = total;
  while (remaining > 0) {
    int to_read = remaining > (int)sizeof(buf) ? (int)sizeof(buf) : remaining;
    int r = httpd_req_recv(req, buf, to_read);
    if (r == HTTPD_SOCK_ERR_TIMEOUT) {
      continue;
    }
    if (r <= 0) {
      Update.abort();
      httpd_resp_send_408(req);
      return ESP_FAIL;
    }
    if (Update.write((uint8_t *)buf, r) != (size_t)r) {
      Update.printError(Serial);
      Update.abort();
      httpd_resp_set_status(req, "500 Internal Server Error");
      httpd_resp_set_type(req, "application/json");
      return httpd_resp_send(req, "{\"ok\":false,\"error\":\"write failed\"}",
                             HTTPD_RESP_USE_STRLEN);
    }
    remaining -= r;
  }

  if (!Update.end(true)) {
    Update.printError(Serial);
    httpd_resp_set_status(req, "500 Internal Server Error");
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(req, "{\"ok\":false,\"error\":\"Update.end failed\"}",
                           HTTPD_RESP_USE_STRLEN);
  }

  httpd_resp_set_type(req, "application/json");
  httpd_resp_send(req, "{\"ok\":true,\"rebooting\":true}", HTTPD_RESP_USE_STRLEN);
  Serial.println("HTTP OTA ok — rebooting");
  delay(400);
  ESP.restart();
  return ESP_OK;
}

static esp_err_t drive_options_handler(httpd_req_t *req) {
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Methods", "POST, OPTIONS");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Headers", "Content-Type");
  httpd_resp_set_status(req, "204 No Content");
  return httpd_resp_send(req, NULL, 0);
}

static esp_err_t drive_handler(httpd_req_t *req) {
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

  char body[128];
  int total = req->content_len;
  if (total <= 0 || total >= (int)sizeof(body)) {
    httpd_resp_set_status(req, "400 Bad Request");
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(req, "{\"ok\":false,\"error\":\"bad body\"}",
                           HTTPD_RESP_USE_STRLEN);
  }

  int received = 0;
  while (received < total) {
    int r = httpd_req_recv(req, body + received, total - received);
    if (r <= 0) {
      httpd_resp_send_408(req);
      return ESP_FAIL;
    }
    received += r;
  }
  body[received] = '\0';

  float left = 0.0f, right = 0.0f;
  if (!parse_drive_body(body, &left, &right)) {
    httpd_resp_set_status(req, "400 Bad Request");
    httpd_resp_set_type(req, "application/json");
    return httpd_resp_send(
        req, "{\"ok\":false,\"error\":\"expected V1 <l> <r> or JSON\"}",
        HTTPD_RESP_USE_STRLEN);
  }

  send_drive(left, right);

  char resp[96];
  snprintf(resp, sizeof(resp),
           "{\"ok\":true,\"left\":%.3f,\"right\":%.3f}", last_left, last_right);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_send(req, resp, HTTPD_RESP_USE_STRLEN);
}

static void start_camera_server() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = HTTP_PORT;
  // Keep ctrl UDP well away from drive TCP :82 (was HTTP_PORT+1 → 82).
  config.ctrl_port = 32768;
  config.max_uri_handlers = 8;
  config.max_open_sockets = 4;  // leave FDs for the drive server
  config.stack_size = 8192;
  config.lru_purge_enable = true;
  config.recv_wait_timeout = 10;
  config.send_wait_timeout = 10;
  // APP_CPU: heavy MJPEG send loop stays off the WiFi/drive core.
  config.core_id = 1;
  config.task_priority = 4;

  httpd_uri_t stream_uri = {
      .uri = "/stream",
      .method = HTTP_GET,
      .handler = stream_handler,
      .user_ctx = NULL};
  httpd_uri_t capture_uri = {
      .uri = "/",
      .method = HTTP_GET,
      .handler = capture_handler,
      .user_ctx = NULL};

  if (httpd_start(&stream_httpd, &config) == ESP_OK) {
    httpd_register_uri_handler(stream_httpd, &stream_uri);
    httpd_register_uri_handler(stream_httpd, &capture_uri);
    Serial.printf("Camera HTTP on port %u (/stream) core=1\n", HTTP_PORT);
  } else {
    Serial.println("Failed to start camera HTTP server");
  }
}

static void start_drive_server() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = DRIVE_HTTP_PORT;
  config.ctrl_port = 32769;
  config.max_uri_handlers = 10;
  config.max_open_sockets = 4;
  config.stack_size = 8192;  // OTA write path needs a bit more stack
  config.lru_purge_enable = true;
  config.recv_wait_timeout = 5;
  config.send_wait_timeout = 5;
  // PRO_CPU: keep /drive responsive even when MJPEG saturates core 1.
  config.core_id = 0;
  config.task_priority = 6;

  httpd_uri_t status_uri = {
      .uri = "/status",
      .method = HTTP_GET,
      .handler = status_handler,
      .user_ctx = NULL};
  httpd_uri_t drive_uri = {
      .uri = "/drive",
      .method = HTTP_POST,
      .handler = drive_handler,
      .user_ctx = NULL};
  httpd_uri_t drive_opts_uri = {
      .uri = "/drive",
      .method = HTTP_OPTIONS,
      .handler = drive_options_handler,
      .user_ctx = NULL};
  httpd_uri_t ota_uri = {.uri = "/ota",
                         .method = HTTP_POST,
                         .handler = ota_handler,
                         .user_ctx = NULL};

  if (httpd_start(&drive_httpd, &config) == ESP_OK) {
    httpd_register_uri_handler(drive_httpd, &status_uri);
    httpd_register_uri_handler(drive_httpd, &drive_uri);
    httpd_register_uri_handler(drive_httpd, &drive_opts_uri);
    httpd_register_uri_handler(drive_httpd, &ota_uri);
    Serial.printf("Drive HTTP on port %u (/drive /status /ota) core=0\n",
                  DRIVE_HTTP_PORT);
  } else {
    Serial.println("Failed to start drive HTTP server");
  }
}

static void start_arduino_ota() {
  ArduinoOTA.setHostname(OTA_HOSTNAME);
  ArduinoOTA.setPassword(OTA_PASSWORD);
  ArduinoOTA.onStart([]() {
    Serial.println("ArduinoOTA start — stopping HTTP");
    stop_http_servers_for_ota();
  });
  ArduinoOTA.onEnd([]() { Serial.println("\nArduinoOTA end"); });
  ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
    static unsigned last_pct = 0;
    unsigned pct = total ? (progress * 100) / total : 0;
    if (pct != last_pct && pct % 10 == 0) {
      last_pct = pct;
      Serial.printf("OTA %u%%\n", pct);
    }
  });
  ArduinoOTA.onError([](ota_error_t error) {
    Serial.printf("ArduinoOTA error %u\n", (unsigned)error);
  });
  ArduinoOTA.begin();
  Serial.printf("ArduinoOTA: %s @ %s:3232\n", OTA_HOSTNAME,
                WiFi.localIP().toString().c_str());
}

static bool init_camera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sscb_sda = SIOD_GPIO_NUM;
  config.pin_sscb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.frame_size = FRAME_SIZE;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_LATEST;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.jpeg_quality = JPEG_QUALITY;
  config.fb_count = 2;

  if (!psramFound()) {
    Serial.println("PSRAM not found — falling back to DRAM / QVGA");
    config.frame_size = FRAMESIZE_QVGA;
    config.fb_location = CAMERA_FB_IN_DRAM;
    config.fb_count = 1;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed: 0x%x\n", err);
    return false;
  }

  sensor_t *s = esp_camera_sensor_get();
  if (s) {
    s->set_vflip(s, 1);
    s->set_hmirror(s, 0);
    s->set_brightness(s, 0);
    s->set_saturation(s, 0);
    s->set_whitebal(s, 1);
    s->set_gain_ctrl(s, 1);
    s->set_exposure_ctrl(s, 1);
  }
  return true;
}

void setup() {
  Serial.begin(115200);
  Serial.setDebugOutput(true);
  delay(800);
  Serial.println();
  Serial.println("XIAO ESP32S3 Sense MJPEG + motor UART bridge");

  Serial1.begin(MOTOR_UART_BAUD, SERIAL_8N1, MOTOR_UART_RX, MOTOR_UART_TX);
  Serial.printf("Motor UART on TX=%d RX=%d @ %u\n", MOTOR_UART_TX, MOTOR_UART_RX,
                (unsigned)MOTOR_UART_BAUD);

  if (!init_camera()) {
    Serial.println("Halting — camera init failed");
    while (true) {
      delay(1000);
    }
  }

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_19_5dBm);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("Connecting to WiFi SSID '%s'", WIFI_SSID);

  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(400);
    Serial.print('.');
    if (millis() - start > 30000) {
      Serial.println("\nWiFi connect timeout — retrying");
      WiFi.disconnect(true);
      delay(500);
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      start = millis();
    }
  }
  Serial.println();
  Serial.print("WiFi OK  IP=");
  Serial.println(WiFi.localIP());

  start_camera_server();
  start_drive_server();
  start_arduino_ota();
  Serial.printf("Stream URL: http://%s:%u/stream\n",
                WiFi.localIP().toString().c_str(), HTTP_PORT);
  Serial.printf("Drive URL:  http://%s:%u/drive\n",
                WiFi.localIP().toString().c_str(), DRIVE_HTTP_PORT);
  Serial.printf("OTA HTTP:   http://%s:%u/ota  (header X-OTA-Password)\n",
                WiFi.localIP().toString().c_str(), DRIVE_HTTP_PORT);
  Serial.println("Drive: POST :82/drive  or USB serial 'V1 <l> <r>'");
}

void loop() {
  ArduinoOTA.handle();

  while (Serial.available()) {
    feed_usb_char((char)Serial.read());
  }
  // Drain optional motor acks so the RX buffer does not fill
  while (Serial1.available()) {
    Serial.write(Serial1.read());
  }

  static uint32_t last_wifi_check = 0;
  if (millis() - last_wifi_check > 10000) {
    last_wifi_check = millis();
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println("WiFi lost — reconnecting");
      WiFi.reconnect();
    }
  }
}
