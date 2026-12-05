#pragma once

// UART to Arduino Pro Micro motor board (see stream/esp32_motor/README.md)
// Wired on the bench: Sense D9 → Pro Micro pin 0 (RXI)
#define MOTOR_UART_TX  8   // Sense D9 / GPIO8 → Pro Micro RXI
#define MOTOR_UART_RX  44  // Sense D7 — unused (Pro Micro TXO stays unwired)
#define MOTOR_UART_BAUD 115200
