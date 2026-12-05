#pragma once

// Arduino Pro Micro (ATmega32U4) — hardware UART to Seeed XIAO Sense
// Sense D9 (TX) → Pro Micro pin 0 (RXI / Serial1 RX)
// Leave pin 1 (TXO) unwired on a 5V Pro Micro (don't drive 3.3V Sense RX)
#define MOTOR_UART_RX  0
#define MOTOR_UART_TX  1
#define MOTOR_UART_BAUD 115200

// Calibrated on-robot (M 0..3, +speed = CW at each corner):
//   M0 / pins 5/3  → front left
//   M1 / pins 9/6  → front right
//   M2 / pins 4/10 → rear right
//   M3 / pins 7/8  → rear left
// Tie both DRV8833 nSLEEP pins to VCC.
// Hardware PWM: 3, 5, 6, 9, 10. Pins 4, 7, 8 are digital-only (bang-bang).

#define PIN_FL_IN1  5
#define PIN_FL_IN2  3

#define PIN_FR_IN1  9
#define PIN_FR_IN2  6

#define PIN_RR_IN1  4
#define PIN_RR_IN2  10

#define PIN_RL_IN1  7
#define PIN_RL_IN2  8

#define PWM_RANGE  255
