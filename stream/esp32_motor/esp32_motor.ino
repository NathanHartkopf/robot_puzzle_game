/*
 * Arduino Pro Micro (ATmega32U4) — dual DRV8833 skid-steer motor controller.
 * Receives "V1 <left> <right>\n" on Serial1 (pin 0 / RXI) from the Seeed camera ESP.
 * USB Serial accepts the same protocol for bench debug.
 * 200 ms command failsafe → stop.
 */
#include <math.h>
#include "motor_pins.h"

// Public tunnel RTT can exceed 200ms; keep stop-on-loss but allow a slower refresh.
static const uint32_t FAILSAFE_MS = 500;

static float cmd_left = 0.0f;
static float cmd_right = 0.0f;
static uint32_t last_cmd_ms = 0;
static bool motors_enabled = false;

static char line_buf[64];
static size_t line_len = 0;

// Channel index = M command index (matches calibration order).
enum Channel {
  CH_FL = 0,  // M0 pins 5/3
  CH_FR = 1,  // M1 pins 9/6
  CH_RR = 2,  // M2 pins 4/10
  CH_RL = 3,  // M3 pins 7/8
  CH_COUNT = 4
};

struct MotorPins {
  uint8_t in1;
  uint8_t in2;
};

static const MotorPins motors[CH_COUNT] = {
    {PIN_FL_IN1, PIN_FL_IN2},
    {PIN_FR_IN1, PIN_FR_IN2},
    {PIN_RR_IN1, PIN_RR_IN2},
    {PIN_RL_IN1, PIN_RL_IN2},
};

static float clampf(float v, float lo, float hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/** Pro Micro PWM-capable pins among our motor map. 4/7/8 are digital-only. */
static bool pin_supports_pwm(uint8_t pin) {
  switch (pin) {
    case 3:
    case 5:
    case 6:
    case 9:
    case 10:
      return true;
    default:
      return false;
  }
}

static void write_motor_pin(uint8_t pin, int duty) {
  // analogWrite on non-PWM AVR pins is thresholded (~128) → motors look "dead"
  // at modest speeds. Bang-bang full on/off for digital-only pins instead.
  if (!pin_supports_pwm(pin)) {
    digitalWrite(pin, duty > 0 ? HIGH : LOW);
    return;
  }
  analogWrite(pin, duty);
}

static void set_channel(Channel ch, float speed) {
  speed = clampf(speed, -1.0f, 1.0f);
  const MotorPins &m = motors[ch];
  int duty = (int)(fabsf(speed) * (float)PWM_RANGE + 0.5f);
  if (duty > PWM_RANGE) duty = PWM_RANGE;

  if (speed > 0.001f) {
    write_motor_pin(m.in1, duty);
    write_motor_pin(m.in2, 0);
  } else if (speed < -0.001f) {
    write_motor_pin(m.in1, 0);
    write_motor_pin(m.in2, duty);
  } else {
    write_motor_pin(m.in1, 0);
    write_motor_pin(m.in2, 0);
  }
}

static void apply_drive(float left, float right) {
  cmd_left = clampf(left, -1.0f, 1.0f);
  cmd_right = clampf(right, -1.0f, 1.0f);
  // Skid-steer from on-robot M0..3 calibration (+speed = CW at each corner).
  // Opposite sides are mirrored: CW on the left is forward, CW on the right is
  // backward, so +/+ spun in place (Forward felt like turn; Right felt like FW).
  // Invert left so V1 +/+ translates forward.
  set_channel(CH_FL, -cmd_left);
  set_channel(CH_RL, -cmd_left);
  set_channel(CH_FR, cmd_right);
  set_channel(CH_RR, cmd_right);
  last_cmd_ms = millis();
  motors_enabled = true;
}

static void stop_motors() {
  cmd_left = 0.0f;
  cmd_right = 0.0f;
  set_channel(CH_FL, 0.0f);
  set_channel(CH_RL, 0.0f);
  set_channel(CH_FR, 0.0f);
  set_channel(CH_RR, 0.0f);
  motors_enabled = false;
}

static bool parse_v1(const char *line, float *left, float *right) {
  // AVR libc sscanf often has no %f — parse with atof instead.
  // Skip leading spaces / UART noise (0xFF, etc.) before the V1 token.
  while (*line && *line != 'V') line++;
  if (line[0] != 'V' || line[1] != '1') return false;
  const char *p = line + 2;
  while (*p == ' ' || *p == '\t') p++;
  if (*p == '\0') return false;
  char *end = NULL;
  float l = strtod(p, &end);
  if (end == p) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  if (*p == '\0') return false;
  float r = strtod(p, &end);
  if (end == p) return false;
  *left = l;
  *right = r;
  return true;
}

/** Bench: "M <0-3> <speed>" — 0=FL 5/3, 1=FR 9/6, 2=RR 4/10, 3=RL 7/8. */
static bool parse_m(const char *line, int *ch, float *speed) {
  while (*line == ' ' || *line == '\t') line++;
  if (line[0] != 'M' && line[0] != 'm') return false;
  const char *p = line + 1;
  while (*p == ' ' || *p == '\t') p++;
  char *end = NULL;
  long n = strtol(p, &end, 10);
  if (end == p || n < 0 || n >= CH_COUNT) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  float s = strtod(p, &end);
  if (end == p) return false;
  *ch = (int)n;
  *speed = s;
  return true;
}

static void apply_single(int ch, float speed) {
  stop_motors();
  speed = clampf(speed, -1.0f, 1.0f);
  set_channel((Channel)ch, speed);
  last_cmd_ms = millis();
  motors_enabled = (fabsf(speed) > 0.001f);
  cmd_left = (ch == CH_FL || ch == CH_RL) ? speed : 0.0f;
  cmd_right = (ch == CH_FR || ch == CH_RR) ? speed : 0.0f;
}

static void handle_line(const char *line) {
  int ch;
  float speed;
  if (parse_m(line, &ch, &speed)) {
    apply_single(ch, speed);
    Serial.print(F("motor "));
    Serial.print(ch);
    Serial.print(F("="));
    Serial.println(speed, 2);
    return;
  }
  float l, r;
  if (!parse_v1(line, &l, &r)) {
    Serial.print(F("ignore: "));
    Serial.println(line);
    return;
  }
  apply_drive(l, r);
  Serial.print(F("drive L="));
  Serial.print(cmd_left, 2);
  Serial.print(F(" R="));
  Serial.println(cmd_right, 2);
}

static void feed_char(char c) {
  if (c == '\r') return;
  if (c == '\n') {
    if (line_len > 0) {
      line_buf[line_len] = '\0';
      handle_line(line_buf);
      line_len = 0;
    }
    return;
  }
  if (line_len + 1 < sizeof(line_buf)) {
    line_buf[line_len++] = c;
  } else {
    line_len = 0;
  }
}

static void init_motors() {
  for (int i = 0; i < CH_COUNT; i++) {
    pinMode(motors[i].in1, OUTPUT);
    pinMode(motors[i].in2, OUTPUT);
    write_motor_pin(motors[i].in1, 0);
    write_motor_pin(motors[i].in2, 0);
  }
}

static void poll_stream(Stream &s) {
  while (s.available()) {
    feed_char((char)s.read());
  }
}

void setup() {
  Serial.begin(115200);
  // 32U4 USB enumerate — don't block forever if no host
  uint32_t t0 = millis();
  while (!Serial && (millis() - t0 < 2000)) {
    ;
  }
  Serial.println();
  Serial.println(F("Pro Micro dual-DRV8833 motor controller"));
  Serial.println(F("UART: Sense D9 -> pin 0 RXI @ 115200"));
  Serial.println(F("waiting for V1 <left> <right>"));

  init_motors();
  Serial1.begin(MOTOR_UART_BAUD);
  last_cmd_ms = millis();
  stop_motors();
}

void loop() {
  poll_stream(Serial1);
  poll_stream(Serial);

  if (motors_enabled && (millis() - last_cmd_ms > FAILSAFE_MS)) {
    Serial.println(F("failsafe stop"));
    stop_motors();
  }
}
