#!/usr/bin/env python3
"""ORIGINAL companion art for FlexFit, drawn with Pillow. No third-party characters, no traced or derived art.

  python3 tools/art/make_companions.py <out dir>

Writes  <out>/stickers/<id>/<category>-<n>.webp  and  <out>/manifest.json  ({ id: { category: [[name, w, h], ...] } }).
These are simple, deliberately plain placeholders: a real illustrator can replace any file (same names) without touching code.
"""
import json, math, os, sys
from PIL import Image, ImageDraw

S = 4                    # supersampling
W = 256
INK = (46, 38, 64, 255)
WHITE = (255, 255, 255, 255)
BLUSH = (255, 140, 160, 150)

# id, display name, body, belly, accent (also used for widgets / scenes)
COMPANIONS = [
    ('sunny', 'Sunny', (255, 205, 60), (255, 236, 160), '#ffb81f'),
    ('moss',  'Moss',  (84, 178, 96),  (170, 224, 160), '#3fae4a'),
    ('chomp', 'Chomp', (232, 84, 76),  (255, 190, 170), '#e0443a'),
    ('blaze', 'Blaze', (255, 140, 40), (255, 208, 150), '#ff8a00'),
    ('wave',  'Wave',  (40, 176, 160), (160, 232, 216), '#17a57a'),
    ('frost', 'Frost', (130, 196, 255), (222, 242, 255), '#7fc6ff'),
    ('spark', 'Spark', (232, 184, 74), (255, 232, 160), '#e8b84a'),
    ('nova',  'Nova',  (130, 98, 240), (205, 190, 255), '#7a5cff'),
    ('sage',  'Sage',  (120, 146, 182), (200, 214, 232), '#8da2c0'),
]

def sc(v): return int(round(v * S))
def pt(p): return (sc(p[0]), sc(p[1]))
def dk(c, f=0.72): return (int(c[0] * f), int(c[1] * f), int(c[2] * f), 255)
def rgba(c): return (c[0], c[1], c[2], 255)

class Pen:
    def __init__(self):
        self.im = Image.new('RGBA', (W * S, W * S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)
    def ell(self, cx, cy, rx, ry, fill, outline=INK, w=2.2):
        self.d.ellipse([sc(cx - rx), sc(cy - ry), sc(cx + rx), sc(cy + ry)], fill=fill, outline=outline, width=sc(w) if outline else 0)
    def poly(self, pts, fill, outline=INK, w=2.2):
        self.d.polygon([pt(p) for p in pts], fill=fill)
        if outline: self.d.line([pt(p) for p in pts + [pts[0]]], fill=outline, width=sc(w), joint='curve')
    def line(self, pts, fill=INK, w=3.2):
        self.d.line([pt(p) for p in pts], fill=fill, width=sc(w), joint='curve')
    def arc(self, box, a0, a1, fill=INK, w=3.2):
        self.d.arc([sc(box[0]), sc(box[1]), sc(box[2]), sc(box[3])], a0, a1, fill=fill, width=sc(w))
    def rect(self, box, fill, outline=INK, w=2.2, r=6):
        self.d.rounded_rectangle([sc(box[0]), sc(box[1]), sc(box[2]), sc(box[3])], radius=sc(r), fill=fill, outline=outline, width=sc(w) if outline else 0)
    def text(self, xy, s, fill=INK, size=34):
        from PIL import ImageFont
        f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', sc(size))
        self.d.text(pt(xy), s, fill=fill, font=f, anchor='mm')

def star(cx, cy, r, fill, rot=-90):
    pts = []
    for i in range(10):
        a = math.radians(rot + i * 36); rr = r if i % 2 == 0 else r * 0.45
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return pts

def heart(p, cx, cy, s, fill=(238, 70, 110, 255)):
    p.ell(cx - s * 0.5, cy - s * 0.3, s * 0.55, s * 0.55, fill, None)
    p.ell(cx + s * 0.5, cy - s * 0.3, s * 0.55, s * 0.55, fill, None)
    p.poly([(cx - s * 1.02, cy - s * 0.1), (cx + s * 1.02, cy - s * 0.1), (cx, cy + s * 1.05)], fill, None)

def sparkle(p, cx, cy, r, fill=(255, 241, 150, 255)):
    p.poly([(cx, cy - r), (cx + r * 0.28, cy - r * 0.28), (cx + r, cy), (cx + r * 0.28, cy + r * 0.28), (cx, cy + r), (cx - r * 0.28, cy + r * 0.28), (cx - r, cy), (cx - r * 0.28, cy - r * 0.28)], fill, None)

# ---- silhouette features (behind the body) and head accessories (in front), one look per companion
def behind(p, cid, body):
    c, dkc = rgba(body), dk(body)
    if cid == 'sunny':
        for i in range(12):
            a = math.radians(i * 30); cx, cy = 128 + 76 * math.cos(a), 148 + 70 * math.sin(a)
            p.poly([(128 + 66 * math.cos(a - 0.17), 148 + 60 * math.sin(a - 0.17)), (128 + 98 * math.cos(a), 148 + 92 * math.sin(a)), (128 + 66 * math.cos(a + 0.17), 148 + 60 * math.sin(a + 0.17))], (255, 176, 40, 255))
    if cid == 'chomp':
        p.poly([(68, 112), (60, 62), (104, 92)], dkc); p.poly([(188, 112), (196, 62), (152, 92)], dkc)
    if cid == 'frost':
        for dx, h in ((-34, 44), (0, 58), (34, 44)):
            p.poly([(128 + dx - 16, 92), (128 + dx, 92 - h), (128 + dx + 16, 92)], (200, 232, 255, 255))

def front(p, cid, body):
    c = rgba(body)
    if cid == 'moss':
        p.line([(128, 84), (128, 70)], (60, 120, 60, 255), 4)
        p.poly([(128, 72), (104, 54), (118, 40), (140, 52)], (120, 214, 110, 255))
    if cid == 'blaze':
        for dx, h in ((-22, 40), (0, 56), (22, 40)):
            p.poly([(128 + dx - 14, 92), (128 + dx, 92 - h), (128 + dx + 14, 92)], (255, 96, 30, 255))
        p.poly([(120, 92), (128, 66), (136, 92)], (255, 220, 90, 255), None)
    if cid == 'wave':
        p.arc((100, 52, 156, 108), 200, 20, (24, 120, 130, 255), 7)
        p.ell(150, 66, 7, 7, (24, 120, 130, 255), None)
    if cid == 'spark':
        p.poly([(132, 40), (112, 76), (128, 76), (118, 100), (148, 64), (130, 64), (144, 40)], (255, 232, 90, 255))
    if cid == 'nova':
        p.poly(star(128, 104, 14, None), (255, 236, 130, 255))
        p.poly(star(176, 70, 10, None), (255, 236, 130, 255))
    if cid == 'sage':
        p.ell(128, 82, 13, 13, dk(body, 0.8))
        p.line([(100, 100), (156, 100)], (240, 240, 250, 255), 5)

def body_parts(p, body, belly, raised=False, lift=False):
    c, bl = rgba(body), rgba(belly)
    p.ell(96, 208, 20, 12, dk(body, 0.85)); p.ell(160, 208, 20, 12, dk(body, 0.85))      # feet
    ay = 118 if raised else 164
    p.ell(54, ay, 15, 21, dk(body, 0.9)); p.ell(202, ay, 15, 21, dk(body, 0.9))            # arms
    p.ell(128, 148, 76, 68, c)                                                               # body
    p.ell(128, 172, 44, 34, bl, None)                                                        # belly

def eyes(p, kind, body):
    L, R = (102, 130), (154, 130)
    if kind == 'open':
        for x, y in (L, R): p.ell(x, y, 11, 13, WHITE); p.ell(x + 1, y + 1, 6, 8, INK, None); p.ell(x + 3, y - 3, 2.4, 2.4, WHITE, None)
    elif kind == 'happy':
        for x, y in (L, R): p.arc((x - 11, y - 8, x + 11, y + 12), 200, 340, INK, 4)
    elif kind == 'closed':
        for x, y in (L, R): p.arc((x - 11, y - 10, x + 11, y + 8), 20, 160, INK, 4)
    elif kind == 'wide':
        for x, y in (L, R): p.ell(x, y, 14, 16, WHITE); p.ell(x, y, 3.4, 3.4, INK, None)
    elif kind == 'angry':
        for x, y in (L, R): p.ell(x, y + 2, 10, 11, WHITE); p.ell(x, y + 3, 5.5, 6.5, INK, None)
        p.line([(86, 112), (116, 122)], INK, 5); p.line([(170, 112), (140, 122)], INK, 5)
    elif kind == 'smug':
        for x, y in (L, R): p.ell(x, y, 11, 12, WHITE); p.ell(x + 2, y + 3, 6, 6, INK, None); p.rect((x - 12, y - 14, x + 12, y - 1), rgba(body), None, 0, 3)
        p.line([(90, 130), (114, 130)], INK, 3.4); p.line([(142, 130), (166, 130)], INK, 3.4)
    elif kind == 'heart':
        heart(p, L[0], L[1] + 4, 8); heart(p, R[0], R[1] + 4, 8)
    elif kind == 'cool':
        p.rect((82, 118, 124, 142), (30, 30, 44, 255), INK, 2, 8); p.rect((132, 118, 174, 142), (30, 30, 44, 255), INK, 2, 8)
        p.line([(124, 126), (132, 126)], INK, 4); p.line([(90, 124), (100, 122)], (170, 190, 230, 255), 3)
    elif kind == 'cry':
        for x, y in (L, R): p.arc((x - 11, y - 10, x + 11, y + 8), 20, 160, INK, 4)
        for x in (L[0], R[0]): p.poly([(x - 4, y := 146), (x + 4, 146), (x, 158)], (120, 190, 255, 255), None); p.ell(x, 164, 5, 7, (120, 190, 255, 255), None)
    elif kind == 'dizzy':
        for x, y in (L, R): p.line([(x - 8, y - 8), (x + 8, y + 8)], INK, 4); p.line([(x + 8, y - 8), (x - 8, y + 8)], INK, 4)

def mouth(p, kind):
    if kind == 'smile': p.arc((108, 136, 148, 172), 20, 160, INK, 4)
    elif kind == 'grin': p.d.pieslice([sc(100), sc(140), sc(156), sc(186)], 0, 180, fill=(120, 40, 60, 255), outline=INK, width=sc(3)); p.ell(128, 176, 12, 6, (255, 130, 140, 255), None)
    elif kind == 'o': p.ell(128, 164, 8, 11, (120, 40, 60, 255))
    elif kind == 'flat': p.line([(114, 164), (142, 164)], INK, 4)
    elif kind == 'frown': p.arc((108, 160, 148, 190), 200, 340, INK, 4)
    elif kind == 'smirk': p.arc((112, 150, 156, 178), 10, 130, INK, 4)
    elif kind == 'wavy': p.line([(106, 164), (116, 158), (128, 166), (140, 158), (150, 164)], INK, 3.6)
    elif kind == 'tongue': p.arc((108, 136, 148, 172), 20, 160, INK, 4); p.ell(132, 172, 7, 9, (255, 120, 140, 255))

def cheeks(p): p.ell(80, 152, 10, 6, BLUSH, None); p.ell(176, 152, 10, 6, BLUSH, None)

# ---- props, one per category
def cup(p, x, y, straw=True, boba=False):
    p.poly([(x - 18, y - 30), (x + 18, y - 30), (x + 13, y + 20), (x - 13, y + 20)], (235, 245, 255, 255))
    p.poly([(x - 16, y - 8), (x + 16, y - 8), (x + 13, y + 20), (x - 13, y + 20)], (150, 110, 80, 255), None)
    if straw: p.line([(x + 4, y - 30), (x + 12, y - 58)], (230, 80, 100, 255), 5)
    if boba:
        for dx, dy in ((-6, 12), (4, 14), (-1, 5), (8, 6)): p.ell(x + dx, y + dy, 3.4, 3.4, INK, None)
def bowl(p, x, y, fill, steam=False, noodles=False):
    p.d.pieslice([sc(x - 32), sc(y - 26), sc(x + 32), sc(y + 22)], 0, 180, fill=(250, 250, 255, 255), outline=INK, width=sc(2.2))
    p.ell(x, y - 2, 28, 9, fill)
    if noodles:
        for i in (-14, -4, 6, 16): p.arc((x + i - 8, y - 18, x + i + 8, y + 2), 200, 340, (255, 214, 120, 255), 3)
        p.line([(x + 6, y - 22), (x + 34, y - 52)], INK, 3); p.line([(x + 14, y - 20), (x + 40, y - 46)], INK, 3)
def book(p, x, y):
    p.rect((x - 34, y - 22, x - 1, y + 22), (255, 255, 255, 255), INK, 2.2, 3); p.rect((x + 1, y - 22, x + 34, y + 22), (255, 255, 255, 255), INK, 2.2, 3)
    for i in (-12, -2, 8): p.line([(x - 28, y + i), (x - 8, y + i)], (170, 180, 210, 255), 2); p.line([(x + 8, y + i), (x + 28, y + i)], (170, 180, 210, 255), 2)
def dumbbell(p, x, y):
    p.line([(x - 30, y), (x + 30, y)], INK, 6)
    for dx in (-34, 34): p.rect((x + dx - 8, y - 20, x + dx + 8, y + 20), (90, 96, 120, 255), INK, 2.2, 4)
    for dx in (-48, 48): p.rect((x + dx - 6, y - 12, x + dx + 6, y + 12), (130, 136, 160, 255), INK, 2.2, 3)
def zzz(p):
    for i, (x, y, s) in enumerate(((176, 100, 26), (200, 70, 32), (224, 38, 38))): p.text((x, y), 'z', (110, 120, 220, 255), s)
def confetti(p):
    cols = [(255, 90, 120, 255), (90, 200, 255, 255), (255, 214, 70, 255), (120, 220, 120, 255)]
    import random
    r = random.Random(7)
    for i in range(16): p.ell(r.randint(30, 226), r.randint(18, 120), 4, 4, cols[i % 4], None)
def party_hat(p): p.poly([(100, 96), (128, 36), (156, 96)], (255, 120, 170, 255)); p.ell(128, 34, 7, 7, (255, 230, 90, 255)); p.line([(108, 80), (148, 80)], (255, 230, 90, 255), 4)
def controller(p, x, y):
    p.rect((x - 36, y - 16, x + 36, y + 18), (60, 66, 92, 255), INK, 2.2, 14)
    p.line([(x - 22, y), (x - 10, y)], (230, 235, 255, 255), 4); p.line([(x - 16, y - 6), (x - 16, y + 6)], (230, 235, 255, 255), 4)
    p.ell(x + 12, y + 2, 4.2, 4.2, (255, 110, 120, 255), None); p.ell(x + 24, y - 4, 4.2, 4.2, (110, 200, 255, 255), None)
def laptop(p, x, y):
    p.rect((x - 36, y - 30, x + 36, y + 8), (60, 70, 100, 255), INK, 2.2, 4); p.rect((x - 30, y - 24, x + 30, y + 2), (150, 220, 255, 255), None, 0, 2)
    p.poly([(x - 46, y + 12), (x + 46, y + 12), (x + 38, y + 22), (x - 38, y + 22)], (190, 196, 214, 255))
def bolts(p):
    for a in range(0, 360, 45):
        r = math.radians(a); x, y = 128 + 104 * math.cos(r), 148 + 98 * math.sin(r)
        p.poly([(x - 6, y - 12), (x + 8, y - 2), (x, y), (x + 6, y + 14), (x - 8, y + 2), (x, y)], (255, 230, 70, 255), None)
def bubbles(p):
    for x, y, r in ((44, 70, 14), (214, 84, 11), (196, 40, 8), (70, 36, 7), (232, 140, 9)): p.ell(x, y, r, r, (210, 240, 255, 200), (120, 190, 240, 255), 2)
def burger(p, x, y):
    p.d.pieslice([sc(x - 32), sc(y - 38), sc(x + 32), sc(y + 14)], 180, 360, fill=(222, 156, 80, 255), outline=INK, width=sc(2.2))
    p.rect((x - 34, y - 2, x + 34, y + 8), (110, 200, 90, 255), INK, 2, 4); p.rect((x - 32, y + 8, x + 32, y + 22), (140, 80, 60, 255), INK, 2, 5); p.rect((x - 30, y + 22, x + 30, y + 32), (222, 156, 80, 255), INK, 2, 6)
def pizza(p, x, y):
    p.poly([(x - 34, y - 26), (x + 34, y - 26), (x, y + 40)], (255, 206, 90, 255)); p.rect((x - 38, y - 34, x + 38, y - 22), (222, 156, 80, 255), INK, 2.2, 6)
    for dx, dy in ((-10, -10), (8, -4), (-2, 12)): p.ell(x + dx, y + dy, 6, 6, (230, 70, 70, 255), None)
def thumb(p, x, y):
    p.ell(x, y + 6, 22, 20, dk((255, 214, 170), 1)[:3] + (255,), INK, 2.2); p.rect((x - 8, y - 34, x + 8, y - 6), (255, 214, 170, 255), INK, 2.2, 7)
def vsign(p, x, y):
    p.ell(x, y + 12, 20, 18, (255, 214, 170, 255)); p.rect((x - 14, y - 38, x - 4, y - 2), (255, 214, 170, 255), INK, 2.2, 5); p.rect((x + 4, y - 38, x + 14, y - 2), (255, 214, 170, 255), INK, 2.2, 5)
def sweat(p):
    for x, y in ((206, 96), (222, 118)): p.poly([(x - 6, y), (x + 6, y), (x, y - 14)], (130, 200, 255, 255), None); p.ell(x, y + 2, 6, 7, (130, 200, 255, 255), None)
def qmark(p, x, y, s=44): p.text((x, y), '?', (120, 90, 220, 255), s)
def towel(p): p.rect((84, 84, 172, 104), (130, 210, 240, 255), INK, 2.2, 8)
def leaf_tea(p, x, y):
    p.rect((x - 24, y - 20, x + 18, y + 22), (255, 255, 255, 255), INK, 2.2, 8); p.arc((x + 8, y - 12, x + 34, y + 14), 270, 90, INK, 4)
    for dx in (-10, 2): p.arc((x + dx - 6, y - 52, x + dx + 6, y - 28), 90, 270, (180, 200, 220, 255), 3)
def run_lines(p):
    for y in (118, 150, 182): p.line([(14, y), (40, y)], (160, 170, 210, 255), 4)
    p.rect((88, 96, 168, 110), (255, 255, 255, 255), INK, 2.2, 6)

# category -> (eyes, mouth, raised arms, extras fn(p, body))
def cats():
    return {
        'hype':     ('happy', 'grin', True,  lambda p, b: (sparkle(p, 36, 56, 12), sparkle(p, 220, 50, 14), sparkle(p, 230, 110, 8))),
        'laugh':    ('closed', 'grin', False, lambda p, b: (p.ell(70, 150, 4, 7, (120, 190, 255, 255), None), p.ell(186, 150, 4, 7, (120, 190, 255, 255), None))),
        'thumbs':   ('happy', 'smile', False, lambda p, b: thumb(p, 212, 152)),
        'peace':    ('happy', 'tongue', False, lambda p, b: vsign(p, 212, 160)),
        'smug':     ('smug', 'smirk', False, lambda p, b: None),
        'think':    ('open', 'flat', False, lambda p, b: (qmark(p, 208, 74), p.line([(184, 150), (170, 164)], INK, 3))),
        'confused': ('dizzy', 'wavy', False, lambda p, b: qmark(p, 206, 70)),
        'cool':     ('cool', 'smirk', False, lambda p, b: None),
        'love':     ('heart', 'smile', False, lambda p, b: (heart(p, 40, 70, 12), heart(p, 220, 56, 9))),
        'shock':    ('wide', 'o', True, lambda p, b: sweat(p)),
        'angry':    ('angry', 'frown', False, lambda p, b: (p.line([(190, 96), (206, 84)], (230, 60, 60, 255), 5), p.line([(206, 100), (222, 112)], (230, 60, 60, 255), 5))),
        'cry':      ('cry', 'frown', False, lambda p, b: None),
        'sleep':    ('closed', 'smile', False, lambda p, b: zzz(p)),
        'chill':    ('closed', 'smile', False, lambda p, b: leaf_tea(p, 208, 164)),
        'party':    ('happy', 'grin', True, lambda p, b: (confetti(p), party_hat(p))),
        'power':    ('angry', 'grin', True, lambda p, b: bolts(p)),
        'lift':     ('angry', 'grin', True, lambda p, b: dumbbell(p, 128, 70)),
        'sport':    ('open', 'grin', False, lambda p, b: run_lines(p)),
        'drink':    ('happy', 'smile', False, lambda p, b: cup(p, 208, 152)),
        'boba':     ('happy', 'smile', False, lambda p, b: cup(p, 208, 152, True, True)),
        'eat':      ('happy', 'grin', False, lambda p, b: p.ell(208, 160, 20, 16, (255, 190, 110, 255))),
        'noodles':  ('happy', 'smile', False, lambda p, b: bowl(p, 128, 214, (255, 168, 90, 255), noodles=True)),
        'rice':     ('happy', 'smile', False, lambda p, b: bowl(p, 128, 214, (255, 255, 255, 255))),
        'burger':   ('happy', 'grin', False, lambda p, b: burger(p, 208, 170)),
        'pizza':    ('happy', 'grin', False, lambda p, b: pizza(p, 208, 160)),
        'game':     ('open', 'smile', False, lambda p, b: controller(p, 128, 214)),
        'laptop':   ('open', 'flat', False, lambda p, b: laptop(p, 128, 210)),
        'study':    ('open', 'flat', False, lambda p, b: book(p, 128, 212)),
        'read':     ('open', 'smile', False, lambda p, b: book(p, 128, 212)),
        'bath':     ('closed', 'smile', False, lambda p, b: (bubbles(p), towel(p))),
    }

VARIANTS = {'hype': 2, 'laugh': 2, 'thumbs': 2, 'eat': 2, 'lift': 2, 'sleep': 2, 'think': 2, 'chill': 2, 'read': 2, 'study': 2}

def render(cid, body, belly, cat, variant):
    p = Pen()
    eye, mth, raised, extra = cats()[cat]
    if variant == 1:     # a second take: different eyes / mouth so a repeat is not identical
        eye = {'open': 'happy', 'happy': 'open', 'closed': 'happy', 'angry': 'open'}.get(eye, eye)
        mth = {'smile': 'grin', 'grin': 'smile', 'flat': 'smile'}.get(mth, mth)
    behind(p, cid, body)
    body_parts(p, body, belly, raised=raised)
    front(p, cid, body)
    cheeks(p); eyes(p, eye, body); mouth(p, mth)
    extra(p, body)
    im = p.im.resize((W * 2 // 1, W * 2 // 1), Image.LANCZOS) if False else p.im.resize((W, W), Image.LANCZOS)
    bbox = im.getbbox()
    pad = 6
    im = im.crop((max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(W, bbox[2] + pad), min(W, bbox[3] + pad)))
    return im

def main(out):
    manifest = {}
    for cid, name, body, belly, accent in COMPANIONS:
        os.makedirs(os.path.join(out, 'stickers', cid), exist_ok=True)
        manifest[cid] = {}
        for cat in cats():
            for v in range(VARIANTS.get(cat, 1)):
                im = render(cid, body, belly, cat, v)
                fn = f'{cat}-{v}'
                im.save(os.path.join(out, 'stickers', cid, fn + '.webp'), 'WEBP', quality=88, method=6)
                manifest[cid].setdefault(cat, []).append([fn, im.width, im.height])
    json.dump(manifest, open(os.path.join(out, 'manifest.json'), 'w'))
    json.dump({c[0]: {'name': c[1], 'accent': c[4]} for c in COMPANIONS}, open(os.path.join(out, 'companions.json'), 'w'), indent=1)
    print('wrote', sum(len(v) for m in manifest.values() for v in m.values()), 'stickers for', len(manifest), 'companions')

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'art_out')
