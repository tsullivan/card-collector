#!/usr/bin/env python3
"""Make the printable comic checklist PDF. See SKILL.md. Needs reportlab."""
import argparse, collections, datetime, json, re, sys
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ap = argparse.ArgumentParser()
ap.add_argument('out')
ap.add_argument('--have', nargs='+', default=[], help='get_values JSON of tabs whose issues are owned')
ap.add_argument('--want', nargs='+', default=[], help='get_values JSON of tabs whose issues are not owned')
ap.add_argument('--missing', action='append', default=[], metavar='"Series (Year)=1,3"',
                help='unowned issues that are on no tab')
ap.add_argument('--pages', type=int, default=2)
a = ap.parse_args()

def issue(n):
    return re.sub(r'\s*\(\d+\)$', '', n)  # drop the legacy number: "4 (730)" -> "4"

g = collections.defaultdict(dict)
for own, files in ((True, a.have), (False, a.want)):
    for f in files:
        v = json.load(open(f))['values']
        for row in v[1:]:
            r = dict(zip(v[0], row))
            if not r.get('Set Name'):
                continue
            s, n = g[r['Set Name']], issue(r.get('Collector #', ''))
            s[n] = s.get(n, False) or own
for m in a.missing:
    name, nums = m.rsplit('=', 1)
    if name not in g:
        sys.exit(f'--missing: no series named {name!r} on the tabs')
    for n in nums.split(','):
        g[name].setdefault(n.strip(), False)
if not g:
    sys.exit('No issues found')

F = '/System/Library/Fonts/Supplemental/'
pdfmetrics.registerFont(TTFont('R', F + 'Arial.ttf'))
pdfmetrics.registerFont(TTFont('B', F + 'Arial Bold.ttf'))
sw = pdfmetrics.stringWidth
key = lambda s: re.sub(r'[^a-z0-9 ]', '', re.sub(r'^the ', '', s.lower()))
num = lambda n: float(n) if re.fullmatch(r'-?\d+(\.\d+)?', n) else 0
series = [(s, sorted(g[s].items(), key=lambda x: (num(x[0]), x[0]))) for s in sorted(g, key=key)]
have = sum(o for _, i in series for _, o in i)
total = sum(len(i) for _, i in series)

W, H = 612, 792
MX, GAP, TOP, BOT = 27, 16, H - 73, 25
CW = (W - 2 * MX - GAP) / 2

def layout(fs):
    box = fs * .88
    ch = 2 * box + fs * .3 + fs * .3 + sw('0000', 'R', fs) + fs * .35
    lh, pad = fs * 1.2, fs * .36
    blocks = []
    for s, iss in series:
        m = re.match(r'(.*) (\(\d{4}\))$', s)
        words = [(w, 'B') for w in (m[1] if m else s).split()] + ([(m[2], 'R')] if m else [])
        lines, x = [[]], 0
        for w, f in words:
            ww = sw(w + ' ', f, fs)
            if x + ww > CW and lines[-1]:
                lines.append([])
                x = 0
            lines[-1].append((x, w, f))
            x += ww
        cw = 2 * box + fs * .95 + max(sw(n, 'R', fs) for n, _ in iss)
        per = int((CW + fs * .35) // cw)
        cw = max(cw, min(ch, (CW + fs * .35) / min(per, len(iss))))
        # issues share the title's last line when they fit
        inline = x + fs * .3 <= CW - len(iss) * ch + fs * .35
        rows = [iss] if inline else [iss[i:i + per] for i in range(0, len(iss), per)]
        height = (len(lines) + (0 if inline else len(rows))) * lh + pad
        blocks.append((lines, rows, ch if inline else cw, inline, height))
    cols, y = [[]], 0
    for b in blocks:
        if y + b[4] > TOP - BOT and cols[-1]:
            cols.append([])
            y = 0
        cols[-1].append(b)
        y += b[4]
    return cols, box, lh, pad

fs = 14
while len(layout(fs)[0]) > 2 * a.pages:
    fs -= .02
    if fs < 6:
        sys.exit('Text would be under 6 pt; pass a larger --pages')
cols, box, lh, pad = layout(fs)
pages = (len(cols) + 1) // 2
today = datetime.date.today()
c = canvas.Canvas(a.out, pagesize=(W, H))
c.setTitle('Comic Checklist')

def check(x, y, b):
    c.setLineWidth(b * .19)
    c.setLineCap(1)
    c.setLineJoin(1)
    p = c.beginPath()
    p.moveTo(x + b * .2, y + b * .5)
    p.lineTo(x + b * .42, y + b * .24)
    p.lineTo(x + b * .82, y + b * .8)
    c.drawPath(p)

for p in range(pages):
    c.setFont('B', 21)
    c.drawString(MX, H - 46, 'Comic Checklist')
    c.setFont('R', 10.5)
    c.drawString(MX, H - 62, f'{have} of {total} issues owned  ·  {today:%B} {today.day}, {today.year}'
                             f'  ·  Page {p + 1} of {pages}')
    x = W - MX - 218
    c.setFont('R', 11.5)
    c.setLineWidth(.9)
    c.rect(x, H - 44, 11, 11)
    check(x, H - 44, 11)
    c.drawString(x + 16, H - 43, '1st box: have it')
    c.setLineWidth(.9)
    c.rect(x + 118, H - 44, 11, 11)
    c.drawString(x + 134, H - 43, '2nd box: read it')
    c.setLineWidth(1.2)
    c.line(MX, H - 69, W - MX, H - 69)
    for k, col in enumerate(cols[p * 2:p * 2 + 2]):
        x0, y = MX + k * (CW + GAP), TOP
        for lines, rows, cw, inline, height in col:
            yy = y - fs
            for line in lines:
                for x, w, f in line:
                    c.setFont(f, fs)
                    c.drawString(x0 + x, yy, w)
                yy -= lh
            if inline:
                yy += lh
            for r in rows:
                off = CW + fs * .35 - len(r) * cw if inline else 0
                for j, (n, owned) in enumerate(r):
                    x, by = x0 + off + j * cw, yy - fs * .08
                    c.setLineWidth(.9)
                    c.rect(x, by, box, box)
                    if owned:
                        check(x, by, box)
                    c.setLineWidth(.9)
                    c.rect(x + box + fs * .3, by, box, box)
                    c.setFont('R', fs)
                    c.drawString(x + 2 * box + fs * .6, yy, {'[nn]': 'no #'}.get(n, n))
                yy -= lh
            y -= height
            c.setLineWidth(.3)
            c.setStrokeGray(.6)
            c.line(x0, y + pad * .45, x0 + CW, y + pad * .45)
            c.setStrokeGray(0)
    c.showPage()
c.save()
print(f'{have} of {total} issues owned, {len(series)} series, {pages} page(s), {fs:.1f} pt')
