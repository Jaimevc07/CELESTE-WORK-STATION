"""
Celeste brand art: app icons (transparent particle sphere) and installer bitmaps.

    python scripts/brand/generate.py            # writes src-tauri/icons + src-tauri/installer
    python scripts/brand/generate.py --preview  # also writes preview sheets to scripts/brand/out

Only needs Pillow. Output is deterministic (fixed seeds).
"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ICONS = os.path.join(ROOT, "src-tauri", "icons")
INSTALLER = os.path.join(ROOT, "src-tauri", "installer")
OUT = os.path.join(os.path.dirname(__file__), "out")

BG_DARK = (13, 14, 22)


# ───────── particle sphere ─────────

def sphere_points(n, seed=7):
    """Points on a unit sphere, with denser polar caps like the original logo."""
    rnd = random.Random(seed)
    pts = []
    for _ in range(n):
        z = rnd.uniform(-1, 1)
        # Bias some points towards the caps (top band brighter / denser).
        if rnd.random() < 0.22:
            z = math.copysign(0.78 + 0.22 * rnd.random() ** 0.6, rnd.choice((1, 1, -1)))
        t = rnd.uniform(0, 2 * math.pi)
        r = math.sqrt(max(0.0, 1 - z * z))
        x, y = r * math.cos(t), r * math.sin(t)
        # Rotate so the "caps" sit top/bottom of the view and tilt slightly towards the viewer.
        tilt = 0.32
        y2, z2 = z * math.cos(tilt) - y * math.sin(tilt), z * math.sin(tilt) + y * math.cos(tilt)
        pts.append((x, -y2, z2, rnd.random(), rnd.random()))
    return pts


def draw_sphere(img, cx, cy, radius, n, dot, seed=7, halo=True, gain=1.0):
    """Draw the particle sphere onto an RGBA image (already supersampled)."""
    pts = sphere_points(n, seed)
    pts.sort(key=lambda p: p[2])  # back to front
    light = (-0.45, -0.55, 0.70)
    ln = math.sqrt(sum(c * c for c in light))
    light = tuple(c / ln for c in light)

    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    ds = ImageDraw.Draw(shadow)
    for x, y, z, r1, r2 in pts:
        front = z >= 0
        lam = max(0.0, x * light[0] + y * light[1] + z * light[2])
        limb = 1 - abs(z)  # 1 at the silhouette
        # Grey → white: lit front dots and the rim are whitest; the back is mid grey.
        if front:
            v = 96 + 159 * min(1.0, 0.15 + 0.85 * lam + 0.3 * limb) ** 1.4
            a = 255
        else:
            v = 78 + 60 * limb
            a = int(150 + 80 * limb)
        v = max(70, min(255, int(v * gain)))
        size = dot * (0.55 + 0.9 * r1 ** 2) * (1.0 if front else 0.7)
        if r2 > 0.985:  # a few brighter "stars"
            size *= 1.9
            v, a = 255, 255
        px, py = cx + x * radius, cy + y * radius
        d.ellipse((px - size, py - size, px + size, py + size), fill=(v, v, v, a))
        if halo:
            hs = size * 1.6
            ds.ellipse((px - hs, py - hs, px + hs, py + hs), fill=(18, 19, 28, 150 if front else 70))
    if halo:
        # Soft dark halo: keeps grey/white dots legible on light backgrounds (taskbar, Explorer).
        shadow = shadow.filter(ImageFilter.GaussianBlur(max(1, dot * 0.5)))
        img.alpha_composite(shadow)
    img.alpha_composite(layer)


def icon(size):
    """Transparent icon at `size` px. Small sizes use fewer, bigger dots so they stay crisp."""
    ss = 4
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    if size <= 20:
        n, dot = 46, 1.05
    elif size <= 32:
        n, dot = 80, 1.0
    elif size <= 48:
        n, dot = 170, 0.95
    elif size <= 64:
        n, dot = 260, 0.9
    elif size <= 128:
        n, dot = 650, 0.85
    elif size <= 256:
        n, dot = 1700, 0.8
    else:
        n, dot = 4200, 0.75
    unit = S / size  # one output pixel, in supersampled px
    draw_sphere(img, S / 2, S / 2, S * 0.43, n, dot * unit * (size / 64) ** 0.12, halo=size >= 24)
    return img.resize((size, size), Image.LANCZOS)


# ───────── installer bitmaps ─────────

def font(names, size):
    for n in names:
        p = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", n)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def dot_field(img, box, seed, density=0.0016, maxa=90):
    """Scattered faint dots (the home-screen dot field) inside `box`."""
    rnd = random.Random(seed)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    for _ in range(int((x1 - x0) * (y1 - y0) * density)):
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        r = rnd.choice((0.6, 0.8, 1.0, 1.3))
        a = int(rnd.uniform(25, maxa))
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, a))


def vignette(w, h, color=BG_DARK, glow=(70, 64, 120), gx=0.5, gy=0.42, gr=0.75):
    """Dark panel with a soft violet glow behind the sphere."""
    img = Image.new("RGBA", (w, h), color + (255,))
    g = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(g)
    R = max(w, h) * gr / 2
    gd.ellipse((w * gx - R, h * gy - R, w * gx + R, h * gy + R), fill=glow + (90,))
    img.alpha_composite(g.filter(ImageFilter.GaussianBlur(R * 0.5)))
    return img


def sidebar(w=164, h=314):
    ss = 3
    img = vignette(w * ss, h * ss, gy=0.38)
    dot_field(img, (0, 0, w * ss, h * ss), 3, density=0.0009)
    draw_sphere(img, w * ss / 2, h * ss * 0.38, w * ss * 0.36, 2600, 0.62 * ss, halo=False)
    d = ImageDraw.Draw(img)
    f1 = font(["seguisb.ttf", "segoeuib.ttf", "arialbd.ttf"], 15 * ss)
    f2 = font(["segoeui.ttf", "arial.ttf"], 9 * ss)
    d.text((w * ss / 2, h * ss * 0.72), "CELESTE", font=f1, fill=(240, 240, 248), anchor="mm")
    d.text((w * ss / 2, h * ss * 0.72 + 17 * ss), "WORK STATION", font=f2, fill=(150, 152, 170), anchor="mm")
    d.line((w * ss * 0.3, h * ss * 0.72 + 30 * ss, w * ss * 0.7, h * ss * 0.72 + 30 * ss), fill=(90, 84, 160), width=ss)
    return img.resize((w, h), Image.LANCZOS)


def header(w=150, h=57):
    ss = 3
    img = vignette(w * ss, h * ss, gx=0.22, gy=0.5, gr=0.5)
    dot_field(img, (0, 0, w * ss, h * ss), 5, density=0.0012, maxa=70)
    draw_sphere(img, h * ss * 0.55, h * ss / 2, h * ss * 0.34, 700, 0.5 * ss, halo=False)
    d = ImageDraw.Draw(img)
    f1 = font(["seguisb.ttf", "arialbd.ttf"], 13 * ss)
    f2 = font(["segoeui.ttf", "arial.ttf"], 7 * ss)
    d.text((h * ss * 1.05, h * ss * 0.44), "CELESTE", font=f1, fill=(240, 240, 248), anchor="lm")
    d.text((h * ss * 1.06, h * ss * 0.72), "WORK STATION", font=f2, fill=(150, 152, 170), anchor="lm")
    return img.resize((w, h), Image.LANCZOS)


def wix_dialog(w=493, h=312):
    """WiX welcome/finish: art on the left 164px, white area on the right for the dialog text."""
    img = Image.new("RGBA", (w, h), (255, 255, 255, 255))
    img.alpha_composite(sidebar(164, h), (0, 0))
    return img


def wix_banner(w=493, h=58):
    """WiX page banner: dialog text is drawn on the left, so the art goes on the right."""
    ss = 3
    img = Image.new("RGBA", (w * ss, h * ss), (255, 255, 255, 255))
    panel = vignette(120 * ss, h * ss, gx=0.5, gy=0.5, gr=0.6)
    dot_field(panel, (0, 0, 120 * ss, h * ss), 9, density=0.0012, maxa=70)
    draw_sphere(panel, 60 * ss, h * ss / 2, h * ss * 0.36, 700, 0.5 * ss, halo=False)
    # Fade the panel's left edge into the white banner.
    mask = Image.new("L", panel.size, 255)
    md = ImageDraw.Draw(mask)
    for i in range(40 * ss):
        md.line((i, 0, i, h * ss), fill=int(255 * (i / (40 * ss)) ** 1.5))
    img.paste(panel, (w * ss - 120 * ss, 0), mask)
    return img.resize((w, h), Image.LANCZOS)


def save_bmp(img, path):
    img.convert("RGB").save(path, "BMP")


# ───────── main ─────────

def main():
    os.makedirs(INSTALLER, exist_ok=True)
    sizes = {
        "32x32.png": 32, "64x64.png": 64, "128x128.png": 128, "128x128@2x.png": 256, "icon.png": 512,
        "Square30x30Logo.png": 30, "Square44x44Logo.png": 44, "Square71x71Logo.png": 71, "Square89x89Logo.png": 89,
        "Square107x107Logo.png": 107, "Square142x142Logo.png": 142, "Square150x150Logo.png": 150,
        "Square284x284Logo.png": 284, "Square310x310Logo.png": 310, "StoreLogo.png": 50,
    }
    cache = {}
    get = lambda s: cache.setdefault(s, icon(s))
    for name, s in sizes.items():
        get(s).save(os.path.join(ICONS, name))
    # .ico with a hand-rendered image per size (not one image scaled down).
    ico_sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    imgs = [get(s) for s in ico_sizes]
    imgs[-1].save(os.path.join(ICONS, "icon.ico"), format="ICO", sizes=[(s, s) for s in ico_sizes], append_images=imgs[:-1])
    # .icns (macOS builds)
    try:
        get(1024).save(os.path.join(ICONS, "icon.icns"), format="ICNS")
    except Exception as e:  # noqa: BLE001
        print("icns skipped:", e)

    save_bmp(sidebar(), os.path.join(INSTALLER, "nsis-sidebar.bmp"))
    save_bmp(header(), os.path.join(INSTALLER, "nsis-header.bmp"))
    save_bmp(wix_dialog(), os.path.join(INSTALLER, "wix-dialog.bmp"))
    save_bmp(wix_banner(), os.path.join(INSTALLER, "wix-banner.bmp"))

    if "--preview" in sys.argv:
        os.makedirs(OUT, exist_ok=True)
        sheet = Image.new("RGBA", (1180, 560), (0, 0, 0, 0))
        bgs = [(255, 255, 255), (243, 243, 243), (32, 32, 32), BG_DARK]
        for i, bg in enumerate(bgs):
            x0 = i * 295
            sheet.paste(Image.new("RGBA", (295, 560), bg + (255,)), (x0, 0))
            sheet.alpha_composite(get(256), (x0 + 20, 20))
            x = x0 + 20
            for s in (16, 24, 32, 48, 64, 128):
                sheet.alpha_composite(get(s), (x, 330))
                x += s + 8
        sheet.save(os.path.join(OUT, "icons.png"))
        inst = Image.new("RGB", (700, 660), (240, 240, 240))
        inst.paste(sidebar().convert("RGB"), (10, 10))
        inst.paste(header().convert("RGB"), (190, 10))
        inst.paste(wix_banner().convert("RGB"), (190, 90))
        inst.paste(wix_dialog().convert("RGB"), (190, 170))
        inst.save(os.path.join(OUT, "installer.png"))
    print("ok")


if __name__ == "__main__":
    main()
