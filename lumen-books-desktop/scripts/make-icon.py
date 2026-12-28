#!/usr/bin/env python3
"""Generate build/icon.png (1024) + build/icon.ico for Lumen Books.

Dark charcoal rounded square, amber open book with a rising lumen sun.
Drawn at 4x and downscaled for smooth edges. Requires Pillow.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

S = 4                      # supersample factor
N = 1024 * S
OUT = os.path.join(os.path.dirname(__file__), "..", "build")
os.makedirs(OUT, exist_ok=True)

img = Image.new("RGBA", (N, N), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# --- charcoal rounded square with a soft vertical gradient + amber rim
top, bottom = (42, 33, 24), (16, 12, 9)
grad = Image.new("RGBA", (1, N))
for y in range(N):
    t = y / N
    grad.putpixel((0, y), tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,))
grad = grad.resize((N, N))
mask = Image.new("L", (N, N), 0)
ImageDraw.Draw(mask).rounded_rectangle([8 * S, 8 * S, N - 8 * S, N - 8 * S], radius=210 * S, fill=255)
img.paste(grad, (0, 0), mask)
d.rounded_rectangle([14 * S, 14 * S, N - 14 * S, N - 14 * S], radius=200 * S,
                    outline=(245, 176, 65, 90), width=5 * S)

# --- warm glow behind the book
glow = Image.new("RGBA", (N, N), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse([N * 0.16, N * 0.10, N * 0.84, N * 0.78], fill=(245, 176, 65, 70))
img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(90 * S)))
d = ImageDraw.Draw(img)

cx = N / 2
amber = (245, 176, 65, 255)
cream = (243, 231, 211, 255)
page = (36, 26, 16, 255)

# --- lumen sun rising from the spine, with rays
sun_y, sun_r = N * 0.30, 62 * S
for ang in range(-75, 76, 25):
    a = math.radians(ang - 90)
    x1, y1 = cx + math.cos(a) * (sun_r + 26 * S), sun_y + math.sin(a) * (sun_r + 26 * S)
    x2, y2 = cx + math.cos(a) * (sun_r + 66 * S), sun_y + math.sin(a) * (sun_r + 66 * S)
    d.line([x1, y1, x2, y2], fill=amber, width=17 * S)
    d.ellipse([x2 - 9 * S, y2 - 9 * S, x2 + 9 * S, y2 + 9 * S], fill=amber)
d.ellipse([cx - sun_r, sun_y - sun_r, cx + sun_r, sun_y + sun_r], fill=amber)
d.ellipse([cx - sun_r * 0.55, sun_y - sun_r * 0.72, cx + sun_r * 0.1, sun_y - sun_r * 0.05],
          fill=(255, 214, 130, 255))

# --- open book: two curved pages meeting at the spine
def page_points(side):
    """side=-1 left page, +1 right page. Returns polygon points."""
    pts = []
    x_edge = cx + side * 330 * S
    y_top_edge, y_top_spine = N * 0.475, N * 0.545
    y_bot_edge, y_bot_spine = N * 0.775, N * 0.845
    for i in range(33):                       # top curve, spine -> edge
        t = i / 32
        x = cx + (x_edge - cx) * t
        y = y_top_spine + (y_top_edge - y_top_spine) * (t ** 1.6) - math.sin(t * math.pi) * 14 * S
        pts.append((x, y))
    for i in range(32, -1, -1):               # bottom curve, edge -> spine
        t = i / 32
        x = cx + (x_edge - cx) * t
        y = y_bot_spine + (y_bot_edge - y_bot_spine) * (t ** 1.6) - math.sin(t * math.pi) * 10 * S
        pts.append((x, y))
    return pts

for side in (-1, 1):
    d.polygon(page_points(side), fill=page, outline=amber, width=13 * S)
d.line([cx, N * 0.545, cx, N * 0.845], fill=amber, width=13 * S)

# --- text lines on the pages
for side in (-1, 1):
    for row, frac in enumerate((0.60, 0.665, 0.73)):
        y = N * frac
        x1 = cx + side * 52 * S
        x2 = cx + side * (268 * S if row < 2 else 205 * S)
        lift = 16 * S
        pts = [(x1 + (x2 - x1) * t / 16, y - math.sin(t / 16 * math.pi) * lift * 0.55
                - (t / 16) ** 2 * 26 * S) for t in range(17)]
        d.line(pts, fill=(217, 196, 154, 235), width=15 * S)

icon = img.resize((1024, 1024), Image.LANCZOS)
icon.save(os.path.join(OUT, "icon.png"))
icon.save(os.path.join(OUT, "icon.ico"),
          sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote build/icon.png + build/icon.ico")
