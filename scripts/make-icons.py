"""Draws every app icon from one path. Run from the repo root: python scripts/make-icons.py  (needs Pillow)

The same path is in GhostMark (src/components/app-shell.tsx); change both together.
"""
import glob, math
from PIL import Image, ImageChops, ImageDraw, ImageFont

RES = "android/app/src/main/res"
SS = 8  # supersampling


def arc(p, q, r, sweep, n=40):
    """Points along the short circular arc from p to q."""
    (x1, y1), (x2, y2) = p, q
    d = math.dist(p, q)
    r = max(r, d / 2)
    h = math.sqrt(max(r * r - d * d / 4, 0)) * (1 if sweep else -1)
    cx = (x1 + x2) / 2 - h * (y2 - y1) / d
    cy = (y1 + y2) / 2 + h * (x2 - x1) / d
    a, b = math.atan2(y1 - cy, x1 - cx), math.atan2(y2 - cy, x2 - cx)
    if sweep and b < a: b += 2 * math.pi
    if not sweep and b > a: b -= 2 * math.pi
    return [(cx + r * math.cos(a + (b - a) * i / n), cy + r * math.sin(a + (b - a) * i / n)) for i in range(n + 1)]


BODY = (
    arc((4, 10.5), (12, 2.5), 8, True) + arc((12, 2.5), (20, 10.5), 8, True)
    + arc((20, 21), (18.5, 21.65), 0.9, True) + arc((16.7, 20), (15.1, 20), 1.2, False)
    + arc((12.8, 22), (11.2, 22), 1.2, True) + arc((8.9, 20), (7.3, 20), 1.2, False)
    + arc((5.5, 21.65), (4, 21), 0.9, True)
)
EYES = [(9.7, 10.7), (15.1, 10.7)]
EYE = (1.25, 1.8)


def ghost(px, faint=0.12):
    """Alpha mask, px square, of the ghost in its 24-unit box. Solid above the eyes, faint at the hem."""
    n = px * SS
    k = n / 24
    m = Image.new("L", (n, n), 0)
    d = ImageDraw.Draw(m)
    d.polygon([(x * k, y * k) for x, y in BODY], fill=255)
    for x, y in EYES:
        d.ellipse([(x - EYE[0]) * k, (y - EYE[1]) * k, (x + EYE[0]) * k, (y + EYE[1]) * k], fill=0)
    fade = Image.new("L", (1, n))
    for i in range(n):
        t = min(max((i / k - 11) / (22 - 11), 0), 1)
        fade.putpixel((0, i), round(255 * (1 - t * (1 - faint))))
    return ImageChops.multiply(m, fade.resize((n, n))).resize((px, px), Image.LANCZOS)


def icon(w, h=None, scale=0.68, corner=None, faint=0.12):
    """White ghost on black. corner: None = full bleed, 0.5 = circle."""
    h = h or w
    img = Image.new("RGBA", (w, h), (0, 0, 0, 255))
    g = max(round(min(w, h) * scale), 1)
    img.paste((255, 255, 255, 255), ((w - g) // 2, (h - g) // 2), ghost(g, faint))
    if corner is not None:
        m = Image.new("L", (w * SS, h * SS), 0)
        ImageDraw.Draw(m).rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], w * SS * corner, fill=255)
        img.putalpha(m.resize((w, h), Image.LANCZOS))
    return img


def bare(px, scale):
    img = Image.new("RGBA", (px, px), (255, 255, 255, 0))
    g = round(px * scale)
    m = Image.new("L", (px, px), 0)
    m.paste(ghost(g), ((px - g) // 2, (px - g) // 2))
    img.putalpha(m)
    return img


def main():
    small = dict(scale=0.84, corner=0.22, faint=0.35)  # tiny sizes: bigger ghost, firmer hem
    icon(16, **small).save("public/favicon-16x16.png")
    icon(32, **small).save("public/favicon-32x32.png")
    icon(48, **small).save("public/favicon.png")
    icon(48, **small).save("public/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)],
                           append_images=[icon(16, **small), icon(32, **small)])
    icon(180).convert("RGB").save("public/apple-touch-icon.png")
    icon(192).convert("RGB").save("public/icon-192.png")
    icon(512).convert("RGB").save("public/icon-512.png")
    bare(96, 0.92).save("public/badge-96.png")  # Android status bar: shape only

    og = icon(1200, 630, scale=0.4)
    shifted = Image.new("RGB", og.size)
    g = 270
    shifted.paste((255, 255, 255), (232, (630 - g) // 2), ghost(g))
    font = ImageFont.truetype("seguisb.ttf", 118)
    ImageDraw.Draw(shifted).text((516, 315), "Ghostline", font=font, fill="white", anchor="lm")
    shifted.save("public/og-image.png")

    for f in glob.glob(f"{RES}/mipmap-*/*.png"):
        px = Image.open(f).width
        name = f.replace("\\", "/").rsplit("/", 1)[1]
        # Adaptive icons keep only the middle two thirds.
        out = bare(px, 0.44) if "foreground" in name else icon(px, corner=0.5 if "round" in name else 0.22)
        out.save(f)
    for f in glob.glob(f"{RES}/drawable*/splash.png"):
        icon(*Image.open(f).size, scale=0.24).convert("RGB").save(f)


if __name__ == "__main__":
    main()
