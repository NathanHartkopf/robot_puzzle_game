# Arduino Pro Micro motor controller (2× DRV8833)

Dumb UART actuator for the robot. The Seeed XIAO ESP32S3 Sense sends skid-steer commands; this board drives four motors.

Replaces the ITEAD ESP8266 (not enough broken-out IO).

## Protocol

```text
V1 <left> <right>\n
```

`left` / `right` are floats in `[-1.0, 1.0]` (negative = reverse). No command for 200 ms → stop. Baud **115200** (hardware `Serial1`).

| Command | Effect |
|---------|--------|
| `V1 1 1` | Forward |
| `V1 -1 -1` | Reverse |
| `V1 -1 1` | Rotate left |
| `V1 1 -1` | Rotate right |
| `V1 0 0` | Stop |

## UART wiring (camera ↔ motor)

| Role | Seeed XIAO Sense | Pro Micro |
|------|------------------|-----------|
| Camera TX → Motor RX | **D9 / GPIO8** | **0 (RXI)** |
| Camera RX ← Motor TX | D7 / GPIO44 | leave unwired on 5V Pro Micro |
| GND | GND | GND |

A **5V** Pro Micro TX must not drive the 3.3V Sense — keep **TXO** free. Sense TX at 3.3V into **RXI** is fine.

## DRV8833 pin map

Tie both **nSLEEP** pins to **VCC**.

SparkFun-style Pro Micro headers expose **0–10, 14–16, A0–A3** — not 11/12/13.

| Motor | Chip / channel | IN1 | IN2 |
|-------|----------------|-----|-----|
| FL | DRV-A AIN | **5** | **3** |
| RL | DRV-A BIN | **9** | **6** |
| FR | DRV-B AIN | **4** | **10** |
| RR | DRV-B BIN | **7** | **8** |

Pairs on the bench: `3/5`, `6/9`, `4/10`, `7/8`. Hardware PWM: **3, 5, 6, 9, 10**. Pins **4, 7, 8** are digital-only (0%/100% when that IN is driven). Left command → FL+RL; right → FR+RR.

## Flash

```bash
# Pro Micro usually shows as /dev/cu.usbmodem*
ESP32_MOTOR_PORT=/dev/cu.usbmodemXXXX ./stream/flash-esp32-motor.sh
```

Default FQBN: `arduino:avr:micro`. For SparkFun 5V/16MHz Pro Micro:

```bash
ESP32_MOTOR_FQBN='SparkFun:avr:promicro:cpu=16MHzatmega32U4' \
  ESP32_MOTOR_PORT=/dev/cu.usbmodemXXXX ./stream/flash-esp32-motor.sh
```

If upload fails to enter bootloader, tap the Pro Micro reset twice quickly and retry.
