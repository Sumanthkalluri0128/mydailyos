#!/usr/bin/env python3
"""ORIGINAL hero scenes and widget backgrounds for FlexFit, drawn with Pillow (gradients, hills, a sun or moon, and one of our own companions).

  python3 tools/art/make_scenes.py <out dir that make_companions.py already filled>

Writes  <out>/hero/<name>.webp (1800x663; the quote is painted on the RIGHT, as the home screen expects)
        <out>/hero_small/<name>.webp (1200 wide, for the phone)   <out>/widget/bg-<id>.jpg (1000x500)   <out>/scenes.json
"""
import json, math, os, random, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
W, H = 1800, 663

def hexrgb(h): h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
def gradient(size, top, bottom):
    im = Image.new('RGB', size); d = ImageDraw.Draw(im)
    for y in range(size[1]): d.line([(0, y), (size[0], y)], fill=lerp(top, bottom, y / max(1, size[1] - 1)))
    return im

# name, sky top, sky bottom, sun colour, (sun x, y, r), hill colours (far -> near), quote, companion, accent
SCENES = [
    ('sunrise-run',   '#ffb36b', '#ffe9b8', '#fff3c4', (420, 300, 90),  ['#f4a76a', '#e58a5a', '#c76a4c'], 'Small steps,\nevery day.',        'sunny', '#ffb81f'),
    ('quiet-forest',  '#9fd9c0', '#e9f7e0', '#fffbe0', (1200, 180, 60), ['#7fc79a', '#4fa876', '#2f7f5c'], 'Rest is part\nof training.',   'moss',  '#3fae4a'),
    ('golden-dusk',   '#ff8a5c', '#ffd9a0', '#fff0c0', (860, 360, 110), ['#d9705a', '#a5524e', '#6e3a48'], 'Progress,\nnot perfection.',    'blaze', '#ff8a00'),
    ('ocean-glow',    '#7fc6ff', '#e0f4ff', '#ffffff', (300, 220, 70),  ['#6bb4e8', '#3f8fcf', '#256aa8'], 'Fuel well.\nMove often.',        'wave',  '#17a57a'),
    ('frosty-peaks',  '#b6d8ff', '#f1f8ff', '#ffffff', (1000, 200, 55), ['#c8dcf2', '#9ab9de', '#6f93c0'], 'One good day\nat a time.',      'frost', '#7fc6ff'),
    ('night-stars',   '#1c1740', '#4a3d8f', '#f4f0ff', (1100, 160, 52), ['#3b3280', '#2a2466', '#1c1848'], 'Your streak\nstarts today.',   'nova',  '#7a5cff'),
    ('lantern-meadow','#ffd27a', '#fff3cc', '#fff8dd', (560, 260, 80),  ['#d8c25a', '#b0a84a', '#8a8a3f'], 'Strong is\na habit.',            'spark', '#e8b84a'),
    ('misty-morning', '#c4d0e6', '#eef2fa', '#ffffff', (760, 240, 64),  ['#aab9d4', '#8b9fc0', '#6c82a8'], 'Be kind to your\nfuture self.',    'chomp', '#e0443a'),
]

def hills(d, colors, seed):
    r = random.Random(seed)
    for i, col in enumerate(colors):
        base = H * (0.62 + 0.11 * i); amp = 38 + 14 * i; ph = r.random() * 6; fr = 0.0035 + 0.0012 * i
        pts = [(x, base + amp * math.sin(x * fr + ph) + 14 * math.sin(x * fr * 2.7 + ph * 2)) for x in range(0, W + 20, 20)]
        d.polygon(pts + [(W, H), (0, H)], fill=hexrgb(col))

def make_hero(sc, out, comp_dir):
    name, top, bot, sun, (sx, sy, sr), hcols, quote, comp, accent = sc
    im = gradient((W, H), hexrgb(top), hexrgb(bot)).convert('RGBA')
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    for k, a in ((sr * 3, 40), (sr * 2, 70), (sr * 1.4, 110)): gd.ellipse([sx - k, sy - k, sx + k, sy + k], fill=hexrgb(sun) + (a,))
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(24)))
    d = ImageDraw.Draw(im)
    d.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=hexrgb(sun))
    if name == 'night-stars':
        r = random.Random(3)
        for _ in range(70): x, y, s = r.randint(0, W), r.randint(0, 330), r.choice((2, 2, 3, 4)); d.ellipse([x, y, x + s, y + s], fill=(255, 255, 255, 220))
    for cx, cy, s in ((300, 110, 1.0), (1000, 70, 0.8), (1500, 140, 1.1)):       # soft clouds
        if name != 'night-stars':
            for dx, dy, rr in ((0, 0, 40), (40, -14, 48), (86, 0, 38), (44, 12, 44)): d.ellipse([cx + dx * s - rr * s, cy + dy * s - rr * s * .6, cx + dx * s + rr * s, cy + dy * s + rr * s * .6], fill=(255, 255, 255, 120))
    hills(d, hcols, hash(name) % 1000)
    # our own companion, standing on the near hill on the left
    st = Image.open(os.path.join(comp_dir, 'stickers', comp, 'hype-0.webp')).convert('RGBA')
    st = st.resize((int(st.width * 1.9), int(st.height * 1.9)), Image.LANCZOS)
    im.alpha_composite(st, (150, H - st.height - 70))
    # the line of the day, painted on the RIGHT (the home screen keeps that side uncovered)
    f = ImageFont.truetype(FONT, 84); fs = ImageFont.truetype(FONT, 30)
    lines = quote.split('\n'); y = 170
    for ln in lines:
        tw = d.textlength(ln, font=f); x = W - 90 - tw
        d.text((x + 4, y + 5), ln, font=f, fill=(0, 0, 0, 90)); d.text((x, y), ln, font=f, fill=(255, 255, 255, 255)); y += 98
    d.rounded_rectangle([W - 90 - 150, y + 14, W - 90, y + 22], radius=4, fill=hexrgb(accent))
    lab = 'FlexFit'; d.text((W - 90 - d.textlength(lab, font=fs), y + 40), lab, font=fs, fill=(255, 255, 255, 235))
    im = im.convert('RGB')
    im.save(os.path.join(out, 'hero', name + '.webp'), 'WEBP', quality=82, method=6)
    small = im.resize((1200, int(1200 * H / W)), Image.LANCZOS)
    small.save(os.path.join(out, 'hero_small', name + '.webp'), 'WEBP', quality=82, method=6)
    return {'name': name, 'accent': accent, 'who': comp, 'w': 1200, 'h': small.height}

def make_widget(cid, accent, out):
    a = hexrgb(accent); W2, H2 = 1000, 500
    im = gradient((W2, H2), lerp(a, (20, 16, 40), 0.72), lerp(a, (255, 255, 255), 0.12) if False else lerp(a, (12, 10, 30), 0.35)).convert('RGBA')
    d = ImageDraw.Draw(im)
    r = random.Random(sum(map(ord, cid)))
    for _ in range(7):
        x, y, rr = r.randint(0, W2), r.randint(0, H2), r.randint(70, 190)
        ov = Image.new('RGBA', (W2, H2), (0, 0, 0, 0)); ImageDraw.Draw(ov).ellipse([x - rr, y - rr, x + rr, y + rr], fill=a + (46,)); im.alpha_composite(ov)
    im.convert('RGB').save(os.path.join(out, 'widget', f'bg-{cid}.jpg'), 'JPEG', quality=84)

def main(out):
    comps = json.load(open(os.path.join(out, 'companions.json')))
    for sub in ('hero', 'hero_small', 'widget'): os.makedirs(os.path.join(out, sub), exist_ok=True)
    meta = [make_hero(sc, out, out) for sc in SCENES]
    for cid, c in comps.items(): make_widget(cid, c['accent'], out)
    json.dump(meta, open(os.path.join(out, 'scenes.json'), 'w'), indent=1)
    print('wrote', len(meta), 'hero scenes and', len(comps), 'widget backgrounds')

if __name__ == '__main__':
    main(sys.argv[1])
