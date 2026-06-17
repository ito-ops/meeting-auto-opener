#!/usr/bin/env python3
"""Generate the extension icons (16/48/128 px) with no third-party deps.

Draws a blue rounded square with a white clock face whose hands point to one
minute before twelve — a nod to "open the meeting 1 minute before".
"""
import os
import math
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "icons")

BG = (26, 115, 232, 255)      # Google blue
FACE = (255, 255, 255, 255)   # white clock face
HAND = (32, 33, 36, 255)      # dark hands
CLEAR = (0, 0, 0, 0)          # transparent


def blend(dst, src):
    a = src[3] / 255.0
    return (
        round(src[0] * a + dst[0] * (1 - a)),
        round(src[1] * a + dst[1] * (1 - a)),
        round(src[2] * a + dst[2] * (1 - a)),
        max(dst[3], src[3]),
    )


def make(size):
    s = size * 4  # supersample for smooth edges
    px = [[CLEAR for _ in range(s)] for _ in range(s)]

    radius = s * 0.22          # rounded-corner radius
    cx = cy = s / 2.0

    # Rounded-square background.
    for y in range(s):
        for x in range(s):
            inside = True
            for (ox, oy) in ((radius, radius), (s - radius, radius),
                             (radius, s - radius), (s - radius, s - radius)):
                if ((x < radius and y < radius) or (x > s - radius and y < radius) or
                        (x < radius and y > s - radius) or (x > s - radius and y > s - radius)):
                    pass
            # Determine corner region distance.
            nearest_x = min(max(x, radius), s - radius)
            nearest_y = min(max(y, radius), s - radius)
            dx = x - nearest_x
            dy = y - nearest_y
            if dx * dx + dy * dy <= radius * radius:
                px[y][x] = BG

    # Clock face.
    face_r = s * 0.34
    for y in range(s):
        for x in range(s):
            d = math.hypot(x - cx, y - cy)
            if d <= face_r:
                px[y][x] = blend(px[y][x], FACE)

    # Clock hands. Angle 0 = up (12 o'clock); clockwise positive.
    def draw_hand(angle_deg, length, width):
        ang = math.radians(angle_deg)
        ex = cx + length * math.sin(ang)
        ey = cy - length * math.cos(ang)
        steps = int(length * 2)
        for i in range(steps + 1):
            t = i / steps
            hx = cx + (ex - cx) * t
            hy = cy + (ey - cy) * t
            for oy in range(-width, width + 1):
                for ox in range(-width, width + 1):
                    if ox * ox + oy * oy <= width * width:
                        xx, yy = int(hx + ox), int(hy + oy)
                        if 0 <= xx < s and 0 <= yy < s:
                            px[yy][xx] = blend(px[yy][xx], HAND)

    draw_hand(354, face_r * 0.82, max(1, int(s * 0.012)))  # minute hand ~ 11:59
    draw_hand(300, face_r * 0.5, max(1, int(s * 0.018)))   # hour hand ~ 11
    # Center dot.
    for y in range(s):
        for x in range(s):
            if math.hypot(x - cx, y - cy) <= s * 0.03:
                px[y][x] = blend(px[y][x], HAND)

    # Downsample 4x4 -> 1 (box filter).
    out = []
    for y in range(size):
        row = []
        for x in range(size):
            r = g = b = a = 0
            for dy in range(4):
                for dx in range(4):
                    p = px[y * 4 + dy][x * 4 + dx]
                    r += p[0]; g += p[1]; b += p[2]; a += p[3]
            row.append((r // 16, g // 16, b // 16, a // 16))
        out.append(row)
    return out


def write_png(path, pixels):
    size = len(pixels)
    raw = bytearray()
    for row in pixels:
        raw.append(0)  # filter type 0
        for (r, g, b, a) in row:
            raw += bytes((r, g, b, a))

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        c += struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        return c

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # 8-bit RGBA
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", ihdr)
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in (16, 48, 128):
        write_png(os.path.join(OUT_DIR, f"icon{size}.png"), make(size))
        print(f"wrote icons/icon{size}.png")


if __name__ == "__main__":
    main()
