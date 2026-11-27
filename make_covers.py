"""Draws the built-in project covers and writes them into covers.css.

Usage: python3 make_covers.py <output css> [<folder for separate svg files and a contact sheet>]

Every cover is a 2400 x 400 panorama made here from shapes, so the package needs no
downloaded pictures. Two crops decide the composition: page banners are very wide and
show only the band between y=100 and y=300, and small thumbnails show only the middle
400 x 400. So the subject sits in that band, and something recognisable sits at x=1200.
"""
import math
import random
import sys
import urllib.parse
from pathlib import Path

W, H = 2400, 400


def grad(name, stops, x2=0, y2=1):
    body = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{name}" x1="0" y1="0" x2="{x2}" y2="{y2}">{body}</linearGradient>'


def wave(y0, amp, freq, phase, fill, opacity=1):
    pts = []
    for x in range(-20, W + 41, 30):
        y = y0 + amp * math.sin(x * freq + phase) + amp * .45 * math.sin(x * freq * 2.3 + phase * 1.7)
        pts.append(f'{x},{y:.1f}')
    extra = f' opacity="{opacity}"' if opacity != 1 else ''
    return f'<path d="M{" L".join(pts)} L{W + 40},{H + 10} L-20,{H + 10}Z" fill="{fill}"{extra}/>'


def ridge(y0, amp, seed, fill, step=60):
    rnd = random.Random(seed)
    pts, x = [], -40
    while x < W + 80:
        pts.append(f'{x},{y0 - rnd.random() * amp:.1f}')
        x += step * (.6 + rnd.random() * .8)
    return f'<path d="M-40,{H + 10} L{" L".join(pts)} L{W + 80},{H + 10}Z" fill="{fill}" stroke-linejoin="round"/>'


def tower(x, base, h, color, sw=2.4):
    w = h * .2
    top = base - h
    out = [f'<g stroke="{color}" stroke-width="{sw}" fill="none" stroke-linecap="round" stroke-linejoin="round">']
    out.append(f'<path d="M{x - w},{base} L{x - w * .22},{top + h * .18} L{x},{top} L{x + w * .22},{top + h * .18} L{x + w},{base}"/>')
    levels = 6
    for i in range(levels):
        a, b = i / levels, (i + 1) / levels
        ya, yb = base - (h * .82) * a, base - (h * .82) * b
        wa, wb = w - (w * .78) * a, w - (w * .78) * b
        out.append(f'<path d="M{x - wa:.1f},{ya:.1f} L{x + wb:.1f},{yb:.1f} M{x + wa:.1f},{ya:.1f} L{x - wb:.1f},{yb:.1f} M{x - wb:.1f},{yb:.1f} L{x + wb:.1f},{yb:.1f}"/>')
    for k, span in ((.2, .62), (.4, .5), (.6, .4)):
        y = top + h * k * .62 + h * .06
        out.append(f'<path d="M{x - h * span * .5:.1f},{y:.1f} L{x + h * span * .5:.1f},{y:.1f} M{x - h * span * .5:.1f},{y:.1f} L{x - w * .2:.1f},{y - h * .06:.1f} M{x + h * span * .5:.1f},{y:.1f} L{x + w * .2:.1f},{y - h * .06:.1f}"/>')
    out.append('</g>')
    return ''.join(out)


def arms(x, base, h):
    top = base - h
    return [(x + side * h * span * .5, top + h * k * .62 + h * .06) for k, span in ((.2, .62), (.4, .5), (.6, .4)) for side in (-1, 1)]


def turbine(x, base, h, rot, color='#FFFFFF', shade='#D5E3F0'):
    hub = base - h
    blade = h * .46
    out = [f'<path d="M{x - h * .022},{base} L{x - h * .009},{hub} L{x + h * .009},{hub} L{x + h * .022},{base}Z" fill="{shade}"/>']
    for k in range(3):
        a = rot + k * 120
        out.append(f'<path transform="rotate({a} {x} {hub})" d="M{x},{hub} C{x + blade * .1},{hub - blade * .25} {x + blade * .07},{hub - blade * .8} {x},{hub - blade} C{x - blade * .035},{hub - blade * .7} {x - blade * .03},{hub - blade * .2} {x},{hub}Z" fill="{color}"/>')
    out.append(f'<circle cx="{x}" cy="{hub}" r="{h * .022}" fill="{color}"/>')
    return ''.join(out)


def cloud(x, y, s, fill='#FFFFFF', opacity=.85):
    return (f'<g fill="{fill}" opacity="{opacity}"><ellipse cx="{x}" cy="{y}" rx="{46 * s}" ry="{13 * s}"/>'
            f'<ellipse cx="{x - 18 * s}" cy="{y - 9 * s}" rx="{20 * s}" ry="{12 * s}"/><ellipse cx="{x + 12 * s}" cy="{y - 13 * s}" rx="{24 * s}" ry="{15 * s}"/></g>')


def solar():
    d = grad('s', [(0, '#1E3A72'), (.42, '#B9577A'), (.62, '#F39A5F'), (.78, '#FFD28C')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           '<circle cx="1200" cy="214" r="54" fill="#FFF0C4"/><circle cx="1200" cy="214" r="84" fill="#FFF0C4" opacity=".22"/>',
           wave(214, 16, .0045, .4, '#6B4370'), wave(236, 11, .007, 2.1, '#3B2F5E')]
    out.append(f'<rect y="252" width="{W}" height="150" fill="#1B2445"/>')
    for row, (y, hh, ww, gap) in enumerate(((258, 15, 70, 14), (282, 21, 100, 20), (314, 30, 144, 28), (356, 40, 200, 38))):
        x = -ww * .5 - row * 30
        while x < W + ww:
            skew = hh * .9
            out.append(f'<path d="M{x + skew:.1f},{y} L{x + ww + skew:.1f},{y} L{x + ww:.1f},{y + hh} L{x:.1f},{y + hh}Z" fill="#274F9C"/>')
            for k in (1, 2, 3):
                xx = x + ww * k / 4
                out.append(f'<path d="M{xx + skew:.1f},{y} L{xx:.1f},{y + hh}" stroke="#7FB2FF" stroke-width="1" opacity=".75"/>')
            out.append(f'<path d="M{x + skew * .5:.1f},{y + hh * .5} L{x + ww + skew * .5:.1f},{y + hh * .5}" stroke="#7FB2FF" stroke-width="1" opacity=".75"/>')
            out.append(f'<path d="M{x + skew:.1f},{y} L{x + ww + skew:.1f},{y}" stroke="#BFD9FF" stroke-width="1.6"/>')
            x += ww + gap
    return ''.join(out)


def storage():
    d = grad('s', [(0, '#A9DDD5'), (.8, '#E6F6F1')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           '<circle cx="1820" cy="132" r="34" fill="#FFFFFF" opacity=".85"/>', cloud(520, 124, 1.2, opacity=.8), cloud(1420, 110, .9, opacity=.7), cloud(2150, 150, 1.0, opacity=.7),
           wave(196, 20, .004, 1.2, '#86CABF'), wave(228, 13, .0065, .2, '#55AC9F'),
           f'<rect y="290" width="{W}" height="112" fill="#1C655D"/>']
    cw, ch, gap = 214, 98, 34
    n = 9
    x0 = (W - (n * cw + (n - 1) * gap)) / 2
    for i in range(n):
        x, y = x0 + i * (cw + gap), 290 - ch
        out.append(f'<rect x="{x + 8}" y="{y + ch - 2}" width="{cw}" height="12" fill="#154F49"/>')
        out.append(f'<rect x="{x}" y="{y}" width="{cw}" height="{ch}" rx="6" fill="#FDFEFE"/>')
        out.append(f'<rect x="{x}" y="{y}" width="{cw}" height="14" rx="6" fill="#CFE6E1"/>')
        for k in range(1, 4):
            out.append(f'<path d="M{x + cw * k / 4},{y + 14} V{y + ch}" stroke="#BFD9D4" stroke-width="2"/>')
        for k in range(4):
            cx = x + cw * k / 4 + cw / 8
            for r in range(3):
                out.append(f'<rect x="{cx - 15}" y="{y + 28 + r * 8}" width="30" height="3.4" rx="1.7" fill="#AFCFC9"/>')
            out.append(f'<circle cx="{cx}" cy="{y + 70}" r="3.6" fill="#1FB58F"/>')
        out.append(f'<rect x="{x + 10}" y="{y + ch - 14}" width="30" height="7" rx="2" fill="#1868DB"/>')
    return ''.join(out)


def substation():
    d = grad('s', [(0, '#262A5C'), (.5, '#A04E7E'), (.82, '#F5A46B')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           '<circle cx="880" cy="232" r="42" fill="#FFE1B0" opacity=".9"/>',
           wave(276, 14, .0045, .9, '#3A2B5C'), wave(300, 9, .008, 2.6, '#22193F')]
    spec = [(150, 316, 150), (520, 312, 178), (860, 318, 160), (1200, 314, 196), (1560, 318, 168), (1900, 312, 184), (2260, 316, 152)]
    ink = '#150F2C'
    for (xa, ba, ha), (xb, bb, hb) in zip(spec, spec[1:]):
        for (ax, ay), (bx, by) in zip(arms(xa, ba, ha)[1::2], arms(xb, bb, hb)[0::2]):
            mid = (ax + bx) / 2
            out.append(f'<path d="M{ax:.1f},{ay:.1f} Q{mid:.1f},{max(ay, by) + 30:.1f} {bx:.1f},{by:.1f}" stroke="{ink}" stroke-width="1.3" fill="none" opacity=".85"/>')
    for end, (x, b, h) in ((-1, spec[0]), (1, spec[-1])):
        for ax, ay in arms(x, b, h)[(0 if end < 0 else 1)::2]:
            out.append(f'<path d="M{ax:.1f},{ay:.1f} Q{ax + end * 90:.1f},{ay + 36:.1f} {ax + end * 240:.1f},{ay + 22:.1f}" stroke="{ink}" stroke-width="1.3" fill="none" opacity=".85"/>')
    for x, b, h in spec:
        out.append(tower(x, b, h, ink, 2.6))
    out.append(f'<rect y="314" width="{W}" height="90" fill="{ink}"/>')
    return ''.join(out)


def wind():
    d = grad('s', [(0, '#9CCBF2'), (.8, '#E6F3FD')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           cloud(300, 128, 1.3), cloud(1010, 118, .9, opacity=.7), cloud(1640, 134, 1.2), cloud(2180, 120, .8, opacity=.7),
           wave(250, 18, .0035, .3, '#9AD0A6'),
           turbine(240, 266, 120, 12), turbine(760, 262, 108, 48), turbine(1480, 262, 112, 30), turbine(2090, 266, 118, 66),
           wave(278, 16, .0048, 2.2, '#5FA878'),
           turbine(500, 300, 150, 62), turbine(1200, 304, 178, 28), turbine(1790, 300, 156, 84), turbine(2330, 302, 140, 40), turbine(960, 300, 136, 100),
           wave(318, 12, .0065, 4.0, '#2F7A55')]
    return ''.join(out)


def desert():
    d = grad('s', [(0, '#F6B877'), (.7, '#FDE6BC')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           '<circle cx="1200" cy="150" r="46" fill="#FFF6DD"/>',
           wave(196, 26, .0032, 1.4, '#EDAA66'), wave(232, 30, .004, 3.3, '#DD8A47'),
           wave(272, 26, .0036, .2, '#C76A30'), wave(318, 22, .0048, 2.2, '#A24E22')]
    return ''.join(out)


def coast():
    d = grad('s', [(0, '#A9D8F2'), (.7, '#EAF6FC')])
    sea = grad('m', [(0, '#2D78A8'), (1, '#184E7A')])
    out = [f'<defs>{d}{sea}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           cloud(420, 122, 1.2), cloud(1500, 112, 1.0, opacity=.75), cloud(2140, 132, .9, opacity=.7),
           ridge(238, 110, 3, '#9DBFDB', 120), ridge(246, 84, 8, '#6C9BC2', 90), ridge(252, 52, 21, '#3F739F', 66),
           f'<rect y="250" width="{W}" height="152" fill="url(#m)"/>']
    rnd = random.Random(5)
    for _ in range(54):
        x, y, w = rnd.random() * W, 262 + rnd.random() * 128, 30 + rnd.random() * 100
        out.append(f'<rect x="{x:.0f}" y="{y:.0f}" width="{w:.0f}" height="2" rx="1" fill="#CFEBFA" opacity="{.25 + rnd.random() * .4:.2f}"/>')
    return ''.join(out)


def city():
    d = grad('s', [(0, '#111838'), (.8, '#33468F')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           '<circle cx="1760" cy="140" r="26" fill="#F4E9C4"/><circle cx="1771" cy="133" r="23" fill="#1B2552"/>']
    rnd = random.Random(11)
    for _ in range(80):
        out.append(f'<circle cx="{rnd.random() * W:.0f}" cy="{rnd.random() * 200:.0f}" r="{.6 + rnd.random():.1f}" fill="#FFFFFF" opacity="{.3 + rnd.random() * .5:.2f}"/>')
    base = 330
    for layer, (fill, hmin, hmax, lit) in enumerate((('#232F66', 90, 200, .12), ('#0C1230', 50, 170, .3))):
        x = -10
        while x < W:
            w = 50 + rnd.random() * 80
            h = hmin + rnd.random() * (hmax - hmin)
            out.append(f'<rect x="{x:.0f}" y="{base - h:.0f}" width="{w:.0f}" height="{h + 80:.0f}" fill="{fill}"/>')
            cols, rows = int((w - 14) // 14), int((h - 14) // 16)
            for c in range(cols):
                for r in range(rows):
                    if rnd.random() < lit:
                        out.append(f'<rect x="{x + 9 + c * 14:.0f}" y="{base - h + 10 + r * 16:.0f}" width="7" height="8" fill="{"#FFD777" if rnd.random() < .8 else "#9FD0FF"}" opacity="{.6 + rnd.random() * .4:.2f}"/>')
            x += w + (4 if layer else 12)
    out.append(f'<rect y="{base}" width="{W}" height="80" fill="#080D24"/>')
    return ''.join(out)


def factory():
    d = grad('s', [(0, '#B9CADB'), (.75, '#E7EEF5')])
    ink, mid = '#2B4159', '#48627D'

    def shed(x, bays=4, tone=ink, glass='#8FB8E0'):
        roof = ''.join(f' L{x + i * 84},224 L{x + 84 + i * 84},188 V224' for i in range(bays))
        part = [f'<path d="M{x},300 V224{roof} V300Z" fill="{tone}"/>']
        for i in range(bays):
            part.append(f'<path d="M{x + 16 + i * 84},219 L{x + 77 + i * 84},193 V219Z" fill="{glass}"/>')
        for i in range(bays * 2 - 1):
            part.append(f'<rect x="{x + 18 + i * 42}" y="244" width="24" height="18" fill="#6E8DAB"/>')
        part.append(f'<rect x="{x + bays * 42 - 24}" y="262" width="48" height="38" fill="{glass}"/>')
        return ''.join(part)

    def gantry(x):
        return (f'<g stroke="{ink}" stroke-width="7" fill="none" stroke-linecap="square"><path d="M{x},300 V176 M{x + 220},300 V176 M{x - 20},176 H{x + 258}"/></g>'
                f'<g stroke="{ink}" stroke-width="3" fill="none"><path d="M{x},206 L{x + 28},176 M{x + 220},206 L{x + 192},176 M{x + 124},182 V240"/></g>'
                f'<rect x="{x + 106}" y="168" width="36" height="16" fill="{ink}"/><rect x="{x + 98}" y="240" width="52" height="32" rx="2" fill="#E08A3C"/>')

    def tanks(x):
        return ''.join(f'<rect x="{x + i * 62}" y="{214 + (i % 2) * 14}" width="50" height="{86 - (i % 2) * 14}" rx="8" fill="{mid}"/><rect x="{x + i * 62}" y="{238 + (i % 2) * 14}" width="50" height="4" fill="#7E97B0"/>' for i in range(3))

    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           cloud(330, 126, 1.2, opacity=.9), cloud(1290, 116, .9, opacity=.8), cloud(2060, 130, 1.1, opacity=.85), wave(262, 9, .005, 1.1, '#9FB4C8'),
           f'<path d="M70,300 V232 L140,204 V232 L210,204 V232 L280,204 V300Z" fill="{mid}"/><rect x="296" y="160" width="20" height="140" fill="{mid}"/><rect x="330" y="188" width="16" height="112" fill="{mid}"/>',
           cloud(326, 138, .6, opacity=.75), gantry(470), tanks(790), shed(1032, 4), gantry(1470), shed(1800, 3, mid, '#A9C8E6'),
           f'<rect x="2100" y="150" width="20" height="150" fill="{ink}"/>', cloud(2132, 128, .6, opacity=.75), tanks(2170),
           f'<rect y="298" width="{W}" height="110" fill="#22364B"/>']
    return ''.join(out)


def mountains():
    d = grad('s', [(0, '#E7C6DF'), (.7, '#F8E9F1')])
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>',
           '<circle cx="1030" cy="138" r="38" fill="#FFFFFF" opacity=".85"/>',
           ridge(232, 120, 2, '#C8A1D6', 130), ridge(262, 104, 7, '#9C70BE', 104), ridge(296, 90, 13, '#6C489F', 82), ridge(338, 66, 29, '#42287A', 62)]
    return ''.join(out)


def blueprint():
    d = grad('s', [(0, '#1558BC'), (1, '#1B6FE8')], 1, 1)
    grid = ('<pattern id="g" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M0,0 H100 M0,0 V100" stroke="#FFFFFF" stroke-width="1" opacity=".22"/>'
            '<path d="M20,0 V100 M40,0 V100 M60,0 V100 M80,0 V100 M0,20 H100 M0,40 H100 M0,60 H100 M0,80 H100" stroke="#FFFFFF" stroke-width="1" opacity=".08"/></pattern>')
    out = [f'<defs>{d}{grid}</defs><rect width="{W}" height="{H}" fill="url(#s)"/><rect width="{W}" height="{H}" fill="url(#g)"/>']
    ln = 'stroke="#FFFFFF" fill="none" stroke-linejoin="round" stroke-linecap="round"'

    def plan(x, strong=True):
        op = (.95, .9, .8) if strong else (.6, .55, .5)
        return (f'<g transform="translate({x} 0)"><g {ln} stroke-width="2.6" opacity="{op[0]}"><rect x="0" y="120" width="520" height="170"/><path d="M180,120 V226 M180,262 V290 M360,120 V174 M360,210 V290"/></g>'
                f'<g {ln} stroke-width="1.6" opacity="{op[1]}"><path d="M180,226 A36,36 0 0 1 216,262 M360,174 A36,36 0 0 0 324,210"/>'
                '<rect x="24" y="142" width="56" height="86"/><rect x="90" y="142" width="56" height="86"/><path d="M24,142 L80,228 M90,142 L146,228"/>'
                '<circle cx="270" cy="180" r="32"/><circle cx="270" cy="180" r="13"/><path d="M238,180 H302 M270,148 V212"/>'
                '<rect x="390" y="140" width="104" height="38"/><rect x="390" y="232" width="104" height="38"/><path d="M416,140 V178 M442,140 V178 M468,140 V178 M416,232 V270 M442,232 V270 M468,232 V270"/></g>'
                f'<g {ln} stroke-width="1.2" opacity="{op[2]}"><path d="M0,98 H520 M0,90 V106 M520,90 V106 M180,90 V106 M360,90 V106 M-36,120 V290 M-44,120 H-28 M-44,290 H-28"/>'
                '<path d="M-6,104 L6,92 M514,104 L526,92 M174,104 L186,92 M354,104 L366,92 M-42,126 L-30,114 M-42,296 L-30,284"/></g></g>')

    def elevation(x):
        return (f'<g transform="translate({x} 0)" {ln} stroke-width="1.4" opacity=".6"><path d="M0,290 H420 M20,290 V150 H400 V290 M20,170 H400 M60,290 V200 H130 V290 M95,200 V290"/>'
                '<rect x="170" y="196" width="60" height="44"/><rect x="250" y="196" width="60" height="44"/><path d="M170,218 H230 M250,218 H310 M200,196 V240 M280,196 V240"/>'
                '<circle cx="356" cy="218" r="22"/><path d="M340,202 L372,234 M372,202 L340,234 M0,120 H420 M0,112 V128 M420,112 V128"/></g>')

    def detail(x):
        return (f'<g transform="translate({x} 0)" {ln} stroke-width="1.3" opacity=".55"><circle cx="100" cy="204" r="78"/><circle cx="100" cy="204" r="48"/><circle cx="100" cy="204" r="14"/>'
                '<path d="M8,204 H192 M100,112 V296 M45,149 L155,259 M155,149 L45,259"/></g>')

    out += [detail(60), elevation(330), plan(940), detail(1560), elevation(1820), f'<g {ln} stroke-width="1.2" opacity=".5"><path d="M2290,130 H2400 M2290,130 V290 H2400 M2290,190 H2400 M2290,240 H2400 M2345,130 V290"/></g>']
    return ''.join(out)


def contour():
    out = [f'<rect width="{W}" height="{H}" fill="#2B6652"/>']
    rnd = random.Random(4)
    for cx, cy, n, base in ((300, 230, 9, 28), (860, 150, 8, 26), (1200, 300, 7, 24), (1560, 110, 8, 26), (2050, 250, 9, 28), (2380, 60, 5, 30), (60, 20, 5, 30)):
        phase = [rnd.random() * 6.28 for _ in range(3)]
        for ring in range(1, n + 1):
            r = base * ring
            pts = []
            for k in range(49):
                a = k / 48 * 6.283
                rr = r * (1 + .16 * math.sin(a * 2 + phase[0]) + .09 * math.sin(a * 3 + phase[1]) + .05 * math.sin(a * 5 + phase[2]))
                pts.append(f'{cx + rr * 1.5 * math.cos(a):.0f},{cy + rr * math.sin(a):.0f}')
            out.append(f'<path d="M{" L".join(pts)}Z" fill="none" stroke="#A6DDC2" stroke-width="{2 if ring % 4 == 0 else 1.1}" opacity="{.75 if ring % 4 == 0 else .45}"/>')
    return ''.join(out)


def circuit():
    d = grad('s', [(0, '#0B3A44'), (1, '#0F5560')], 1, 1)
    out = [f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>']
    rnd = random.Random(9)
    tone = '#49DCC6'
    for cx0, size in ((1200, 120), (430, 84), (1970, 84)):
        x0, y0 = cx0 - size / 2, 200 - size / 2
        pins = 6 if size > 100 else 4
        for side in range(4):
            for k in range(pins):
                off = 12 + k * (size - 24) / (pins - 1)
                if side == 0: x, y, dx, dy = x0, y0 + off, -1, 0
                elif side == 1: x, y, dx, dy = x0 + size, y0 + off, 1, 0
                elif side == 2: x, y, dx, dy = x0 + off, y0, 0, -1
                else: x, y, dx, dy = x0 + off, y0 + size, 0, 1
                path, cx, cy = [f'M{x:.0f},{y:.0f}'], x, y
                run = 30 + rnd.random() * 90
                cx, cy = cx + dx * run, cy + dy * run
                path.append(f'L{cx:.0f},{cy:.0f}')
                for _ in range(2 + int(rnd.random() * 2)):
                    diag = 14 + rnd.random() * 40
                    turn = rnd.choice((-1, 1))
                    if dx: cx, cy = cx + dx * diag, cy + turn * diag
                    else: cx, cy = cx + turn * diag, cy + dy * diag
                    path.append(f'L{cx:.0f},{cy:.0f}')
                    run = (40 + rnd.random() * 200) if dx else (20 + rnd.random() * 60)
                    cx, cy = cx + dx * run, cy + dy * run
                    path.append(f'L{cx:.0f},{cy:.0f}')
                op = .45 + rnd.random() * .45
                out.append(f'<path d="{" ".join(path)}" fill="none" stroke="{tone}" stroke-width="1.8" stroke-linejoin="round" opacity="{op:.2f}"/><circle cx="{cx:.0f}" cy="{cy:.0f}" r="4" fill="#0B3A44" stroke="{tone}" stroke-width="1.8" opacity="{op:.2f}"/>')
        out.append(f'<rect x="{x0}" y="{y0}" width="{size}" height="{size}" rx="8" fill="#0A2E36" stroke="{tone}" stroke-width="2"/><rect x="{x0 + size * .22:.0f}" y="{y0 + size * .22:.0f}" width="{size * .56:.0f}" height="{size * .56:.0f}" rx="4" fill="none" stroke="{tone}" stroke-width="1.4" opacity=".7"/>')
    return ''.join(out)


def iso():
    s = 44
    hgt = s * math.sqrt(3) / 2
    tile = (f'<pattern id="c" width="{2 * hgt:.3f}" height="{3 * s}" patternUnits="userSpaceOnUse">'
            + ''.join(f'<g transform="translate({ox:.3f} {oy})"><path d="M0,0 l{hgt:.3f},{-s / 2} l{hgt:.3f},{s / 2} l{-hgt:.3f},{s / 2}Z" fill="#8089FA"/>'
                      f'<path d="M0,0 l{hgt:.3f},{s / 2} v{s} l{-hgt:.3f},{-s / 2}Z" fill="#4D58E6"/><path d="M{2 * hgt:.3f},0 l{-hgt:.3f},{s / 2} v{s} l{hgt:.3f},{-s / 2}Z" fill="#323DBC"/></g>'
                      for ox, oy in ((0, s / 2), (-hgt, 2 * s), (hgt, 2 * s), (0, 3.5 * s), (0, -2.5 * s)))
            + '</pattern>')
    return f'<defs>{tile}</defs><rect width="{W}" height="{H}" fill="#3F4BD8"/><rect width="{W}" height="{H}" fill="url(#c)"/>'


def mesh():
    out = ['<defs><filter id="b" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="80"/></filter></defs>',
           f'<rect width="{W}" height="{H}" fill="#1868DB"/><g filter="url(#b)">',
           '<circle cx="260" cy="90" r="220" fill="#04B49C"/><circle cx="820" cy="380" r="240" fill="#7F3BF5"/>',
           '<circle cx="1320" cy="60" r="230" fill="#0FA5E0"/><circle cx="1500" cy="400" r="150" fill="#D136D1" opacity=".7"/>',
           '<circle cx="2000" cy="120" r="230" fill="#04B49C" opacity=".85"/><circle cx="2300" cy="380" r="200" fill="#7F3BF5" opacity=".8"/>',
           '<circle cx="560" cy="330" r="130" fill="#1868DB"/></g>']
    return ''.join(out)


def plain(a, b):
    def make():
        d = grad('s', [(0, a), (1, b)], 1, 1)
        return (f'<defs>{d}</defs><rect width="{W}" height="{H}" fill="url(#s)"/>'
                f'<circle cx="1420" cy="40" r="260" fill="#FFFFFF" opacity=".09"/><circle cx="1560" cy="340" r="180" fill="#FFFFFF" opacity=".08"/>'
                f'<circle cx="2200" cy="120" r="240" fill="#FFFFFF" opacity=".06"/><circle cx="330" cy="430" r="250" fill="#000000" opacity=".06"/><circle cx="900" cy="-40" r="170" fill="#000000" opacity=".04"/>')
    return make


# 键名会写进数据库（g:<键名>），改名等于换掉别人选过的封面，所以只加不改。
COVERS = [
    ('solar', '场景', '光伏电站', solar), ('storage', '场景', '储能舱', storage), ('substation', '场景', '输电线路', substation),
    ('wind', '场景', '风电场', wind), ('factory', '场景', '厂区', factory), ('city', '场景', '城市夜景', city),
    ('desert', '场景', '沙丘', desert), ('coast', '场景', '海岸', coast), ('mountains', '场景', '群山', mountains),
    ('blueprint', '图样', '平面图', blueprint), ('contour', '图样', '等高线', contour), ('circuit', '图样', '线路板', circuit),
    ('iso', '图样', '方块', iso), ('mesh', '图样', '渐变', mesh),
    ('blue', '纯色', '蓝', plain('#1558BC', '#3D8BF2')), ('teal', '纯色', '青', plain('#0B7F8C', '#22B8B0')),
    ('green', '纯色', '绿', plain('#1F7A4D', '#4CB37A')), ('violet', '纯色', '紫', plain('#5B3DC4', '#9A6BF0')),
    ('rose', '纯色', '玫红', plain('#A93A86', '#E06BB5')), ('amber', '纯色', '橙', plain('#B8590A', '#F09A3C')),
    ('slate', '纯色', '灰蓝', plain('#3A4A60', '#7088A6')),
]


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid slice">{body}</svg>'


def main():
    target = Path(sys.argv[1])
    folder = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    lines = ['/* 项目封面图库：由 make_covers.py 画出来的图，写成 data: 地址，不依赖任何下载的图片。键名和 cover.js 里的 COVER_GALLERY 一一对应。 */']
    for key, _group, _label, draw in COVERS:
        text = svg(draw())
        uri = 'data:image/svg+xml,' + urllib.parse.quote(text, safe="/:=;,'()\" ").replace('"', "'")
        lines.append(f'.cv-{key}{{background-image:url("{uri}")}}')
        if folder:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f'{key}.svg').write_text(text, encoding='utf-8')
    target.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    if folder:
        cells = ''.join(f'<figure><div class="cv cv-{key}" style="height:58px"></div><div class="row"><div class="cv cv-{key}" style="width:367px;height:60px"></div><div class="cv cv-{key}" style="width:160px;height:60px"></div><div class="cv sq cv-{key}"></div><div class="cv sm cv-{key}"></div><figcaption>{key}</figcaption></div></figure>' for key, *_ in COVERS)
        (folder / 'sheet.html').write_text(f'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="covers.css"><style>body{{margin:16px;font:13px system-ui;display:grid;grid-template-columns:repeat(2,1fr);gap:10px 14px}}figure{{margin:0}}.cv{{height:60px;border-radius:6px;background-size:cover;background-position:center}}.row{{display:flex;gap:8px;align-items:center;margin-top:6px}}.cv.sq{{width:40px;height:40px}}.cv.sm{{width:20px;height:20px;border-radius:4px}}</style>{cells}', encoding='utf-8')
        (folder / 'covers.css').write_text(target.read_text(encoding='utf-8'), encoding='utf-8')
    print(len(COVERS), 'covers,', target.stat().st_size, 'bytes')


main()
