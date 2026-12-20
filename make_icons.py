"""Generate sleek anodized-graphite + optical-amber shotpot icons."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent / "src-tauri" / "icons"
OUT.mkdir(parents=True, exist_ok=True)


def make_icon(size: int = 512) -> Image.Image:
    s = size
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Warm darkroom anodized graphite rounded square
    base = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = base.load()
    for y in range(s):
        for x in range(s):
            t = (x * 0.45 + y * 0.55) / max(1, s - 1)
            r = int(34 - 16 * t)
            g = int(34 - 16 * t)
            b = int(38 - 18 * t)
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (s, s), 0)
    md = ImageDraw.Draw(mask)
    pad = int(s * 0.04)
    rad = int(s * 0.23)
    md.rounded_rectangle([pad, pad, s - pad, s - pad], radius=rad, fill=255)
    img.paste(base, (0, 0), mask)

    # Subtle machined inner rim
    d.rounded_rectangle([pad + 4, pad + 4, s - pad - 4, s - pad - 4], radius=rad - 4, outline=(243, 242, 238, 36), width=max(2, s // 96))

    cx, cy = s // 2, s // 2
    stroke = max(4, int(s * 0.05))
    margin = int(s * 0.20)
    arm = int(s * 0.13)
    c_col = (243, 242, 238, 240)
    for sx, sy in ((margin, margin), (s - margin, margin), (margin, s - margin), (s - margin, s - margin)):
        dx = arm if sx == margin else -arm
        dy = arm if sy == margin else -arm
        d.line([(sx, sy), (sx + dx, sy)], fill=c_col, width=stroke)
        d.line([(sx, sy), (sx, sy + dy)], fill=c_col, width=stroke)

    # Precision ivory optical lens ring
    r_out = int(s * 0.19)
    r_in = int(s * 0.115)
    d.ellipse([cx - r_out, cy - r_out, cx + r_out, cy + r_out], fill=(243, 242, 238, 245))
    d.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=(22, 22, 20, 255))

    # Leica-inspired shutter red dot (top right)
    dr = int(s * 0.048)
    dx0, dy0 = int(s * 0.70), int(s * 0.30)
    d.ellipse([dx0 - dr, dy0 - dr, dx0 + dr, dy0 + dr], fill=(239, 68, 68, 255))
    return img


base = make_icon(512)
base.save(OUT / "icon.png", "PNG")
base.resize((32, 32), Image.Resampling.LANCZOS).save(OUT / "32x32.png", "PNG")
base.resize((128, 128), Image.Resampling.LANCZOS).save(OUT / "128x128.png", "PNG")
base.resize((256, 256), Image.Resampling.LANCZOS).save(OUT / "128x128@2x.png", "PNG")
base.save(OUT / "icon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("ICONS_OK")
