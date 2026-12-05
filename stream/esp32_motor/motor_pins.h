#pragma once

// Arduino Pro Micro (ATmega32U4) — hardware UART to Seeed XIAO Sense
// Sense D9 (TX) → Pro Micro pin 0 (RXI / Serial1 RX)
// Leave pin 1 (TXO) unwired on a 5V Pro Micro (don't drive 3.3V Sense RX)
#define MOTOR_UART_RX  0
#define MOTOR_UART_TX  1
#define MOTOR_UART_BAUD 115200

// Two DRV8833s — skid steer: left pair (FL+RL), right pair (FR+RR)
// Tie both nSLEEP pins to VCC.
//
// Wired pairs: 3/5, 6/9, 4/10, 7/8
// Hardware PWM: 3, 5, 6, 9, 10. Pins 4, 7, 8 are digital-only (0%/100%).
//
// DRV-A (left)
// Swapped so +speed is CW on the bench motor (was CCW with 3/5).
#define PIN_FL_IN1  5
#define PIN_FL_IN2  3
// Swapped so +speed is CW (was CCW with 6/9).
#define PIN_RL_IN1  9
#define PIN_RL_IN2  6

// DRV-B (right)
// Swapped so +speed is CW (was CCW with 10/4).
#define PIN_FR_IN1  4
#define PIN_FR_IN2  10
#define PIN_RR_IN1  7
#define PIN_RR_IN2  8

#define PWM_RANGE  255
