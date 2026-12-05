#!/usr/bin/env python3
"""Emit 1280x720 PNG frames (30fps) with a live America/Chicago clock to stdout."""

from __future__ import annotations

import io
import sys
import time
from datetime import datetime
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFont

WIDTH, HEIGHT, FPS = 1280, 720, 30
TZ = ZoneInfo("UTC")
BG = (17, 17, 17)
FG = (255, 255, 255)


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main() -> None:
    clock_font = load_font(72)
    frame_interval = 1.0 / FPS
    next_frame = time.monotonic()

    while True:
        now = datetime.now(TZ)
        clock = now.strftime("%I:%M:%S %p %Z").lstrip("0")

        img = Image.new("RGB", (WIDTH, HEIGHT), BG)
        draw = ImageDraw.Draw(img)

        cb = draw.textbbox((0, 0), clock, font=clock_font)
        draw.text(
            ((WIDTH - (cb[2] - cb[0])) / 2, (HEIGHT - (cb[3] - cb[1])) / 2),
            clock,
            font=clock_font,
            fill=FG,
        )

        buf = io.BytesIO()
        img.save(buf, format="PNG")
        sys.stdout.buffer.write(buf.getvalue())
        sys.stdout.buffer.flush()

        next_frame += frame_interval
        sleep_for = next_frame - time.monotonic()
        if sleep_for > 0:
            time.sleep(sleep_for)
        else:
            next_frame = time.monotonic()


if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        pass
