#!/usr/bin/env python3
"""Generate Cheap Hunter app icons as SVG, then rasterize with rsvg-convert.

Design: forest-green ground with topo contour lines, and a blaze-orange
map pin holding a scope reticle ("hunting map").

Usage: python3 scripts/build-icons.py   (needs rsvg-convert on PATH)
"""
import math
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "icon-src"
ASSETS = ROOT / "assets"

GREEN_TOP, GREEN_BOTTOM = "#36693f", "#1f3f27"
ORANGE, ORANGE_DARK = "#ff6f00", "#e65100"
CREAM = "#f4f3ef"


def contours():
    """Nested wobbly rings around an off-center 'hill' — reads as a topo map."""
    paths = []
    for i, R in enumerate(range(70, 1300, 78)):
        pts = []
        for k in range(181):
            t = 2 * math.pi * k / 180
            r = R * (1 + 0.10 * math.sin(2 * t + 0.6 + i * 0.05)
                     + 0.06 * math.sin(3 * t + 1.9 - i * 0.04)
                     + 0.03 * math.sin(5 * t + 0.3))
            pts.append((760 + r * math.cos(t), 250 + r * 0.82 * math.sin(t)))
        d = "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in pts) + "Z"
        w = 9 if i % 4 == 3 else 5  # every 4th = index contour, thicker
        paths.append(f'<path d="{d}" stroke-width="{w}"/>')
    return (f'<g fill="none" stroke="{CREAM}" stroke-opacity="0.16" '
            f'stroke-linejoin="round">{"".join(paths)}</g>')


BACKGROUND = f"""
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="{GREEN_TOP}"/><stop offset="1" stop-color="{GREEN_BOTTOM}"/>
</linearGradient></defs>
<rect width="1024" height="1024" fill="url(#bg)"/>
{contours()}"""

# Pin: head circle r=230 at (512,430), tip at (512,860); tangent points at y=553.
PIN_PATH = "M512 860 L317.6 553 A230 230 0 1 1 706.4 553 Z"
RETICLE = """
  <circle cx="512" cy="430" r="118" fill="none" stroke-width="26"/>
  <g stroke-width="22" stroke-linecap="round">
    <line x1="512" y1="245" x2="512" y2="345"/><line x1="512" y1="515" x2="512" y2="615"/>
    <line x1="327" y1="430" x2="427" y2="430"/><line x1="597" y1="430" x2="697" y2="430"/>
  </g>
  <circle cx="512" cy="430" r="15" stroke="none"/>"""


def pin(scale):
    # Center the pin's bounding box (y 200..860) on the canvas, then scale.
    return f"""
<g transform="translate(512 512) scale({scale}) translate(-512 -530)">
  <ellipse cx="512" cy="872" rx="120" ry="26" fill="#000" fill-opacity="0.28"/>
  <defs><linearGradient id="pin" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="{ORANGE}"/><stop offset="1" stop-color="{ORANGE_DARK}"/>
  </linearGradient></defs>
  <path d="{PIN_PATH}" fill="url(#pin)" stroke="#000" stroke-opacity="0.12" stroke-width="6"/>
  <g stroke="{CREAM}" fill="{CREAM}">{RETICLE}</g>
</g>"""


def monochrome(scale):
    return f"""
<defs><mask id="m"><rect width="1024" height="1024" fill="#fff"/>
  <g transform="translate(512 512) scale({scale}) translate(-512 -530)" stroke="#000" fill="#000">{RETICLE}</g>
</mask></defs>
<g mask="url(#m)"><g transform="translate(512 512) scale({scale}) translate(-512 -530)">
  <path d="{PIN_PATH}" fill="#fff"/></g></g>"""


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">{body}\n</svg>\n'


# Android adaptive icons crop to a ~61% circle, so the foreground pin is smaller.
FILES = {
    "icon.svg": svg(BACKGROUND + pin(0.95)),
    "android-icon-background.svg": svg(BACKGROUND),
    "android-icon-foreground.svg": svg(pin(0.74)),
    "android-icon-monochrome.svg": svg(monochrome(0.74)),
}
OUTPUTS = [  # (source svg, output png, size)
    ("icon.svg", "icon.png", 1024),
    ("icon.svg", "favicon.png", 48),
    ("android-icon-background.svg", "android-icon-background.png", 512),
    ("android-icon-foreground.svg", "android-icon-foreground.png", 512),
    ("android-icon-monochrome.svg", "android-icon-monochrome.png", 432),
]

SRC.mkdir(parents=True, exist_ok=True)
for name, content in FILES.items():
    (SRC / name).write_text(content)
for src, out, size in OUTPUTS:
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size),
                    "-o", str(ASSETS / out), str(SRC / src)], check=True)
    print("wrote", out)
