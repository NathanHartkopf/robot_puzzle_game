#pragma once

// Arduino Pro Micro (ATmega32U4) — hardware UART to Pi / Sense
// TX → Pro Micro pin 0 (RXI / Serial1 RX)
// Leave pin 1 (TXO) unwired on a 5V Pro Micro (don't drive 3.3V RX)
#define MOTOR_UART_RX  0
#define MOTOR_UART_TX  1
#define MOTOR_UART_BAUD 115200

// Single-pin bench map (P <pin> 1), Dec 2026 — real H-bridge pairs:
//   FL: 4=CW  3=CCW
//   FR: 6=CW  5=CCW
//   RL: 7=CW  8=CCW
//   RR: 10=CW 9=CCW
// IN1 = CW, IN2 = CCW so M +speed is CW at every corner.

#define PIN_FL_IN1  4
#define PIN_FL_IN2  3

#define PIN_FR_IN1  6
#define PIN_FR_IN2  5

#define PIN_RL_IN1  7
#define PIN_RL_IN2  8

#define PIN_RR_IN1  10
#define PIN_RR_IN2  9

#define PWM_RANGE  255
