#!/usr/bin/env python3
"""おんがく理論ラボのアプリアイコンを生成する。
1024px マスターから各サイズを書き出す。"""
from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.join(os.path.dirname(__file__), '..')
os.makedirs(os.path.join(OUT, 'icons'), exist_ok=True)

FONT = '/usr/share/fonts/truetype/noto/NotoMusic-Regular.ttf'
CLEF = '\U0001d11e'  # 𝄞

TOP = (45, 106, 138)     # #2d6a8a
BOTTOM = (24, 58, 79)    # #183a4f
ACCENT = (224, 138, 76)  # #e08a4c


def gradient(size):
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        t = y / (size - 1)
        r = int(TOP[0] + (BOTTOM[0] - TOP[0]) * t)
        g = int(TOP[1] + (BOTTOM[1] - TOP[1]) * t)
        b = int(TOP[2] + (BOTTOM[2] - TOP[2]) * t)
        for x in range(size):
            px[x, y] = (r, g, b)
    return img


def draw_icon(size, *, clef_scale=0.55, rounded=False, staff=True):
    img = gradient(size).convert('RGBA')
    d = ImageDraw.Draw(img, 'RGBA')
    # 五線（うっすら）
    if staff:
        cx, cy = size / 2, size / 2
        span = size * 0.52
        gap = size * 0.055
        for i in range(5):
            y = cy - 2 * gap + i * gap
            d.line([(cx - span / 2, y), (cx + span / 2, y)],
                   fill=(255, 255, 255, 46), width=max(2, size // 170))
    # ト音記号
    fs = int(size * clef_scale)
    font = ImageFont.truetype(FONT, fs)
    bbox = d.textbbox((0, 0), CLEF, font=font)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (size - w) / 2 - bbox[0]
    y = (size - h) / 2 - bbox[1] - size * 0.10
    d.text((x, y), CLEF, font=font, fill=(255, 255, 255, 255))
    # 下部のアクセントドット（音符の玉のイメージ）
    r = size * 0.035
    d.ellipse([size/2 - r, size * 0.865 - r, size/2 + r, size * 0.865 + r],
              fill=ACCENT + (255,))
    if rounded:
        mask = Image.new('L', (size, size), 0)
        md = ImageDraw.Draw(mask)
        rad = int(size * 0.22)
        md.rounded_rectangle([0, 0, size - 1, size - 1], radius=rad, fill=255)
        out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        return out
    return img.convert('RGB')


master = draw_icon(1024)
master.save(os.path.join(OUT, 'icons', 'icon-512.png'))  # そのまま512でも使うが一応1024で保存し直す
master.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'icons', 'icon-512.png'))
master.resize((192, 192), Image.LANCZOS).save(os.path.join(OUT, 'icons', 'icon-192.png'))

# マスカブル（余白を広めに取る）
maskable = draw_icon(1024, clef_scale=0.44)
maskable.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'icons', 'icon-maskable-512.png'))

# iOS ホーム画面用（角丸なし・全面塗り）
draw_icon(180, clef_scale=0.52).save(os.path.join(OUT, 'apple-touch-icon.png'))
draw_icon(1024, clef_scale=0.52).resize((180, 180), Image.LANCZOS)  # 念のため再生成と一致確認用

# ファビコン
fav = draw_icon(256, clef_scale=0.55, staff=False)
fav.resize((32, 32), Image.LANCZOS).save(os.path.join(OUT, 'favicon-32.png'))
fav.resize((16, 16), Image.LANCZOS).save(os.path.join(OUT, 'favicon-16.png'))
fav.save(os.path.join(OUT, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)])

print('icons written:', sorted(os.listdir(os.path.join(OUT, 'icons'))),
      '+ apple-touch-icon.png, favicon-16/32.png, favicon.ico')
