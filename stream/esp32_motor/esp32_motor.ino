/*
 * Arduino Pro Micro (ATmega32U4) — dual DRV8833 mecanum motor controller.
 * Serial1 (pin 0 / RXI) from Pi UART, or USB Serial for bench.
 *   V1 <left> <right>           — tank / skid (legacy)
 *   V2 <fwd> <strafe> <yaw>     — mecanum (+fwd, +strafe=right, +yaw=rotate right)
 * Failsafe stop if no command.
 */
#include <math.h>
#include "motor_pins.h"

// Public tunnel RTT can exceed 200ms; keep stop-on-loss but allow a slower refresh.
static const uint32_t FAILSAFE_MS = 500;

static float cmd_left = 0.0f;
static float cmd_right = 0.0f;
static float cmd_fwd = 0.0f;
static float cmd_strafe = 0.0f;
static float cmd_yaw = 0.0f;
static float cmd_speed = 1.0f;  // active speed [0..SPEED_FULL]; SPEED_FULL = full PWM
static const float SPEED_FULL = 1.25f;
/** Yaw stick is scaled by this fraction of movement speed (0.5 = 50%). */
static const float YAW_SPEED_FRAC = 0.5f;
static uint32_t last_cmd_ms = 0;
static bool motors_enabled = false;

static char line_buf[64];
static size_t line_len = 0;

// Channel index = M command index (+speed = CW).
enum Channel {
  CH_FL = 0,  // M0 pins 4/3
  CH_RL = 1,  // M1 pins 7/8
  CH_FR = 2,  // M2 pins 6/5
  CH_RR = 3,  // M3 pins 10/9
  CH_COUNT = 4
};

struct MotorPins {
  uint8_t in1;
  uint8_t in2;
};

static const MotorPins motors[CH_COUNT] = {
    {PIN_FL_IN1, PIN_FL_IN2},
    {PIN_RL_IN1, PIN_RL_IN2},
    {PIN_FR_IN1, PIN_FR_IN2},
    {PIN_RR_IN1, PIN_RR_IN2},
};

// Soft PWM — pins 4/7/8 have no hardware PWM; bang-bang made speed scale a no-op.
static const uint8_t kMotorPins[] = {3, 4, 5, 6, 7, 8, 9, 10};
static uint8_t pin_duty[11];  // indexed by Arduino pin number
static uint8_t pwm_phase = 0;
static uint32_t pwm_last_us = 0;

static float clampf(float v, float lo, float hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

static void write_motor_pin(uint8_t pin, int duty) {
  if (duty < 0) duty = 0;
  if (duty > PWM_RANGE) duty = PWM_RANGE;
  if (pin < sizeof(pin_duty)) {
    pin_duty[pin] = (uint8_t)duty;
  }
}

/** ~1 kHz soft PWM so Creep/Slow/Fast actually change motor voltage. */
static void service_soft_pwm() {
  uint32_t now = micros();
  if ((uint32_t)(now - pwm_last_us) < 4) return;  // ~250 kHz tick → ~1 kHz cycle
  pwm_last_us = now;
  pwm_phase++;
  for (uint8_t i = 0; i < sizeof(kMotorPins); i++) {
    uint8_t pin = kMotorPins[i];
    digitalWrite(pin, (pwm_phase < pin_duty[pin]) ? HIGH : LOW);
  }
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

static void apply_wheels(float fl, float fr, float rl, float rr) {
  // Robot-forward wheel speeds → motor CW (+speed = CW): left CCW / right CW.
  set_channel(CH_FL, -fl);
  set_channel(CH_RL, -rl);
  set_channel(CH_FR, fr);
  set_channel(CH_RR, rr);
  last_cmd_ms = millis();
  motors_enabled = true;
}

static void apply_drive(float left, float right) {
  cmd_left = clampf(left, -1.0f, 1.0f);
  cmd_right = clampf(right, -1.0f, 1.0f);
  cmd_fwd = (cmd_left + cmd_right) * 0.5f;
  cmd_strafe = 0.0f;
  cmd_yaw = (cmd_right - cmd_left) * 0.5f;
  apply_wheels(cmd_left, cmd_right, cmd_left, cmd_right);
}

/** Mecanum: +fwd, +strafe = right, +yaw = rotate right (CW from above).
 *  Stick axes [-1,1]; speed in [0, SPEED_FULL] where SPEED_FULL (1.25) = full PWM. */
static void apply_mecanum(float fwd, float strafe, float yaw, float speed) {
  cmd_speed = clampf(speed, 0.0f, SPEED_FULL);
  fwd = clampf(fwd, -1.0f, 1.0f);
  strafe = clampf(strafe, -1.0f, 1.0f);
  // Rotate at YAW_SPEED_FRAC of selected movement speed.
  yaw = clampf(yaw, -1.0f, 1.0f) * YAW_SPEED_FRAC;
  // Strafe sign flipped for on-robot roller orientation (+strafe = right).
  float fl = fwd + strafe - yaw;
  float fr = fwd - strafe + yaw;
  float rl = fwd - strafe - yaw;
  float rr = fwd + strafe + yaw;
  float m = fabsf(fl);
  if (fabsf(fr) > m) m = fabsf(fr);
  if (fabsf(rl) > m) m = fabsf(rl);
  if (fabsf(rr) > m) m = fabsf(rr);
  if (m > 1.0f) {
    fl /= m;
    fr /= m;
    rl /= m;
    rr /= m;
  }
  // Map speed so 1.25 → duty 255, 0.50 → 40% of max, 1.00 → 80% of max.
  float scale = cmd_speed / SPEED_FULL;
  fl *= scale;
  fr *= scale;
  rl *= scale;
  rr *= scale;
  cmd_fwd = fwd * cmd_speed;
  cmd_strafe = strafe * cmd_speed;
  cmd_yaw = yaw * cmd_speed;
  cmd_left = (fl + rl) * 0.5f;
  cmd_right = (fr + rr) * 0.5f;
  apply_wheels(fl, fr, rl, rr);
}

static void stop_motors() {
  cmd_left = 0.0f;
  cmd_right = 0.0f;
  cmd_fwd = 0.0f;
  cmd_strafe = 0.0f;
  cmd_yaw = 0.0f;
  set_channel(CH_FL, 0.0f);
  set_channel(CH_RL, 0.0f);
  set_channel(CH_FR, 0.0f);
  set_channel(CH_RR, 0.0f);
  motors_enabled = false;
}

static bool parse_two_floats(const char *p, float *a, float *b) {
  while (*p == ' ' || *p == '\t') p++;
  if (*p == '\0') return false;
  char *end = NULL;
  float x = strtod(p, &end);
  if (end == p) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  if (*p == '\0') return false;
  float y = strtod(p, &end);
  if (end == p) return false;
  *a = x;
  *b = y;
  return true;
}

static bool parse_v1(const char *line, float *left, float *right) {
  while (*line && *line != 'V') line++;
  if (line[0] != 'V' || line[1] != '1') return false;
  return parse_two_floats(line + 2, left, right);
}

/** V2 <fwd> <strafe> <yaw> [speed] — speed optional, keeps last if omitted. */
static bool parse_v2(const char *line, float *fwd, float *strafe, float *yaw,
                     float *speed, bool *have_speed) {
  while (*line && *line != 'V') line++;
  if (line[0] != 'V' || line[1] != '2') return false;
  const char *p = line + 2;
  while (*p == ' ' || *p == '\t') p++;
  char *end = NULL;
  float a = strtod(p, &end);
  if (end == p) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  float b = strtod(p, &end);
  if (end == p) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  float c = strtod(p, &end);
  if (end == p) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  *fwd = a;
  *strafe = b;
  *yaw = c;
  *have_speed = false;
  if (*p != '\0') {
    float s = strtod(p, &end);
    if (end != p) {
      *speed = s;
      *have_speed = true;
    }
  }
  return true;
}

/** Bench: "M <0-3> <speed>" — 0=FL 4/3, 1=RL 7/8, 2=FR 6/5, 3=RR 10/9. */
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

/** Bench: "P <pin> <0|1>" — drive one Arduino pin; all other motor INs low. */
static bool parse_p(const char *line, int *pin, int *level) {
  while (*line == ' ' || *line == '\t') line++;
  if (line[0] != 'P' && line[0] != 'p') return false;
  const char *p = line + 1;
  while (*p == ' ' || *p == '\t') p++;
  char *end = NULL;
  long n = strtol(p, &end, 10);
  if (end == p || n < 0 || n > 21) return false;
  p = end;
  while (*p == ' ' || *p == '\t') p++;
  long lv = strtol(p, &end, 10);
  if (end == p || (lv != 0 && lv != 1)) return false;
  *pin = (int)n;
  *level = (int)lv;
  return true;
}

static void apply_pin(int pin, int level) {
  for (uint8_t i = 0; i < sizeof(kMotorPins); i++) {
    write_motor_pin(kMotorPins[i], 0);
  }
  write_motor_pin((uint8_t)pin, level ? PWM_RANGE : 0);
  last_cmd_ms = millis();
  motors_enabled = level != 0;
  cmd_left = 0.0f;
  cmd_right = 0.0f;
}

static void handle_line(const char *line) {
  int ch;
  float speed;
  int pin, level;
  if (parse_p(line, &pin, &level)) {
    apply_pin(pin, level);
    Serial.print(F("pin "));
    Serial.print(pin);
    Serial.print(F("="));
    Serial.println(level);
    return;
  }
  if (parse_m(line, &ch, &speed)) {
    apply_single(ch, speed);
    Serial.print(F("motor "));
    Serial.print(ch);
    Serial.print(F("="));
    Serial.println(speed, 2);
    return;
  }
  float fwd, strafe, yaw, scale;
  bool have_speed = false;
  if (parse_v2(line, &fwd, &strafe, &yaw, &scale, &have_speed)) {
    apply_mecanum(fwd, strafe, yaw, have_speed ? scale : cmd_speed);
    Serial.print(F("mecanum F="));
    Serial.print(cmd_fwd, 2);
    Serial.print(F(" S="));
    Serial.print(cmd_strafe, 2);
    Serial.print(F(" Y="));
    Serial.print(cmd_yaw, 2);
    Serial.print(F(" spd="));
    Serial.println(cmd_speed, 2);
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
  for (uint8_t i = 0; i < sizeof(kMotorPins); i++) {
    pinMode(kMotorPins[i], OUTPUT);
    digitalWrite(kMotorPins[i], LOW);
    write_motor_pin(kMotorPins[i], 0);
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
  Serial.println(F("waiting for V1 <l> <r> or V2 <fwd> <strafe> <yaw> [speed]"));

  init_motors();
  Serial1.begin(MOTOR_UART_BAUD);
  last_cmd_ms = millis();
  stop_motors();
}

void loop() {
  poll_stream(Serial1);
  poll_stream(Serial);
  service_soft_pwm();

  if (motors_enabled && (millis() - last_cmd_ms > FAILSAFE_MS)) {
    Serial.println(F("failsafe stop"));
    stop_motors();
  }
}
