#!/usr/bin/env python3
"""Draws a Discord alert as a picture of a bet slip (Max, 12-8: "Can you actually make a picture??? Every time").

novigAlerts.js hands it the slip on stdin as JSON (slipSpec() there: every word is worked out in JS, so the
picture and the message's text never disagree) and reads a PNG from stdout. Nothing here prices or fetches.

  { "book": "Novig", "book_logo": "public/logos/novig.png", "evc_logo": "public/evc_logo.jpg",
    "tag": "", "game": "GSW @ NOP", "when": "Tue, Dec 8 · 7:10 PM ET", "badge": "SGP", "count": "2 Pick Parlay",
    "price": "+290", "legs": [["10+", "Charles Bassey Points"], ["", "Charles Bassey double-double"]],
    (a leg may carry a third item, the book's own words with its side: ["+1.5", "MIA Heat Spread (1H)",
     ["No", "MEM Grizzlies win by over 1.5 points in 1H"]]; a Kalshi slip's, novigAlerts.kalshiWords)
    "stats": [["Odds", "3.90x"], ["EV", "+11.4%", "good"], ["QK", "0.60u"], ["Bet down to", "3.68x (+268)"], ["Fair", "+250"]],
    "notes": ["Game-time decision: ..."] }

Laid out like a book's slip (DraftKings' was the one Max sent): the EV Collective logo and the book's logo on top,
the game, the parlay and its price, a leg a line, then the numbers in light green boxes like a slip's stake buttons.
The fonts are Inter (fonts/, OFL), so the picture is the same on Railway as here.

  python3 slip_image.py < spec.json > slip.png
"""
import io
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
W = 1000          # drawn at twice what a phone shows
PAD = 48
INK, GREY, LINE = (20, 20, 20), (110, 110, 110), (222, 222, 222)
GREEN, PALE, RED = (36, 122, 52), (220, 242, 214), (196, 48, 48)


def font(weight, size):
    for name in (f'Inter-{weight}.otf', 'Inter-Regular.otf'):
        p = os.path.join(HERE, 'fonts', name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


F = {
    'game': font('Medium', 30), 'gameb': font('Bold', 30),
    'count': font('Bold', 44), 'price': font('ExtraBold', 50), 'dec': font('Medium', 34), 'badge': font('Bold', 26),
    'num': font('Bold', 36), 'leg': font('Regular', 36),
    'label': font('Medium', 24), 'value': font('Bold', 34), 'book': font('Bold', 36),
    'note': font('Regular', 26), 'tag': font('Bold', 24),
    'bw': font('Regular', 28), 'chip': font('Bold', 22),
}


def logo(path, size, round_=False):
    """A logo square on white, or None when its file is missing."""
    try:
        im = Image.open(os.path.join(HERE, path) if not os.path.isabs(path) else path).convert('RGBA')
    except Exception:
        return None
    # The EV Collective JPEG's near-white background, made white, so no grey box shows on the slip.
    px = im.load()
    for yy in range(im.height):
        for xx in range(im.width):
            r, g, b, a = px[xx, yy]
            if r > 232 and g > 232 and b > 232:
                px[xx, yy] = (255, 255, 255, a)
    im.thumbnail((size, size), Image.LANCZOS)
    tile = Image.new('RGBA', (size, size), (255, 255, 255, 0))
    tile.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    if round_:
        mask = Image.new('L', (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        tile.putalpha(Image.composite(tile.getchannel('A'), Image.new('L', (size, size), 0), mask))
    return tile


def wrap(text, f, width):
    """Lines of text no wider than width."""
    out, cur = [], ''
    for w in str(text).split(' '):
        t = (cur + ' ' + w).strip()
        if cur and f.getlength(t) > width:
            out.append(cur)
            cur = w
        else:
            cur = t
    return out + ([cur] if cur else [])


def draw(spec):
    # Measured on a tall canvas, then cut to what was used.
    im = Image.new('RGB', (W, 4000), 'white')
    d = ImageDraw.Draw(im)
    y = PAD - 8

    # The top: EV Collective's logo on the left, the book to bet it on at the right, with its logo.
    evc = logo(spec.get('evc_logo', 'public/evc_logo.jpg'), 150)
    if evc:
        im.paste(evc, (PAD - 10, y), evc)
    bk = logo(spec.get('book_logo', ''), 64, round_=True)
    name = str(spec.get('book', ''))
    nw = F['book'].getlength(name)
    bx = W - PAD - nw
    d.text((W - PAD, y + 34), 'Bet on', font=F['label'], fill=GREY, anchor='rm')
    d.text((bx, y + 82), name, font=F['book'], fill=INK, anchor='lm')
    if bk:
        im.paste(bk, (int(bx - 80), y + 50), bk)
    if spec.get('tag'):
        tag = str(spec['tag'])
        tw = F['tag'].getlength(tag) + 28
        d.rounded_rectangle((W - PAD - tw, y - 20, W - PAD, y + 14), 8, fill=RED if 'OUT' in tag else GREY)
        d.text((W - PAD - tw / 2, y - 3), tag, font=F['tag'], fill='white', anchor='mm')
    y += 160
    d.line((PAD, y, W - PAD, y), fill=LINE, width=2)
    y += 30

    # The game and when, "GS Warriors @ NO Pelicans · Tue, Dec 8 · 7:10 PM EST"; the time on a line of its
    # own when the two don't fit on one.
    game, when = str(spec.get('game', '')), str(spec.get('when', ''))
    x = PAD
    if game:
        d.text((x, y), game, font=F['gameb'], fill=INK)
        x += F['gameb'].getlength(game)
    if when:
        sep = '  ·  ' if game else ''
        if game and x + F['game'].getlength(sep + when) > W - PAD:
            y += 44
            x, sep = PAD, ''
        d.text((x, y), sep + when, font=F['game'], fill=GREY)
    if game or when:
        y += 58

    # The parlay: a green "SGP" box, "2 Pick Parlay", and its price at the right.
    badge = str(spec.get('badge', ''))
    x = PAD
    if badge:
        bw = F['badge'].getlength(badge) + 24
        d.rounded_rectangle((x, y + 4, x + bw, y + 48), 8, outline=GREEN, width=3)
        d.text((x + bw / 2, y + 26), badge, font=F['badge'], fill=GREEN, anchor='mm')
        x += bw + 18
    d.text((x, y + 26), str(spec.get('count', '')), font=F['count'], fill=INK, anchor='lm')
    # The price in bold, "5.75x", with the American odds beside it in grey, "(+475)". The words come from novigAlerts.js.
    dec = str(spec.get('decimal', ''))
    dx = W - PAD
    if dec:
        d.text((dx, y + 30), dec, font=F['dec'], fill=GREY, anchor='rm')
        dx -= F['dec'].getlength(dec) + 12
    d.text((dx, y + 26), str(spec.get('price', '')), font=F['price'], fill=INK, anchor='rm')
    y += 84

    # A leg a line: a ring, the number in bold, a bar, then whose leg and the stat. Long legs wrap.
    for leg in spec.get('legs', []):
        num, text = leg[0], leg[1]
        words = leg[2] if len(leg) > 2 else None
        cy = y + 22
        d.ellipse((PAD + 2, cy - 16, PAD + 34, cy + 16), outline=GREEN, width=3)
        d.ellipse((PAD + 11, cy - 7, PAD + 25, cy + 7), fill=GREEN)
        x = PAD + 58
        if num:
            d.text((x, cy), num, font=F['num'], fill=INK, anchor='lm')
            x += F['num'].getlength(num) + 16
            d.line((x, cy - 20, x, cy + 20), fill=INK, width=2)
            x += 18
        lines = wrap(text, F['leg'], W - PAD - x)
        for i, ln in enumerate(lines):
            d.text((x, cy + i * 46), ln, font=F['leg'], fill=INK, anchor='lm')
        y += 46 * max(1, len(lines)) + 20
        # The book's own words for the leg, under it in grey, with a red No or a green Yes: what to tap on the
        # book's slip (Max, 12-16: a +1.5 leg was bet as the other team's -1.5; Kalshi's slip says "No · MEM
        # Grizzlies win by over 1.5 points in 1H").
        if words:
            side, said = words
            bx, by = PAD + 58, y - 6
            lab = f"{spec.get('book', '')}:"
            d.text((bx, by + 20), lab, font=F['bw'], fill=GREY, anchor='lm')
            bx += F['bw'].getlength(lab) + 12
            if side:
                cw = F['chip'].getlength(side) + 22
                d.rounded_rectangle((bx, by + 2, bx + cw, by + 38), 8, fill=RED if side == 'No' else GREEN)
                d.text((bx + cw / 2, by + 20), side, font=F['chip'], fill='white', anchor='mm')
                bx += cw + 12
            said_lines = wrap(said, F['bw'], W - PAD - bx)
            for i, ln in enumerate(said_lines):
                d.text((bx, by + 20 + i * 38), ln, font=F['bw'], fill=(70, 70, 70), anchor='lm')
            y += 38 * len(said_lines) + 18

    # A dotted line, as on a slip.
    y += 8
    for x in range(PAD, W - PAD, 12):
        d.line((x, y, x + 5, y), fill=(190, 190, 190), width=3)
    y += 30

    # The numbers in boxes like a slip's stake buttons, two to a row: EV and QK, then bet down to and fair.
    stats = spec.get('stats', [])
    rows = [stats[i:i + 2] for i in range(0, len(stats), 2)]
    for row in rows:
        if not row:
            continue
        gap = 16
        bw = (W - 2 * PAD - gap * (len(row) - 1)) / len(row)
        for i, st in enumerate(row):
            label, value = st[0], st[1]
            mood = st[2] if len(st) > 2 else ''
            x0 = PAD + i * (bw + gap)
            d.rounded_rectangle((x0, y, x0 + bw, y + 104), 18, fill=PALE)
            d.text((x0 + bw / 2, y + 30), label, font=F['label'], fill=GREY, anchor='mm')
            d.text((x0 + bw / 2, y + 70), value, font=F['value'], fill=GREEN if mood == 'good' else RED if mood == 'bad' else INK, anchor='mm')
        y += 104 + 16

    # Notes (moved up, a game-time decision, a modelled fair value), small, under the rest.
    notes = [n for n in spec.get('notes', []) if n]
    if notes:
        y += 8
        for n in notes:
            for ln in wrap(n, F['note'], W - 2 * PAD):
                d.text((PAD, y), ln, font=F['note'], fill=GREY)
                y += 36
    y += PAD - 16
    return im.crop((0, 0, W, int(y)))


def main():
    spec = json.load(sys.stdin)
    buf = io.BytesIO()
    draw(spec).save(buf, 'PNG', optimize=True)
    sys.stdout.buffer.write(buf.getvalue())


if __name__ == '__main__':
    main()
