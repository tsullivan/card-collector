#!/usr/bin/env python3
"""Make the comic tag cloud PDF: writers, artists, cover artists. See SKILL.md. Needs reportlab."""
import argparse, collections, glob, json, math, os, random, re, sqlite3, sys
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# variants that share the regular edition's cover art
SAME_ART = ('Newsstand', 'Direct', 'Second Printing')

ap = argparse.ArgumentParser()
ap.add_argument('out')
ap.add_argument('--tabs', nargs='+', required=True, help='get_values results, one per tab')
ap.add_argument('--variant-artist', action='append', default=[], metavar='"DETAILS=Name"',
                help='cover artist of the variant whose Details cell is DETAILS; separate two names with ;')
ap.add_argument('--alias', action='append', default=[], metavar='"Name=Shown as"')
a = ap.parse_args()

def pairs(items):
    return dict(x.rsplit('=', 1) for x in items)

named, alias = pairs(a.variant_artist), pairs(a.alias)

def read(path):
    text = open(path).read()  # a saved tool result can have a line before the JSON
    values = json.JSONDecoder().raw_decode(text[text.index('{'):])[0]['values']
    return [dict(zip(values[0], row + [''] * len(values[0]))) for row in values[1:]]

db = None
def regular_cover(issue_id):
    """The cover artists of the issue this one is a variant of, from the GCD file."""
    global db
    if db is None:
        files = sorted(glob.glob(os.path.expanduser('~/comics-data/gcd/*.db')))
        path = os.environ.get('GCD_DATABASE') or (files[-1] if files else None)
        if not path:
            return set()
        db = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
    return {name for (name,) in db.execute(
        """select coalesce(nullif(gc.gcd_official_name, ''), c.credit_name)
             from gcd_issue i
             join gcd_story s on s.issue_id = i.variant_of_id and s.deleted = 0
             join gcd_story_type t on t.id = s.type_id and t.name = 'cover'
             join gcd_story_credit c on c.story_id = s.id and c.deleted = 0
             join gcd_credit_type ct on ct.id = c.credit_type_id
             left join gcd_creator_name_detail nd on nd.id = c.creator_id
             left join gcd_creator gc on gc.id = nd.creator_id
            where i.id = ? and (ct.name like '%pencil%' or ct.name like '%ink%'
                                or ct.name like '%paint%')""", (issue_id,))}

ROLES = ('Writers', 'Pencillers', 'Inkers', 'Cover artists')
issues = collections.defaultdict(lambda: collections.defaultdict(set))
unresolved = []
for path in a.tabs:
    for r in read(path):
        if not r.get('Set Name'):
            continue
        number = re.sub(r'\s*\(\d+\)$', '', r['Collector #'])  # "4 (730)" -> "4"
        issue = issues[r['Set Name'], number]
        row = {role: {x.strip() for x in r[role].split(';') if x.strip()} for role in ROLES}
        details = r['Details']
        if not row['Cover artists'] and details:
            if details in named:
                row['Cover artists'] = {x.strip() for x in named[details].split(';')}
            elif details in SAME_ART and r['Grand Comics Database ID']:
                row['Cover artists'] = regular_cover(int(r['Grand Comics Database ID']))
            if not row['Cover artists']:
                unresolved.append(f"{r['Set Name']} #{r['Collector #']}: {details}")
        for role in ROLES:
            issue[role] |= {alias.get(x, x) for x in row[role]}
if not issues:
    sys.exit('No issues found')

F = '/System/Library/Fonts/Supplemental/'
pdfmetrics.registerFont(TTFont('R', F + 'Arial.ttf'))
pdfmetrics.registerFont(TTFont('B', F + 'Arial Bold.ttf'))
sw = pdfmetrics.stringWidth
W, H = 792, 612
X0, X1, Y0, Y1 = 32, W - 32, 30, H - 88
COLORS = ['#0B3C8C', '#A3195B', '#0A5F55', '#8A3A00', '#4B2A91', '#222222']

def pack(tags, scale, seed):
    """Place each name on a spiral from the middle; None if one doesn't fit."""
    rnd = random.Random(seed)
    most, least = tags[0][1], tags[-1][1]
    cx, cy = (X0 + X1) / 2, (Y0 + Y1) / 2
    out = []
    for name, n in tags:
        fs = max(13, scale * (.30 + .70 * (n - least) / max(1, most - least)))
        ns = max(9.5, fs * .45)
        w, h = sw(name, 'B', fs) + fs * .14 + sw(str(n), 'R', ns), fs * .95
        t, r, d = rnd.random() * 6.28, 0, rnd.choice((1, -1))
        while True:
            x, y = cx + r * 1.35 * math.cos(t) - w / 2, cy + r * math.sin(t) - h / 2
            if x >= X0 and x + w <= X1 and y >= Y0 and y + h <= Y1 and all(
                    x + w + 5 < p or p + q + 5 < x or y + h + 2.5 < u or u + v + 2.5 < y
                    for p, u, q, v, *_ in out):
                break
            t += d * min(.3, 5 / (r + 1))
            r += .12
            if r > 460:
                return None
        out.append((x, y, w, h, name, n, fs, ns))
    return out

def best(tags):
    for scale in range(100, 20, -1):
        for seed in range(12):
            placed = pack(tags, scale, seed)
            if placed:
                return placed

PAGES = (
    ('Top Writers', ('Writers',), 3, 'writing', 'story', ('Writers', 'Pencillers', 'Inkers')),
    ('Top Artists', ('Pencillers', 'Inkers'), 4, 'pencils or inks', 'story',
     ('Writers', 'Pencillers', 'Inkers')),
    ('Top Cover Artists', ('Cover artists',), 3, 'cover art', 'cover', ('Cover artists',)),
)
c = canvas.Canvas(a.out, pagesize=(W, H))
c.setTitle('Comic Writers and Artists')
for title, roles, fewest, what, kind, credited in PAGES:
    counts = collections.Counter(
        x for issue in issues.values() for x in set().union(*(issue[r] for r in roles)))
    covered = sum(any(issue[r] for r in credited) for issue in issues.values())
    while True:
        tags = sorted(((x, n) for x, n in counts.items() if n >= fewest), key=lambda x: (-x[1], x[0]))
        if not tags:
            sys.exit(f'{title}: nobody has {fewest} or more issues')
        placed = best(tags)
        if placed:
            break
        fewest += 1  # too many names to fit on the page
    c.setFillColor('#000000')
    c.setFont('B', 26)
    c.drawString(32, H - 48, title)
    c.setFont('R', 12)
    c.drawString(32, H - 67, f'Number = issues credited for {what}. Shows everyone with {fewest} or more. '
                             f'Based on {covered} of {len(issues)} issues that list {kind} credits.')
    c.setLineWidth(1.2)
    c.line(32, H - 76, W - 32, H - 76)
    for i, (x, y, w, h, name, n, fs, ns) in enumerate(placed):
        c.setFillColor(COLORS[i % len(COLORS)])
        c.setFont('B', fs)
        c.drawString(x, y + h * .24, name)
        c.setFont('R', ns)
        c.drawRightString(x + w, y + h * .24, str(n))
    c.showPage()
    print(f'{title}: {len(tags)} names with {fewest}+, {covered} of {len(issues)} issues; top {tags[:7]}')
    odd = [x for x, _ in tags if any(ord(ch) > 0x24F for ch in x)]
    if odd:
        print(f'  Arial may not show these, pass --alias: {", ".join(odd)}')
c.save()
for line in unresolved:
    print('NO COVER ARTIST for variant', line)
