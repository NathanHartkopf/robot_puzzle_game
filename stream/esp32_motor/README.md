# Arduino Pro Micro motor controller (2× DRV8833)

Dumb UART actuator for the robot. The Seeed XIAO ESP32S3 Sense sends skid-steer commands; this board drives four motors.

Replaces the ITEAD ESP8266 (not enough broken-out IO).

## Protocol

```text
V1 <left> <right>\n
V2 <fwd> <strafe> <yaw>\n
```

Floats in `[-1.0, 1.0]`. No command for failsafe ms → stop. Baud **115200** (hardware `Serial1`).

| Command | Effect |
|---------|--------|
| `V2 1 0 0 0.55` | Forward at 55% active speed |
| `V2 0 1 0 0.75` | Strafe right at 75% |
| `V2 0 -1 0` | Strafe left (keeps last speed) |
| `V2 0 0 1` | Rotate right |
| `V2 0 0 -1` | Rotate left |
| `V1 1 1` | Forward (legacy tank) |
| `V1 0 0` / `V2 0 0 0` | Stop |

`V2 <fwd> <strafe> <yaw> [speed]` — axes are stick `[-1,1]`; optional `speed` in `[0,1.25]` sets the active scale (`1.25` = full PWM).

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

| Motor | IN1 (CW) | IN2 (CCW) |
|-------|----------|-----------|
| FL | **4** | **3** |
| FR | **6** | **5** |
| RL | **7** | **8** |
| RR | **10** | **9** |

Mapped with single-pin probes (`P <pin> 1`). M +speed = CW. Left → FL+RL; right → FR+RR.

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
