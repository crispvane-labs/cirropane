#!/usr/bin/env python3
"""
Generate zero-EXIF monochrome CirroPane icons and 18 static weather chrome PNGs.
Uses Python 3 standard library only (zero external dependencies, zero metadata chunks).
"""

import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(ROOT, "assets", "icons")
THEMES_DIR = os.path.join(ROOT, "assets", "themes")


def write_png(path: str, width: int, height: int, rgba_bytes: bytes) -> None:
    """Write a minimal, zero-EXIF RGBA PNG (IHDR + IDAT + IEND chunks only)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)

    def chunk(chunk_type: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)

    stride = width * 4
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # Filter type 0 (None)
        start = y * stride
        raw.extend(rgba_bytes[start : start + stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def clamp_byte(v: float) -> int:
    if v <= 0.0:
        return 0
    if v >= 255.0:
        return 255
    return int(v + 0.5)


def blend_over(buf: bytearray, width: int, height: int, x: int, y: int, r: int, g: int, b: int, alpha: float) -> None:
    if x < 0 or x >= width or y < 0 or y >= height or alpha <= 0.0:
        return
    if alpha > 1.0:
        alpha = 1.0
    idx = (y * width + x) * 4
    inv = 1.0 - alpha
    buf[idx] = clamp_byte(r * alpha + buf[idx] * inv)
    buf[idx + 1] = clamp_byte(g * alpha + buf[idx + 1] * inv)
    buf[idx + 2] = clamp_byte(b * alpha + buf[idx + 2] * inv)
    buf[idx + 3] = 255


# Firefox renders white tab titles directly over these banners, so every pixel keeps >= 4.5:1
# contrast against #FFFFFF (WCAG 2.2 AA): relative luminance <= 1.05 / 4.55 - 0.05.
MAX_LUMINANCE = 1.05 / 4.55 - 0.05
LINEAR = [
    c / 255.0 / 12.92 if c / 255.0 <= 0.03928 else ((c / 255.0 + 0.055) / 1.055) ** 2.4
    for c in range(256)
]


def limit_luminance(buf: bytearray) -> None:
    """Darken (preserving hue) any pixel too bright to sit behind white tab text."""
    cache = {}
    for i in range(0, len(buf), 4):
        rgb = bytes(buf[i : i + 3])
        if rgb not in cache:
            r, g, b = rgb
            scale = 1.0
            while 0.2126 * LINEAR[r] + 0.7152 * LINEAR[g] + 0.0722 * LINEAR[b] > MAX_LUMINANCE:
                scale -= 0.005
                r, g, b = (int(c * scale) for c in rgb)
            cache[rgb] = bytes((r, g, b))
        buf[i : i + 3] = cache[rgb]


def draw_disc(buf: bytearray, w: int, h: int, cx: float, cy: float, radius: float, color: tuple, max_alpha: float, soft: float = 0.0) -> None:
    r, g, b = color
    x0 = max(0, int(cx - radius - 2))
    x1 = min(w - 1, int(cx + radius + 2))
    y0 = max(0, int(cy - radius - 2))
    y1 = min(h - 1, int(cy + radius + 2))
    for y in range(y0, y1 + 1):
        dy = y - cy
        for x in range(x0, x1 + 1):
            dx = x - cx
            dist = math.hypot(dx, dy)
            if dist <= radius:
                if soft > 0.0:
                    t = 1.0 - (dist / radius)
                    a = max_alpha * (t ** soft)
                else:
                    edge = max(0.0, min(1.0, radius - dist + 0.5))
                    a = max_alpha * edge
                blend_over(buf, w, h, x, y, r, g, b, a)


def draw_ellipse(buf: bytearray, w: int, h: int, cx: float, cy: float, rx: float, ry: float, color: tuple, max_alpha: float) -> None:
    r, g, b = color
    x0 = max(0, int(cx - rx - 2))
    x1 = min(w - 1, int(cx + rx + 2))
    y0 = max(0, int(cy - ry - 2))
    y1 = min(h - 1, int(cy + ry + 2))
    for y in range(y0, y1 + 1):
        ny = (y - cy) / ry
        ny2 = ny * ny
        if ny2 > 1.05:
            continue
        for x in range(x0, x1 + 1):
            nx = (x - cx) / rx
            d = math.sqrt(nx * nx + ny2)
            if d < 1.0:
                a = max_alpha * min(1.0, (1.0 - d) * 3.5)
                blend_over(buf, w, h, x, y, r, g, b, a)


def draw_line(buf: bytearray, w: int, h: int, x0: float, y0: float, x1: float, y1: float, thickness: float, color: tuple, alpha: float) -> None:
    r, g, b = color
    dx = x1 - x0
    dy = y1 - y0
    length = math.hypot(dx, dy)
    if length < 0.001:
        return
    steps = int(length * 1.5) + 1
    rad = thickness * 0.5
    for i in range(steps + 1):
        t = i / steps
        px = x0 + dx * t
        py = y0 + dy * t
        ix0 = max(0, int(px - rad - 1))
        ix1 = min(w - 1, int(px + rad + 1))
        iy0 = max(0, int(py - rad - 1))
        iy1 = min(h - 1, int(py + rad + 1))
        for y in range(iy0, iy1 + 1):
            for x in range(ix0, ix1 + 1):
                d = math.hypot(x - px, y - py)
                if d <= rad + 0.6:
                    cov = max(0.0, min(1.0, rad + 0.6 - d))
                    blend_over(buf, w, h, x, y, r, g, b, alpha * cov)


def generate_monochrome_icon(size: int) -> bytes:
    """
    Original CirroPane monochrome icon:
    Rounded black square tile + crisp white browser pane frame + top chrome divider + two high-altitude cirrus wisps.
    """
    buf = bytearray(size * size * 4)
    # 2x2 supersampling for crisp edges
    for y in range(size):
        for x in range(size):
            accum_r = 0.0
            accum_a = 0.0
            for sy in (0.25, 0.75):
                for sx in (0.25, 0.75):
                    u = (x + sx) / size
                    v = (y + sy) / size

                    # Outer rounded square SDF (radius 0.22)
                    rad = 0.22
                    qx = abs(u - 0.5) - (0.5 - rad)
                    qy = abs(v - 0.5) - (0.5 - rad)
                    sdf = math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - rad
                    if sdf > 0.0:
                        continue  # Transparent outside tile

                    accum_a += 1.0
                    is_white = False

                    # Inner browser pane border (inset 0.14..0.86, stroke 0.055)
                    b_rad = 0.11
                    bx = abs(u - 0.5) - (0.36 - b_rad)
                    by = abs(v - 0.5) - (0.36 - b_rad)
                    b_sdf = math.hypot(max(bx, 0.0), max(by, 0.0)) + min(max(bx, by), 0.0) - b_rad
                    if -0.055 <= b_sdf <= 0.0:
                        is_white = True

                    # Top browser chrome bar line inside pane (v ~ 0.31)
                    if b_sdf < -0.03 and 0.285 <= v <= 0.335:
                        is_white = True

                    # Three minimalist window dots in top chrome strip
                    if b_sdf < -0.03:
                        for dot_x in (0.26, 0.34, 0.42):
                            if math.hypot(u - dot_x, v - 0.23) <= 0.026:
                                is_white = True

                    # Two sleek diagonal cirrus wisps inside lower pane
                    if b_sdf < -0.055 and v > 0.35:
                        # Upper wisp curve
                        y1 = 0.54 - 0.07 * math.sin((u - 0.24) * math.pi / 0.52)
                        if 0.23 <= u <= 0.77 and abs(v - y1) <= 0.042:
                            is_white = True
                        # Lower wisp curve
                        y2 = 0.70 - 0.06 * math.sin((u - 0.30) * math.pi / 0.46)
                        if 0.29 <= u <= 0.75 and abs(v - y2) <= 0.038:
                            is_white = True

                    if is_white:
                        accum_r += 1.0

            idx = (y * size + x) * 4
            if accum_a > 0.0:
                val = clamp_byte(255.0 * (accum_r / accum_a))
                buf[idx] = val
                buf[idx + 1] = val
                buf[idx + 2] = val
                buf[idx + 3] = clamp_byte(255.0 * (accum_a / 4.0))
            else:
                buf[idx : idx + 4] = b"\x00\x00\x00\x00"
    return bytes(buf)


def generate_weather_banner(preset_id: str, width: int = 1200, height: int = 150) -> bytes:
    """Generate a static, zero-animation atmospheric weather chrome background banner."""
    # Gradient definitions: (left_rgb, right_rgb, bottom_tint_rgb)
    palettes = {
        "clear-day": ((22, 74, 138), (36, 108, 176), (48, 118, 184)),
        "clear-night": ((10, 16, 36), (18, 30, 66), (26, 42, 86)),
        "partly-cloudy-day": ((38, 86, 140), (58, 106, 158), (70, 116, 164)),
        "partly-cloudy-night": ((16, 24, 46), (28, 42, 74), (40, 56, 92)),
        "overcast-day": ((74, 86, 100), (92, 104, 118), (98, 110, 124)),
        "overcast-night": ((24, 29, 38), (38, 45, 58), (48, 56, 70)),
        "fog-day": ((90, 105, 117), (98, 112, 124), (100, 114, 126)),
        "fog-night": ((30, 40, 48), (46, 58, 68), (58, 72, 82)),
        "rain-day": ((34, 58, 86), (52, 82, 116), (66, 98, 134)),
        "rain-night": ((14, 24, 40), (24, 40, 64), (32, 52, 80)),
        "thunderstorm-day": ((36, 38, 50), (54, 56, 72), (68, 68, 86)),
        "thunderstorm-night": ((14, 14, 26), (26, 24, 44), (36, 32, 58)),
        "snow-day": ((75, 107, 138), (90, 118, 148), (94, 122, 150)),
        "snow-night": ((20, 34, 56), (34, 54, 84), (46, 70, 104)),
        "blizzard-day": ((84, 105, 126), (94, 114, 134), (96, 116, 136)),
        "blizzard-night": ((24, 38, 56), (44, 62, 86), (58, 78, 104)),
        "windy-day": ((28, 96, 124), (42, 114, 140), (46, 118, 144)),
        "windy-night": ((14, 34, 48), (24, 54, 72), (34, 70, 92)),
    }

    c_left, c_right, c_bot = palettes[preset_id]
    buf = bytearray(width * height * 4)

    # Smooth 2D sky gradient (left->right and top->bottom)
    for y in range(height):
        vy = y / max(1, height - 1)
        row_offset = y * width * 4
        for x in range(width):
            vx = x / max(1, width - 1)
            r = (c_left[0] * (1.0 - vx) + c_right[0] * vx) * (1.0 - 0.28 * vy) + c_bot[0] * (0.28 * vy)
            g = (c_left[1] * (1.0 - vx) + c_right[1] * vx) * (1.0 - 0.28 * vy) + c_bot[1] * (0.28 * vy)
            b = (c_left[2] * (1.0 - vx) + c_right[2] * vx) * (1.0 - 0.28 * vy) + c_bot[2] * (0.28 * vy)
            idx = row_offset + x * 4
            buf[idx] = clamp_byte(r)
            buf[idx + 1] = clamp_byte(g)
            buf[idx + 2] = clamp_byte(b)
            buf[idx + 3] = 255

    # Deterministic pseudo-random helper (zero external state)
    def prng(seed: int):
        s = seed
        while True:
            s = (1103515245 * s + 12345) & 0x7FFFFFFF
            yield s / 0x7FFFFFFF

    rng = prng(sum(ord(ch) * (i + 1) for i, ch in enumerate(preset_id)))
    is_night = preset_id.endswith("-night")

    # Add crisp static weather motifs weighted toward the right side of browser chrome
    if preset_id == "clear-day":
        draw_disc(buf, width, height, width * 0.88, height * 0.34, 150, (255, 232, 160), 0.38, soft=2.2)
        draw_disc(buf, width, height, width * 0.88, height * 0.34, 42, (255, 246, 204), 0.72, soft=1.4)
    elif preset_id == "clear-night":
        draw_disc(buf, width, height, width * 0.88, height * 0.36, 95, (190, 214, 255), 0.20, soft=2.4)
        draw_disc(buf, width, height, width * 0.88, height * 0.36, 22, (236, 244, 255), 0.82, soft=0.0)
        draw_disc(buf, width, height, width * 0.88 + 9, height * 0.36 - 4, 20, c_right, 0.92, soft=0.0)
        for _ in range(48):
            sx = width * (0.35 + 0.63 * next(rng))
            sy = height * (0.10 + 0.80 * next(rng))
            draw_disc(buf, width, height, sx, sy, 1.0 + next(rng) * 1.1, (240, 246, 255), 0.45 + 0.45 * next(rng))
    elif preset_id.startswith("partly-cloudy"):
        if not is_night:
            draw_disc(buf, width, height, width * 0.84, height * 0.30, 120, (255, 236, 178), 0.34, soft=2.2)
        else:
            draw_disc(buf, width, height, width * 0.84, height * 0.30, 80, (200, 218, 255), 0.22, soft=2.2)
            for _ in range(22):
                sx = width * (0.45 + 0.52 * next(rng))
                sy = height * (0.12 + 0.50 * next(rng))
                draw_disc(buf, width, height, sx, sy, 1.1, (235, 242, 255), 0.50)
        cloud_col = (242, 248, 255) if not is_night else (130, 150, 182)
        for cx, cy, rx, ry, a in [
            (0.68, 0.68, 120, 32, 0.24),
            (0.76, 0.58, 95, 28, 0.28),
            (0.86, 0.72, 130, 34, 0.30),
            (0.93, 0.62, 85, 26, 0.26),
        ]:
            draw_ellipse(buf, width, height, width * cx, height * cy, rx, ry, cloud_col, a)
    elif preset_id.startswith("overcast"):
        cloud_col = (218, 226, 236) if not is_night else (96, 108, 126)
        for cx, cy, rx, ry, a in [
            (0.55, 0.38, 210, 38, 0.16),
            (0.72, 0.60, 240, 44, 0.20),
            (0.88, 0.42, 220, 42, 0.22),
            (0.95, 0.74, 190, 38, 0.18),
        ]:
            draw_ellipse(buf, width, height, width * cx, height * cy, rx, ry, cloud_col, a)
    elif preset_id.startswith("fog"):
        mist_col = (240, 245, 250) if not is_night else (150, 170, 185)
        for cy, ry, a in [(0.28, 22, 0.16), (0.52, 28, 0.22), (0.76, 30, 0.26)]:
            draw_ellipse(buf, width, height, width * 0.74, height * cy, 480, ry, mist_col, a)
    elif preset_id.startswith("rain"):
        streak_col = (204, 228, 252) if not is_night else (154, 188, 230)
        for _ in range(52):
            rx = width * (0.42 + 0.56 * next(rng))
            ry = height * (0.05 + 0.65 * next(rng))
            ln = 24 + 26 * next(rng)
            draw_line(buf, width, height, rx, ry, rx - ln * 0.32, ry + ln, 1.3, streak_col, 0.30 + 0.28 * next(rng))
    elif preset_id.startswith("thunderstorm"):
        draw_disc(buf, width, height, width * 0.85, height * 0.48, 120, (255, 206, 92), 0.26, soft=2.3)
        # Subtle geometric lightning bolt accent on far right
        bx = width * 0.86
        bolt = [(bx, 18), (bx - 16, 62), (bx - 2, 62), (bx - 20, 124)]
        for (x0, y0), (x1, y1) in zip(bolt, bolt[1:]):
            draw_line(buf, width, height, x0, y0, x1, y1, 2.6, (255, 228, 138), 0.82)
        for _ in range(36):
            rx = width * (0.48 + 0.50 * next(rng))
            ry = height * (0.08 + 0.65 * next(rng))
            ln = 22 + 20 * next(rng)
            draw_line(buf, width, height, rx, ry, rx - ln * 0.30, ry + ln, 1.2, (186, 202, 228), 0.26)
    elif preset_id.startswith("snow"):
        flake_col = (255, 255, 255)
        for _ in range(68):
            fx = width * (0.36 + 0.62 * next(rng))
            fy = height * (0.08 + 0.84 * next(rng))
            fr = 1.4 + 2.4 * next(rng)
            draw_disc(buf, width, height, fx, fy, fr, flake_col, 0.45 + 0.45 * next(rng), soft=0.8)
    elif preset_id.startswith("blizzard"):
        flake_col = (255, 255, 255)
        for _ in range(85):
            rx = width * (0.32 + 0.68 * next(rng))
            ry = height * (0.04 + 0.82 * next(rng))
            ln = 18 + 26 * next(rng)
            draw_line(buf, width, height, rx, ry, rx - ln * 0.95, ry + ln * 0.42, 1.8, flake_col, 0.32 + 0.36 * next(rng))
        for _ in range(45):
            fx = width * (0.38 + 0.60 * next(rng))
            fy = height * (0.08 + 0.84 * next(rng))
            draw_disc(buf, width, height, fx, fy, 1.8 + 2.0 * next(rng), flake_col, 0.65, soft=0.6)
    elif preset_id.startswith("windy"):
        gust_col = (224, 248, 255) if not is_night else (150, 208, 226)
        for base_y, amp, start_x, span, alpha in [
            (0.32, 9.0, 0.46, 0.48, 0.34),
            (0.54, 11.0, 0.52, 0.44, 0.40),
            (0.74, 8.0, 0.42, 0.52, 0.28),
        ]:
            pts = []
            for step in range(28):
                t = step / 27.0
                px = width * (start_x + span * t)
                py = height * base_y + math.sin(t * math.pi * 2.2) * amp
                pts.append((px, py))
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                draw_line(buf, width, height, x0, y0, x1, y1, 2.0, gust_col, alpha)

    limit_luminance(buf)
    return bytes(buf)


def main() -> None:
    os.makedirs(ICONS_DIR, exist_ok=True)
    os.makedirs(THEMES_DIR, exist_ok=True)

    for size in (16, 32, 48, 128):
        out = os.path.join(ICONS_DIR, f"icon{size}.png")
        write_png(out, size, size, generate_monochrome_icon(size))
        print(f"Generated {out}")

    presets = [
        "clear-day",
        "clear-night",
        "partly-cloudy-day",
        "partly-cloudy-night",
        "overcast-day",
        "overcast-night",
        "fog-day",
        "fog-night",
        "rain-day",
        "rain-night",
        "thunderstorm-day",
        "thunderstorm-night",
        "snow-day",
        "snow-night",
        "blizzard-day",
        "blizzard-night",
        "windy-day",
        "windy-night",
    ]

    for preset in presets:
        out = os.path.join(THEMES_DIR, f"{preset}.png")
        write_png(out, 1200, 150, generate_weather_banner(preset, 1200, 150))
        print(f"Generated {out}")


if __name__ == "__main__":
    main()
