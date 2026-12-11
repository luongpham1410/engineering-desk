#!/usr/bin/env python3
"""Sample data for the V2 build of Engineering Desk.

Rebuilds the version 59 playground scenario in the V2 schema: the same 28 people, the same 17
projects and three more, their tasks, cross-team requests and personal tasks, plus what V2
adds: WBS items with mechanical and electrical work rows, phase dates, the nine design steps
with file cards in every review stage, sign-off records and signatures. Every name, project
and file is invented sample data.

    DESK_DATA=<dir>/data python3 -B playground.py <path/to/play.sqlite3>
    DESK_DATA=<dir>/data python3 -B server.py --demo --port PORT --db <path/to/play.sqlite3>

The target database is replaced on every run. The result depends only on the day of the run,
because every date is stored relative to today.

How it stays out of the server's way:
- The demo start of server.py seeds 10 people and 4 projects only into an empty database
  whose seed marker is missing. This script creates the database in demo mode with the seed
  switched off, so the marker is written and the people below are already there; a later
  `server.py --demo` start adds nothing.
- Records are created through the build's own functions (workflow.py, wbs.py,
  project_files.py). A simulated clock replaces workflow.now() while the script runs, so the
  records carry believable past dates without any timestamp being rewritten afterwards.
- Direct SQL is used only where the build has no function: the receipt list of a folder
  upload (server.py writes it inline), a savepoint around a team lead's WBS assignment, and
  read-only lookups.
- If the build refuses a team lead's WBS assignment, the owner assigns those rows instead
  and the script prints a note at the end.
"""
import csv
import hashlib
import io
import itertools
import json
import math
import random
import shutil
import sqlite3
import struct
import sys
import tempfile
import zlib
from contextlib import closing
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import workflow as wf          # noqa: E402
import project_files as pf     # noqa: E402
import wbs                     # noqa: E402

RNG = random.Random(60)
MECH, ELEC = wbs.TRADES
TRADE = {'M': MECH, 'E': ELEC}
LETTER = {'M': 'S', 'E': 'E', 'H': 'H'}
OWNER, ADMIN = 1, 11


# ---------------------------------------------------------------- small files, written by hand

def sheet_pdf(code, title, project=''):
    """One A3 landscape page with a frame, a title block and the sheet number. Standard font only."""
    text = lambda s: s.encode('ascii', 'replace').decode().replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
    stream = (
        '0.8 w 20 20 1150.5 801.5 re S 0.4 w 30 30 1130.5 781.5 re S\n'
        '830 30 330.5 120 re S 830 90 m 1160.5 90 l S 830 60 m 1160.5 60 l S 990 30 m 990 90 l S\n'
        '120 220 520 360 re S 160 260 180 120 re S 380 260 220 120 re S 160 420 440 120 re S\n'
        '720 240 m 720 560 l S 720 400 m 800 400 l S 800 330 90 140 re S\n'
        f'BT /F1 16 Tf 842 118 Td ({text(code)}) Tj ET\n'
        f'BT /F1 10 Tf 842 98 Td ({text(title)}) Tj ET\n'
        'BT /F1 8 Tf 842 72 Td (DESIGN) Tj 160 0 Td (CHECK) Tj ET\n'
        'BT /F1 8 Tf 842 42 Td (REVIEW) Tj 160 0 Td (APPROVE) Tj ET\n'
        f'BT /F1 9 Tf 40 40 Td (Engineering Desk sample sheet {text(project)} - not a production drawing) Tj ET\n'
    ).encode()
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.5 841.5] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'endstream',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]
    out, offsets = b'%PDF-1.4\n', []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += str(number).encode() + b' 0 obj\n' + body + b'\nendobj\n'
    xref = len(out)
    out += b'xref\n0 ' + str(len(objects) + 1).encode() + b'\n0000000000 65535 f \n'
    out += b''.join(f'{offset:010d} 00000 n \n'.encode() for offset in offsets)
    out += b'trailer\n<< /Size ' + str(len(objects) + 1).encode() + b' /Root 1 0 R >>\nstartxref\n' + str(xref).encode() + b'\n%%EOF\n'
    return out


def signature_png(seed):
    """A small transparent PNG with one dark pen stroke, different for every person."""
    rng = random.Random(1000 + seed)
    width, height = 220, 72
    pixels = bytearray(width * height * 4)
    waves = [(rng.uniform(8, 15), rng.uniform(.05, .11), rng.uniform(0, 6.3)),
             (rng.uniform(3, 8), rng.uniform(.16, .30), rng.uniform(0, 6.3))]
    slope = rng.uniform(-.08, .08)
    for step in range(48, (width - 12) * 4):
        x = step / 4
        y = height / 2 + sum(a * math.sin(f * x + p) for a, f, p in waves) + (x - width / 2) * slope
        for dx in (0, 1):
            for dy in (0, 1):
                col, row = int(x) + dx, int(y) + dy
                if 0 <= col < width and 0 <= row < height:
                    pixels[(row * width + col) * 4:(row * width + col) * 4 + 4] = bytes((26, 31, 38, 255))
    raw = b''.join(b'\x00' + bytes(pixels[row * width * 4:(row + 1) * width * 4]) for row in range(height))
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def table(title, header, rows):
    out = io.StringIO()
    writer = csv.writer(out, lineterminator='\n')
    writer.writerow([title])
    writer.writerow(header)
    writer.writerows(rows)
    return out.getvalue().encode('utf-8')


SHEETS_BY_STEP = {
    'dfmea': ('DFMEA worksheet', ['WBS', 'Item', 'Failure mode', 'Effect', 'Severity', 'Occurrence', 'Detection', 'Action'],
              lambda: ['Loose connection or fastener', 'Local overheating', RNG.randint(4, 8), RNG.randint(2, 5), RNG.randint(2, 6), 'Torque check at assembly']),
    'cost': ('Cost analysis', ['WBS', 'Item', 'Material cost (USD)', 'Design hours', 'Remarks'],
             lambda: [RNG.randrange(4000, 90000, 500), RNG.randrange(16, 160, 8), 'Budget estimate']),
    'longlead': ('Long-lead requisition', ['WBS', 'Item', 'Long-lead material', 'Quantity', 'Lead time (weeks)'],
                 lambda: ['Main components and special steel', RNG.randint(1, 6), RNG.randint(8, 20)]),
    'purchase': ('Pre-purchase list', ['WBS', 'Item', 'Material', 'Quantity', 'Unit'],
                 lambda: ['Standard parts and consumables', RNG.randint(4, 80), 'pcs']),
    'bom': ('Project BOM', ['WBS', 'Item', 'Part number', 'Quantity', 'Revision'],
            lambda: [f'P-{RNG.randrange(10000, 99999)}', RNG.randint(1, 24), 'A']),
}


# ---------------------------------------------------------------- simulated clock

class Clock:
    """Stands in for workflow.now() during the build. Times are day offsets from today (negative is the past)."""

    def __init__(self):
        self.real = datetime.now().replace(microsecond=0)
        self.midnight = self.real.replace(hour=0, minute=0, second=0)
        self.value = self.real

    def set(self, days):
        """A working day runs from 08:30 to 17:00. Saturday and Sunday fold into the Friday evening before,
        so nothing happens at a weekend and later offsets still give later times."""
        whole = math.floor(days)
        part, start = days - whole, self.midnight + timedelta(days=whole)
        weekend = start.weekday() - 4
        if weekend > 0:
            moment = start - timedelta(days=weekend) + timedelta(hours=16.5 + weekend * .5 + part * .5)
        else:
            moment = start + timedelta(hours=8.5 + part * 8.5)
        self.value = min(moment, self.real - timedelta(minutes=1)).replace(microsecond=0)

    def now(self):
        return self.value.isoformat(timespec='seconds')


def day(offset):
    return (date.today() + timedelta(days=offset)).isoformat()


# ---------------------------------------------------------------- the scenario

PEOPLE = [
    # id, account, name, role, team, reports to
    (1, 'wang', '王总', 'owner', '管理', None), (2, 'yuan', '袁组长', 'lead', '电气', 11),
    (3, 'li-lead', '李组长', 'lead', '机械', 11), (4, 'zhangsan', '张三', 'member', '电气', 2),
    (5, 'lisi', '李四', 'member', '机械', 3), (6, 'chen', '陈员工', 'member', '电气', 2),
    (7, 'zhaowu', '赵五', 'member', '机械', 3), (8, 'wangliu', '王六', 'member', '机械', 3),
    (9, 'sunqi', '孙七', 'member', '文控', 10), (10, 'zhouba', '周八', 'lead', '技术', 11),
    (11, 'liu.director', '刘主任', 'admin', '管理', 1), (12, 'he.lead', '何组长', 'lead', '暖通', 11),
    (13, 'qian.yi', '钱一', 'member', '暖通', 12), (14, 'wu.er', '吴二', 'member', '暖通', 12),
    (15, 'zheng.gong', '郑工', 'member', '电气', 2), (16, 'feng.gong', '冯工', 'member', '电气', 2),
    (17, 'jiang.gong', '蒋工', 'member', '电气', 2), (18, 'shen.gong', '沈工', 'member', '机械', 3),
    (19, 'han.gong', '韩工', 'member', '机械', 3), (20, 'yang.gong', '杨工', 'member', '机械', 3),
    (21, 'zhu.gong', '朱工', 'member', '文控', 10), (22, 'qin.gong', '秦工', 'member', '技术', 10),
    (23, 'xu.gong', '许工', 'member', '技术', 10), (24, 'nguyen.an', 'Nguyen Van An', 'member', '电气', 2),
    (25, 'ahmed.khalid', 'Ahmed Khalid', 'member', '机械', 3), (26, 'maria.santos', 'Maria Santos', 'member', '暖通', 12),
    # Two people who show what a nearly empty account looks like: 林新 has just joined and has nothing;
    # 唐工 has one task in one project.
    (27, 'lin.xin', '林新', 'member', '电气', 2), (28, 'tang.gong', '唐工', 'member', '机械', 3),
]
NO_SIGNATURE = {27}
CHECKERS = (22, 23)       # the standardization check goes to the technical team


def P(code, number, prefix, name, text, due, state, by, lead, stamper, prep, prod, items, mech=(), elec=(), hvac=(), **more):
    """One project.

    number   first part of its WBS codes (WBS codes must be unique across projects in this build)
    prefix   letters of its sheet numbers
    due      project due date in days from today, None for no date
    by       who creates it (the owner or the first-level manager); lead is the overall lead (总负责人)
    prep, prod   planned start and end of preparation and production, in days from today
    items    WBS items in groups; (name, n) repeats one product n times (those rows are merged into one flow)
    mech, elec   (designer, level, rows): the next `rows` WBS rows of that trade go to this designer
    hvac     (designer, level): HVAC is not a WBS trade in this build, so these people work from ordinary tasks
    level    how far the designer is: 0 nothing, 1 DFMEA, 2 cost analysis, 3 long-lead requisition in review,
             4 interface drawings in review, 5 preparation complete and pre-purchase sent, 6 project drawings
             partly sent, 7 BOM in review, 8 output files in review, 9 everything complete
    """
    flat, merges = [], []
    for group_no, group in enumerate(items, 1):
        seq = 0
        for entry in group:
            product, count = entry if isinstance(entry, tuple) else (entry, 1)
            if count > 1:
                merges.append(list(range(len(flat), len(flat) + count)))
            for _ in range(count):
                seq += 1
                flat.append((f'{number}.{group_no}.{seq}', product, group_no))
    spec = dict(code=code, prefix=prefix, name=name, text=text, due=due, state=state, by=by, lead=lead, stamper=stamper,
                prep=prep, prod=prod, items=flat, merges=merges, M=list(mech), E=list(elec), H=list(hvac),
                assign={}, tries=[], split=[], share=[], waive=[], rowdates=[], suggested={}, brief=True, ll=None, group=[])
    spec.update(more)
    return spec


PROJECTS = [
    P('PRJ-2026-001', 1, 'L1', '智能装配线改造', '装配线改造，包含电气控制更新、机架设计及图纸会签。', 12, 'active', 1, 2, 9, (-45, -20), (-19, 10),
      [['Workstation frame and guarding', 'Conveyor support structure'], ['Main control cabinet, 400 V', 'Conveyor drive panel'], ['Operator console']],
      mech=[(5, 6, 5)], elec=[(4, 6, 5)]),
    P('PRJ-2026-002', 2, 'L2', '高精度检测工站', '检测工站电气布置与机械设计，直接派至各专业成员。', -2, 'active', 1, 3, 9, (-50, -28), (-27, -2),
      [['Inspection station enclosure', 'Vision system mounting frame'], ['Station control panel', ('I/O junction box', 2)], ['Pneumatic and sensor wiring kit']],
      mech=[(7, 6, 3), (8, 5, 3)], elec=[(6, 7, 6)]),
    P('PRJ-2026-003', 3, 'L3', '机柜冷却系统升级', '机柜布局及散热需求复核，等待资料补充。', None, 'active', 1, 10, 9, (-6, 12), (13, 45),
      [['Rear-door heat exchanger frame'], ['Cabinet cooling unit, 3 kW', 'Cooling control box']],
      mech=[(25, 1, 3)], elec=[(24, 2, 3)]),
    P('PRJ-2026-004', 4, 'L4', '工装夹具标准化', '历史归档项目。', None, 'closed', 1, 3, 9, (-140, -115), (-114, -80),
      [['Standard welding fixture base', 'Clamping module', 'Fixture trolley'], ['Fixture identification panel']],
      mech=[(5, 9, 4)], elec=[(6, 9, 4)]),
    P('PC-2026-018', 18, 'NE', '沙特 NEOM 储能预制舱', '40 尺储能预制舱，含暖通与消防接口。', 54, 'active', 11, 11, 9, (-30, 6), (7, 50),
      [['Battery container enclosure, 40 ft', 'Steel base frame and lifting lugs', ('Battery rack and busbar assembly', 3)],
       ['PCS skid, 2.5 MW', 'DC combiner cabinet, 1500 V', 'Auxiliary distribution board, 400 V'],
       ['Liquid cooling and HVAC package', 'Fire detection and suppression system']],
      mech=[(18, 5, 5), (19, 4, 5)], elec=[(15, 4, 5), (16, 5, 5)], hvac=[(13, 5), (14, 4)],
      assign={'M': 'lead', 'E': 'lead'}, share=[('M', [0, 1])]),
    P('PC-2026-021', 21, 'JK', '印尼雅加达数据中心电力模块', '2 MVA 电力模块，一次、二次及舱体结构。', 20, 'active', 1, 3, 9, (-60, -32), (-31, 18),
      [['Power module steel enclosure', 'Enclosure base frame'],
       [('LV switchboard, 400 V 4000 A', 2), 'Dry-type transformer, 2000 kVA 20/0.4 kV', 'Busduct, 4000 A'],
       ['UPS input and output cabinet', 'Lighting and small power board']],
      mech=[(25, 7, 4), (8, 6, 4)], elec=[(17, 6, 4), (4, 7, 4)], assign={'M': 'lead'}, split=[('M', 1, 8)], group=[4]),
    P('PC-2026-025', 25, 'AE', '阿联酋变电站二次设备舱', '二次设备舱：保护屏、直流屏与通风散热。', 92, 'active', 1, 2, 21, (-2, 25), (26, 88),
      [['Secondary equipment enclosure', 'Cable tray and earthing system'],
       [('Protection and control panel', 2), 'DC system panel, 220 V 200 Ah', 'SCADA and telecontrol cabinet'],
       ['Ventilation and cooling package']],
      mech=[(20, 1, 5)], elec=[(15, 2, 5)], hvac=[(26, 0)], tries=[('M', 2, 18, 5, 'cancel')]),
    P('PC-2026-031', 31, 'QA', '卡塔尔多哈配电预制舱', '配电预制舱，合同刚签，尚未派发。', 107, 'active', 1, 2, 21, (10, 40), (41, 100),
      [['Distribution container enclosure'],
       ['Ring main unit, 24 kV', 'Dry-type transformer, 1600 kVA 11/0.4 kV', 'LV distribution board, 400 V 2500 A'],
       ['Metering and protection panel', 'Earthing and lighting kit']],
      suggested={'M': '沈工', 'E': '郑工'}),
    P('PC-2026-009', 9, 'HP', '越南海防光伏升压站预制舱', '35 kV 升压站预制舱，现场等图，已过合同交图日期。', -5, 'active', 11, 11, 9, (-75, -45), (-44, -5),
      [['Step-up substation enclosure, 35 kV', 'Foundation interface and embedded parts'],
       [('Switchgear panel, 40.5 kV 1250 A', 3), 'Step-up transformer, 6300 kVA 35/0.8 kV', 'Station service transformer, 100 kVA'],
       ['Protection and metering panel', 'Earthing flat bar and cable entry kit']],
      mech=[(19, 7, 5), (20, 6, 4)], elec=[(16, 7, 5), (17, 6, 4)], assign={'M': 'lead', 'E': 'lead'}, group=[16]),
    P('PC-2025-044', 44, 'CL', '智利铜矿移动变电站', '移动式变电站，图纸已全部盖章归档。', -40, 'closed', 1, 2, 9, (-130, -100), (-99, -42),
      [['Mobile substation trailer frame', 'Cable reel and connection box'],
       ['Power transformer, 10 MVA 33/6.6 kV', 'Switchgear module, 36 kV', 'Switchgear module, 7.2 kV'],
       ['Control and protection cubicle']],
      mech=[(18, 9, 6)], elec=[(15, 9, 6)], waive=[15]),
    P('PC-2026-033', 33, 'AL', '哈萨克斯坦阿拉木图 110 kV 预制舱式变电站（含二次设备舱与站用电系统）', '110 kV 预制舱式变电站。名称很长，用来看长名称怎么显示。',
      36, 'active', 11, 11, 9, (-55, -25), (-24, 33),
      [['GIS hall enclosure, 110 kV', ('GIS bay, 110 kV', 2), 'Main transformer, 31.5 MVA 110/10 kV'],
       [('Metal-clad switchgear, 12 kV 1250 A', 3), 'Capacitor bank, 6 Mvar', 'Station service transformer, 315 kVA', 'Station service board, 400 V'],
       ['Secondary equipment enclosure', 'Protection and control panel', 'DC system panel, 220 V 300 Ah', 'Roof and lifting arrangement']],
      mech=[(18, 6, 13), (28, 2, 1)], elec=[(15, 6, 7), (24, 5, 7)], assign={'M': 'lead', 'E': 'lead'},
      split=[('E', 3, 24)], share=[('E', [8, 9])], rowdates=[('M', [13], (-5, 12), (13, 33))]),
    P('PC-2026-035', 35, 'PH', '菲律宾马尼拉储能舱二期', '二期扩容：任务已经派发，还没有上传图纸。', 28, 'active', 1, 3, 21, (-16, -2), (-1, 26),
      [[('Battery container enclosure, 20 ft', 2)], ['PCS cabinet, 1.25 MW', 'DC combiner cabinet, 1500 V'], ['Fire protection interface kit']],
      mech=[(19, 0, 5)], elec=[(6, 0, 5)]),
    P('PC-2026-036', 36, 'MX', '墨西哥蒙特雷数据中心配电模块', '接近收尾：大部分任务已完成，图纸多数已盖章。', 6, 'active', 1, 2, 9, (-80, -55), (-54, 5),
      [['Distribution module frame', 'Door and front panel set', 'Lifting and transport arrangement'],
       ['Incoming feeder panel', ('Outgoing feeder panel', 2), 'Capacitor compensation panel'],
       ['HVAC and fresh air package']],
      mech=[(18, 9, 4), (20, 7, 4)], elec=[(16, 8, 8)], hvac=[(13, 9)], assign={'E': 'lead'}, waive=[16]),
    P('PC-2026-038', 38, 'ZA', '南非开普敦光伏箱变', '刚启动，第一批任务在做。', 75, 'active', 1, 3, 21, (-3, 20), (21, 72),
      [['Compact substation housing'], ['Oil-immersed transformer, 1600 kVA 33/0.8 kV', 'Ring main unit, 36 kV', 'LV panel, 800 V']],
      mech=[(25, 1, 4)], elec=[(24, 0, 4)], brief=False),
    P('PC-2026-040', 40, 'BR', '巴西圣保罗移动储能车', '车载储能，结构与电气并行出图。', 44, 'active', 11, 2, 9, (-35, -4), (-3, 42),
      [['Vehicle chassis interface frame', 'Anti-vibration mounts', 'Battery pack enclosure'],
       ['High-voltage junction box', 'BMS communication cabinet', 'Cable duct and harness kit'],
       ['Liquid cooling pipework']],
      mech=[(7, 4, 7)], elec=[(17, 5, 7)], hvac=[(14, 4)]),
    P('PC-2026-041', 41, 'EG', '埃及新开罗配电舱', '配电舱，暖通方案还在比选。', 61, 'active', 1, 2, 21, (-22, 9), (10, 58),
      [['Distribution container enclosure'],
       [('Switchgear panel, 12 kV 630 A', 2), 'Dry-type transformer, 1250 kVA 11/0.4 kV', 'LV distribution board, 400 V 2000 A'],
       ['HVAC package']],
      mech=[(5, 3, 6)], elec=[(4, 4, 6)], hvac=[(26, 2)], tries=[('M', 2, 20, 6, 'reject_ack')], waive=[4], ll=5),
    P('PC-2025-039', 39, 'TH', '泰国罗勇工业园配电舱', '已交付归档。', -70, 'closed', 1, 3, 9, (-160, -130), (-129, -72),
      [['Distribution container enclosure', 'Lighting and earthing kit'],
       ['Switchgear panel, 24 kV', 'Dry-type transformer, 1000 kVA 22/0.4 kV', 'LV distribution board, 400 V 1600 A']],
      mech=[(19, 9, 5)], elec=[(17, 9, 5)]),
    # Three projects that version 59 did not have. They bring the list to 20 and show three more situations:
    # assignments approved across teams, an assignment still waiting for approval, and an untouched import.
    P('PC-2026-043', 43, 'AU', 'Perth mine site E-house, Australia', 'Modular E-house for a mine site: MV switchgear, drives and motor control.',
      83, 'active', 11, 3, 21, (-12, 18), (19, 80),
      [['E-house steel enclosure', 'E-house base frame'],
       [('Switchgear lineup, 11 kV', 2), 'Variable speed drive cabinet, 690 V', 'Motor control centre, 415 V', 'UPS and battery cabinet'],
       ['Pressurisation and HVAC unit', 'Fire detection panel']],
      mech=[(7, 3, 5), (8, 2, 4)], elec=[(6, 3, 9)], assign={'M': 'admin', 'E': 'admin'}, ll=7),
    P('PC-2026-045', 45, 'RY', 'Riyadh metro traction substation container, Saudi Arabia',
      'Traction power container. The mechanical rows are assigned; the electrical rows wait for a cross-team approval.',
      120, 'active', 11, 3, 9, (-1, 30), (31, 115),
      [['Traction substation enclosure', 'Enclosure base frame'],
       [('GIS panel, 33 kV', 3), 'Rectifier transformer, 3300 kVA', 'Rectifier cubicle, 750 V DC', ('DC switchgear panel, 750 V', 2), 'Negative return panel'],
       ['Auxiliary transformer, 250 kVA', 'SCADA interface cabinet']],
      mech=[(5, 0, 6)], assign={'M': 'admin'}, tries=[('E', 11, 27, 6, 'pending')], brief=False),
    P('PC-2026-046', 46, 'UZ', 'Tashkent 220 kV GIS prefabricated substation, Uzbekistan',
      'Contract under review. The WBS is imported and nothing is assigned yet.', 150, 'active', 1, 10, 21, (20, 55), None,
      [['GIS hall enclosure, 220 kV', 'Relay and control building module', 'Cable trench and tray system'],
       [('GIS bay, 220 kV', 3), 'Main transformer, 63 MVA 220/35 kV', ('Switchgear, 40.5 kV 2500 A', 2)],
       ['DC system panel, 220 V 400 Ah', 'Station service board, 400 V']],
      suggested={'M': '韩工', 'E': '冯工'}),
]

TASK_NOTE = '按合同技术协议出图，有变更在任务里备注。'
# project -> [(when, title, sender, assignee, due, status, progress, received, subtasks)]
#   when: 'pre' is created before the WBS rows are assigned (a lead needs a task in a project before assigning rows)
#   subtask: (title, assignee, due, status, progress, received[, 'pre']), created by the assignee of the task above
TASKS = {
    'PRJ-2026-001': [
        ('post', '电气方案设计与验证', 1, 4, 7, 'progress', 60, True, []),
        ('post', '机械结构出图', 1, 5, 9, 'progress', 45, True, []),
        ('post', '绘制控制柜接线图', 2, 4, 4, 'progress', 70, True, []),
        ('post', '完善工位机架钣金图', 1, 5, 5, 'pending', 0, False, [])],
    'PRJ-2026-002': [
        ('post', '编制工站 I/O 点表', 1, 6, 3, 'progress', 80, True, []),
        ('post', '校核工站机械安装尺寸', 3, 7, -1, 'pending', 0, False, []),
        ('post', '校核工站机械安装尺寸', 3, 8, 2, 'pending', 0, True, [])],
    'PRJ-2026-003': [('post', '确认机柜散热边界条件', 1, 1, 1, 'progress', 30, True, [])],
    'PRJ-2026-004': [('post', '完成夹具标准件清单', 1, 5, -84, 'done', 100, True, [])],
    'PC-2026-018': [
        ('pre', '舱体结构总图', 1, 3, 8, 'progress', 55, True,
         [('底架与吊点详图', 18, 5, 'progress', 70, True), ('舱门与检修口详图', 19, 6, 'progress', 40, False)]),
        ('pre', '一次系统接线图', 1, 2, 15, 'progress', 35, True,
         [('储能变流器接线图', 15, 10, 'progress', 50, True), ('电池簇汇流图', 16, 12, 'pending', 0, False)]),
        ('pre', '暖通负荷计算书', 1, 12, -3, 'progress', 80, True,
         [('空调选型计算', 13, -4, 'done', 100, True), ('风道布置图', 14, -3, 'progress', 60, True)]),
        ('post', '吊装与运输方案图', 1, 3, 25, 'pending', 0, False, [])],
    'PC-2026-021': [
        ('pre', '底座焊接详图', 3, 8, -6, 'done', 100, True, []),
        ('post', '框架节点图', 3, 25, -4, 'done', 100, True, []),
        ('post', '低压母线槽走向图', 1, 17, 3, 'progress', 65, True, []),
        ('post', '保护回路图', 1, 4, 6, 'progress', 40, True, []),
        ('post', '信号回路图', 1, 4, 7, 'pending', 0, False, [])],
    'PC-2026-025': [
        ('pre', '直流屏原理图', 2, 15, 30, 'pending', 0, False, []),
        ('post', '设备舱结构方案', 1, 20, 42, 'progress', 10, False, []),
        ('post', '通风散热方案', 1, 12, 31, 'pending', 0, False, [('散热量核算', 26, 20, 'pending', 0, False)])],
    'PC-2026-009': [
        ('pre', '升压变基础与舱体接口图', 1, 3, -8, 'progress', 85, True,
         [('基础预埋件图', 19, -10, 'done', 100, True), ('舱体接口尺寸复核', 20, -9, 'progress', 75, True)]),
        ('pre', '35 kV 开关柜一次图', 1, 2, -6, 'progress', 80, True,
         [('开关柜排列图', 16, -9, 'done', 100, True), ('电缆进出线图', 17, -7, 'progress', 60, False)]),
        ('post', '站用电与照明图', 2, 16, 2, 'progress', 50, True, []),
        ('post', '竣工图整理', 1, 10, 4, 'progress', 20, True, [('图纸目录', 22, 2, 'progress', 30, True)])],
    'PC-2025-044': [
        ('post', '移动变电站总装图', 1, 18, -60, 'done', 100, True, []),
        ('post', '一次接线与保护配置', 2, 15, -55, 'done', 100, True, [])],
    'PC-2026-033': [
        ('pre', '110 kV GIS 舱结构图', 1, 3, 20, 'progress', 50, True,
         [('GIS 舱底架图', 18, 12, 'progress', 65, True), ('GIS 舱屋面与吊装图', 28, 14, 'pending', 0, False, 'pre')]),
        ('pre', '主变进线一次图', 1, 2, 16, 'progress', 60, True,
         [('主接线图', 15, -12, 'done', 100, True), ('进线间隔图', 24, 9, 'progress', 45, True)]),
        ('post', '合同技术澄清', 1, 10, -30, 'done', 100, True, [])],
    'PC-2026-035': [
        ('post', '一期图纸差异清单', 3, 19, 4, 'progress', 20, True, []),
        ('post', 'PCS 接线调整', 1, 6, 12, 'pending', 0, False, []),
        ('post', '消防联动接口确认', 1, 10, 7, 'progress', 10, True, [])],
    'PC-2026-036': [
        ('post', '框架详图', 1, 18, -30, 'done', 100, True, []),
        ('post', '门板与面板图', 1, 20, -27, 'done', 100, True, []),
        ('pre', '馈线柜图', 2, 16, -20, 'done', 100, True, []),
        ('post', '电容补偿柜图', 2, 16, -19, 'done', 100, True, []),
        ('post', '风量计算', 1, 13, -14, 'done', 100, True, []),
        ('post', '出厂试验配合图', 2, 16, 3, 'progress', 70, True, [])],
    'PC-2026-038': [
        ('post', '外壳三视图', 3, 25, 18, 'pending', 0, False, []),
        ('post', '高低压接线方案', 1, 24, 35, 'pending', 0, False, [])],
    'PC-2026-040': [
        ('post', '减振支座图', 1, 7, 8, 'progress', 55, True, []),
        ('post', '走线槽图', 1, 7, -1, 'progress', 80, True, []),
        ('post', '高压盒接线图', 2, 17, -3, 'done', 100, True, []),
        ('post', 'BMS 通讯图', 2, 17, 11, 'progress', 30, False, []),
        ('post', '热管理方案', 1, 12, -1, 'progress', 70, True, [('液冷管路图', 14, -2, 'progress', 65, True)])],
    'PC-2026-041': [
        ('pre', '单线图', 2, 4, -8, 'done', 100, True, []),
        ('post', '配电舱结构图', 1, 5, 40, 'pending', 0, False, []),
        ('post', '暖通方案比选', 1, 26, 26, 'pending', 0, False, [])],
    'PC-2025-039': [
        ('post', '配电舱总装图', 3, 19, -90, 'done', 100, True, []),
        ('post', '一次接线图', 1, 17, -85, 'done', 100, True, [])],
}

REQUEST_NOTE = '跨组配合，请安排。'
REJECT_NOTE = '本周人手已排满，请改到下周或换人。'
# Cross-team task requests: (project, sender, title, assignee, due, outcome)
REQUESTS = [
    ('PC-2026-018', 3, '舱体通风百叶开孔核对', 13, 9, 'pending'),
    ('PC-2026-018', 2, '电缆沟与底架干涉检查', 18, 6, 'approve'),
    ('PC-2026-018', 12, '空调电源回路确认', 16, 8, 'pending'),
    ('PC-2026-021', 3, '母线槽吊架受力复核', 22, 5, 'reject'),
    ('PC-2026-009', 2, '舱体接地扁钢预留位置', 19, 3, 'pending'),
    # Two more outcomes: asked the wrong person and withdrew it; refused, and the sender has read the refusal.
    ('PC-2026-035', 3, '消防联动接口确认', 22, 7, 'cancel'),
    ('PC-2026-040', 2, '液冷管路图', 13, -2, 'reject_ack'),
]

# Personal tasks: (person, title, due, status, progress)
PERSONAL = [
    (1, '周会：海外项目交图进度', 1, 'progress', 50), (1, '核对演示清单', 5, 'pending', 0), (1, '回复业主关于消防接口的邮件', -1, 'progress', 20),
    (2, '整理电气标准图清单', 3, 'progress', 40), (2, '更新保护定值表模板', 0, 'done', 100),
    (3, '准备结构评审材料', 2, 'pending', 0), (4, '学习新版图框模板', 6, 'pending', 0),
    (12, '暖通选型软件续期', 10, 'progress', 10), (18, '补交上周工时', -2, 'progress', 0), (15, '校对端子排编号规则', 4, 'progress', 60),
    (28, '熟悉 GIS 舱标准节点', 3, 'pending', 0),
]

# Folder packages, the older way to send a set of sheets: (project, designer, name, [(file, sub-folder)], stage, days waiting)
PACKAGES = [
    ('PC-2026-018', 16, '电池簇汇流与配电图册',
     [('NE-E-101 电池簇汇流图.pdf', ''), ('NE-E-102 直流配电图.pdf', ''), ('NE-E-103 交流配电图.pdf', ''),
      ('NE-E-104 辅助电源图.pdf', '辅助'), ('NE-E-105 照明与插座图.pdf', '辅助')], 'reviewing', 3),
    ('PC-2026-009', 20, '舱体接口图册',
     [('HP-S-101 舱体外形图.pdf', ''), ('HP-S-102 基础接口图.pdf', ''), ('HP-S-103 吊装图.pdf', ''),
      ('HP-S-104 运输固定图.pdf', ''), ('HP-S-105 铭牌与标识图.pdf', ''), ('HP-S-106 门锁详图.pdf', '')], 'awaiting_stamp', 5),
]

# Sheet titles by trade and card: (drawing type, title). Mechanical designers get the build's default drawing types.
TITLES = {
    ('M', 'interface'): [('GA图', 'General arrangement'), ('基础载荷图', 'Foundation load plan'), ('结构详图', 'Structural details'), ('接地线', 'Earthing layout')],
    ('M', 'drawings'): [('底座', 'Base frame fabrication'), ('门板', 'Door and panel details'), ('顶盖', 'Roof assembly'),
                        ('铺板', 'Floor plate layout'), ('附件', 'Accessories and lifting lugs'), ('装修', 'Interior fit-out')],
    ('E', 'interface'): [(None, 'Single-line diagram'), (None, 'Equipment layout'), (None, 'Cable entry and interface schedule')],
    ('E', 'drawings'): [(None, 'Primary system wiring'), (None, 'Secondary circuit schematic'), (None, 'Terminal block diagram'),
                        (None, 'Earthing system'), (None, 'Auxiliary power and lighting'), (None, 'Protection logic diagram')],
    ('H', 'interface'): [(None, 'HVAC load calculation'), (None, 'Air duct layout')],
    ('H', 'drawings'): [(None, 'Air conditioner selection'), (None, 'Duct fabrication details'), (None, 'Ventilation louvre schedule')],
}
ELECTRICAL_GROUP = 'Primary and secondary diagrams'

OK_NOTE = {'checking': '标准化通过。', 'reviewing': '审核通过。', 'approving': '批准通过。'}
BACK_NOTE = {'M': '开孔尺寸与结构总图不一致，请核对后重新提交。', 'E': '断路器的型号和技术协议不一致，请核对后重新提交。',
             'H': '开孔尺寸与结构总图不一致，请核对后重新提交。'}
LIST_BACK_NOTE = 'Quantities do not match the cost analysis. Correct the list and submit again.'
STAMP_BACK_NOTE = 'The title block date is missing. Correct the sheet and submit again.'
MARK_NOTE = 'Check this dimension against the general arrangement.'
STAMP_NOTE = '样例数据：已盖章'
STEP_AT = {0: 'brief', 1: 'dfmea', 2: 'cost', 3: 'longlead', 4: 'interface', 5: 'purchase', 6: 'drawings', 7: 'bom', 8: 'output', 9: 'output'}
# Where each signature sits on the sample sheet, as a share of the page: left, top, right, bottom.
BOXES = {'design': [.705, .905, .80, .93], 'check': [.84, .905, .935, .93], 'review': [.705, .94, .80, .965], 'approve': [.84, .94, .935, .965]}


# ---------------------------------------------------------------- the builder

class Build:
    def __init__(self, db, tmp, clock):
        self.db, self.tmp, self.clock = db, tmp, clock
        self.U = {}                 # person id -> member record
        self.pid = {}               # project code -> id
        self.work = {}              # (project id, 'M' or 'E', item index) -> work row id
        self.linked, self.done = {}, {}
        self.cursor = {}            # (project id, person) -> when that person's last file action ended
        self.sheet_no = {}
        self.todo = []              # task states to set once the files are in
        self.notes = []             # anything the build's own functions refused, printed at the end
        self.flight_sheet = itertools.cycle(['reviewing', 'checking', 'awaiting_stamp', 'approving', 'returned', 'draft',
                                             'resubmitted', 'stamp_returned', 'returned_draft'])
        self.flight_list = itertools.cycle(['reviewing', 'approving', 'checking', 'returned', 'draft', 'resubmitted', 'returned_draft'])
        self.flight_sent = itertools.cycle(['reviewing', 'checking', 'approving', 'resubmitted'])
        self.waits = itertools.cycle([1.5, 3, 5, 7, 2, 9, 4])
        self.checker = itertools.cycle(CHECKERS)
        self.with_check = itertools.cycle([True, True, False])
        self.back_at_check = itertools.cycle([False, True])

    # ---- people

    def people(self):
        db = self.db
        for mid, account, name, role, team, _ in PEOPLE:
            actor = None if role == 'owner' else wf.one(db, 'members', OWNER)
            made = wf.create_member(db, {'username': account, 'name': name, 'team': team, 'role': role}, actor)
            assert made == mid, f'{name} got id {made}, expected {mid}'
        owner = wf.one(db, 'members', OWNER)
        for mid, *_, boss in PEOPLE:
            if boss:
                wf.update_member(db, owner, mid, {'manager_id': boss})
        for mid, *_ in PEOPLE:
            if mid not in NO_SIGNATURE:
                wf.save_personal_signature(db, mid, signature_png(mid))
        self.U = {mid: wf.one(db, 'members', mid) for mid, *_ in PEOPLE}

    def lead_of(self, who):
        return self.U[who]['manager_id']

    # ---- WBS

    def rev(self, pid):
        row = self.db.execute('SELECT revision FROM wbs_project_settings WHERE project_id=?', (pid,)).fetchone()
        return row[0] if row else 0

    def mutate(self, actor, pid, action, ids, **data):
        return wbs.mutate(self.db, self.U[actor], {'project': pid, 'action': action, 'ids': list(ids), 'revision': self.rev(pid), **data})

    def ids(self, pid, key, indexes):
        return [self.work[pid, key, i] for i in indexes]

    def flows(self, pid, who, node):
        """This person's flows for one step: lists of work row ids, one list per flow."""
        groups = {}
        for row in wbs.work_rows(self.db, pid):
            groups.setdefault(row['flow_id'], []).append(row)
        return [[r['id'] for r in rows] for _, rows in sorted(groups.items()) if all(wbs.owner_for(r, node) == who for r in rows)]

    def assign(self, pid, actor, key, indexes, owner, **data):
        """Assign rows. Returns the id of the cross-team request when the assignment needs approval."""
        db = self.db
        last = db.execute('SELECT COALESCE(MAX(id),0) FROM dispatch_requests').fetchone()[0]
        self.mutate(actor, pid, 'assign', self.ids(pid, key, indexes), owner=owner, **data)
        row = db.execute('SELECT id FROM dispatch_requests WHERE id>? ORDER BY id', (last,)).fetchone()
        return row[0] if row else None

    def assign_as(self, pr, actor, fallback, key, indexes, owner):
        """Assign as a team lead where the scenario says so. When the build refuses a lead, `fallback` assigns instead."""
        db = self.db
        if self.U[actor]['role'] != 'lead':
            return self.assign(pr['id'], actor, key, indexes, owner)
        db.execute('SAVEPOINT attempt')
        try:
            return self.assign(pr['id'], actor, key, indexes, owner)
        except Exception as problem:
            db.execute('ROLLBACK TO attempt')
            self.notes.append((f"wbs.mutate('assign') by a team lead failed with {type(problem).__name__}: {problem}. "
                               + ('The owner assigned these rows instead.' if fallback else 'This cross-team WBS request was left out.'), pr['code']))
            return self.assign(pr['id'], fallback, key, indexes, owner) if fallback else 'left out'
        finally:
            db.execute('RELEASE attempt')

    def settle(self, request, outcome, at):
        db, item = self.db, wf.one(self.db, 'dispatch_requests', request)
        if outcome == 'pending':
            return
        self.clock.set(at)
        if outcome == 'approve':
            wf.decide_dispatch(db, self.U[item['approver_id']], request, {'decision': 'approve', 'note': ''})
        elif outcome == 'cancel':
            wf.decide_dispatch(db, self.U[item['requester_id']], request, {'decision': 'cancel', 'note': ''})
        else:
            wf.decide_dispatch(db, self.U[item['approver_id']], request, {'decision': 'reject', 'note': REJECT_NOTE})
            if outcome == 'reject_ack':
                self.clock.set(at + .4)
                wf.acknowledge_dispatch(db, self.U[item['requester_id']], request)

    def project(self, pr):
        db, U, clock = self.db, self.U, self.clock
        (a, b), prod = pr['prep'], pr['prod']
        pr['t0'] = t0 = min(a - 7, -3)
        clock.set(t0)
        pid = wf.save_project(db, U[pr['by']], {
            'code': pr['code'], 'name': pr['name'], 'description': pr['text'], 'status': 'active',
            'due_at': day(pr['due']) if pr['due'] is not None else '',
            'reviewer_id': pr['lead'], 'approver_id': OWNER, 'stamper_id': pr['stamper']})
        self.pid[pr['code']] = pr['id'] = pid

        # Who gets which row, and the planned designer written in the imported sheet.
        owners = {}
        for key in 'ME':
            owners[key] = [None] * len(pr['items'])
            start = 0
            for who, _, count in pr[key]:
                owners[key][start:start + count] = [who] * count
                start += count
        pr['owners'] = owners
        clock.set(t0 + .1)
        for key in 'ME':
            sheet = [{'name': pr['name'], 'code': pr['code'], 'product': product, 'wbs': code,
                      'designer': U[owners[key][i]]['name'] if owners[key][i] else pr['suggested'].get(key, '')}
                     for i, (code, product, _) in enumerate(pr['items'])]
            result = wbs.import_rows(db, U[pr['by']], {'trade': TRADE[key], 'rows': sheet}, True)
            issues = [r['issue'] for r in result['rows'] if r['issue']]
            assert not issues and result['count'] == len(sheet), f"{pr['code']} WBS import: {issues or result['count']}"
        by_code = {(r['trade'], r['code']): r['id'] for r in wbs.work_rows(db, pid)}
        for key in 'ME':
            for i, (code, _, _) in enumerate(pr['items']):
                self.work[pid, key, i] = by_code[TRADE[key], wbs.normalize(code)]

        # Phase dates: only the owner may set them.
        clock.set(t0 + .3)
        everything = range(len(pr['items']))
        for key in 'ME':
            self.mutate(OWNER, pid, 'date', self.ids(pid, key, everything), node=pf.PREPARATION_TOTAL, start_at=day(a), due_at=day(b))
            if prod:
                self.mutate(OWNER, pid, 'date', self.ids(pid, key, everything), node=pf.PRODUCTION_TOTAL, start_at=day(prod[0]), due_at=day(prod[1]))
            if pr['ll'] is not None:
                self.mutate(OWNER, pid, 'date', self.ids(pid, key, everything), node='longlead', start_at=day(a), due_at=day(pr['ll']))

        self.tasks(pr, 'pre', t0 + 1)

        # Assignment. 'owner' assigns directly, 'lead' is the team's own lead, 'admin' asks across teams and the lead approves.
        at = t0 + 1.6
        for key in 'ME':
            for trade_key, actor, who, count, outcome in pr['tries']:
                if trade_key == key:
                    clock.set(at)
                    request = self.assign_as(pr, actor, None, key, range(count), who)
                    if request != 'left out':
                        assert request, f"{pr['code']}: expected a cross-team request"
                        self.settle(request, outcome, at + .7)
            start = 0
            for who, _, count in pr[key]:
                mode = pr['assign'].get(key, 'owner')
                actor = {'owner': OWNER, 'lead': self.lead_of(who), 'admin': ADMIN}[mode]
                clock.set(at + .9)
                request = self.assign_as(pr, actor, OWNER, key, range(start, start + count), who)
                assert bool(request) == (mode == 'admin'), f"{pr['code']}: unexpected route for {who}"
                if request:
                    self.settle(request, 'approve', at + 1.5)
                start += count
        clock.set(at + 1.7)
        for key, index, who in pr['split']:
            self.assign(pid, OWNER, key, [index], who, phase='production')

        # Identical products become one flow; a few rows share one plan; later rows start production later.
        rows = {r['id']: r for r in wbs.work_rows(db, pid)}
        for key in 'ME':
            for group in pr['merges']:
                members = [rows[i] for i in self.ids(pid, key, group)]
                if len({wbs.owner_pair(r) for r in members}) == 1 and not any(wbs.pending(r, wbs.PHASES) for r in members):
                    self.mutate(OWNER, pid, 'merge', [r['id'] for r in members], same_spec=True)
        for key, group in pr['share']:
            self.mutate(OWNER, pid, 'share', self.ids(pid, key, group))
        if prod and len(pr['items']) >= 8:
            late_rows = [i for i, item in enumerate(pr['items']) if item[2] == pr['items'][-1][2]]
            for key in 'ME':
                self.mutate(OWNER, pid, 'date', self.ids(pid, key, late_rows), node=pf.PRODUCTION_TOTAL,
                            start_at=day(prod[0] + 6), due_at=day(prod[1]))
        for key, group, prep, production in pr['rowdates']:
            self.mutate(OWNER, pid, 'date', self.ids(pid, key, group), node=pf.PREPARATION_TOTAL, start_at=day(prep[0]), due_at=day(prep[1]))
            self.mutate(OWNER, pid, 'date', self.ids(pid, key, group), node=pf.PRODUCTION_TOTAL, start_at=day(production[0]), due_at=day(production[1]))

        self.tasks(pr, 'post', t0 + 2.6)
        for code, sender, title, assignee, due, outcome in REQUESTS:
            if code == pr['code']:
                clock.set(max(t0 + 3, -9))
                sent = wf.create_tasks(db, U[sender], {'project_id': pid, 'assignee_ids': [assignee], 'title': title,
                                                      'description': REQUEST_NOTE, 'due_at': day(due)})
                assert sent['request_ids'], f'{title}: expected a cross-team request'
                self.settle(sent['request_ids'][0], outcome, max(t0 + 4, -8))

        # HVAC designers plan by designer, not by WBS row.
        clock.set(t0 + 2.8)
        for who, _ in pr['H']:
            self.schedule(pid, pr, who)

    def schedule(self, pid, pr, who):
        db, owner = self.db, self.U[OWNER]
        def put(category, field, value):
            row = db.execute('SELECT revision FROM project_step_schedules WHERE project_id=? AND owner_id=? AND category=?',
                             (pid, who, category)).fetchone()
            pf.save_step_date(db, owner, pid, who, category, {'field': field, 'value': day(value), 'revision': row[0] if row else 0})
        for total, span in ((pf.PREPARATION_TOTAL, pr['prep']), (pf.PRODUCTION_TOTAL, pr['prod'])):
            if span:
                put(total, 'start_at', span[0])
                put(total, 'due_at', span[1])
        if pr['ll'] is not None:
            put('longlead', 'due_at', pr['ll'])

    # ---- tasks

    def tasks(self, pr, when, at):
        db, U, pid = self.db, self.U, pr['id']
        def make(sender, assignee, title, due, status, progress, received, parent=None):
            self.clock.set(at)
            sent = wf.create_tasks(db, U[sender], {'project_id': pid, 'parent_id': parent, 'assignee_ids': [assignee], 'title': title,
                                                  'description': '', 'due_at': day(due),
                                                  'status': 'pending' if status == 'pending' else 'progress'})
            assert sent['id'], f"{pr['code']} {title}: expected a direct task"
            self.todo.append((sent['id'], assignee, status, progress, received, due, at))
            return sent['id']
        for item in TASKS.get(pr['code'], []):
            stage, title, sender, assignee, due, status, progress, received, subs = item
            key = (pr['code'], title, assignee)
            if stage == when:
                pr.setdefault('roots', {})[key] = make(sender, assignee, title, due, status, progress, received)
            for sub in subs:
                if (sub[6] if len(sub) > 6 else 'post') == when:
                    make(assignee, sub[1], sub[0], sub[2], sub[3], sub[4], sub[5], parent=pr['roots'][key])

    def wbs_tasks(self):
        """The task that a WBS assignment creates: received by the designer, and as far along as the designer's files."""
        db, U = self.db, self.U
        projects = wf.rows(db, "SELECT * FROM projects WHERE status='active' ORDER BY id")
        pf.apply_project_progress(db, projects)
        made = {pr['id']: pr['t0'] for pr in PROJECTS}
        for project in projects:
            share = project.get('assignee_progress') or {}
            for task in wf.rows(db, 'SELECT id,assignee_id,title FROM tasks WHERE project_id=? ORDER BY id', (project['id'],)):
                if task['title'] not in wbs.TASK_TRADES:
                    continue
                who, progress = task['assignee_id'], int(share.get(str(task['assignee_id']), 0))
                if progress <= 6 and (project['id'] + who) % 2:
                    continue                      # a few new assignments are still unread
                self.clock.set(min(made[project['id']] + 3, -.4))
                wf.delivery_action(db, U[who], 'tasks', task['id'], 'receive', {})
                self.clock.set(-RNG.uniform(.3, 3))
                if progress >= 100:
                    wf.update_task(db, U[who], task['id'], {'status': 'done'})
                elif progress:
                    wf.update_task(db, U[who], task['id'], {'status': 'progress', 'progress': min(progress, 99)})

    def finish_tasks(self):
        """Receipts, progress and completion, children before parents so a finished task has no open subtask."""
        db, U = self.db, self.U
        for task, assignee, status, progress, received, due, made in reversed(self.todo):
            if received:
                self.clock.set(min(made + .4, -.3))
                wf.delivery_action(db, U[assignee], 'tasks', task, 'receive', {})
            if status == 'done':
                self.clock.set(max(min(due - .5, -.5), min(made + 1, -.4)))
                wf.update_task(db, U[assignee], task, {'status': 'done'})
            elif status == 'progress' and progress:
                self.clock.set(-RNG.uniform(.3, 4))
                wf.update_task(db, U[assignee], task, {'status': 'progress', 'progress': progress})

    # ---- files

    def put(self, who, pid, category, group, name, data, file=None, expected=0, by=None):
        path = self.tmp / 'upload'
        path.write_bytes(data)
        return pf.save(self.db, self.U[by or who], pid, who, category, group, file, expected, name, path)

    def link(self, pid, who, category, file, sheet):
        """Tie a file to the person's WBS rows: a list to every row, a sheet to one flow (the build allows a sheet one flow)."""
        flows = self.flows(pid, who, category)
        if not flows:
            return
        if sheet:
            used = self.linked.setdefault((pid, who, category), [])
            index = len(used) % len(flows)
            used.append(index)
            rows = flows[index]
        else:
            rows = [row for flow in flows for row in flow]
        self.mutate(who, pid, 'files', rows, file=file)

    def cover(self, pid, who, category):
        """Rows without a sheet of their own refer to a released sheet (共用受控图纸)."""
        flows, done = self.flows(pid, who, category), self.done.get((pid, who, category))
        used = set(self.linked.get((pid, who, category), []))
        rest = [row for n, flow in enumerate(flows) if n not in used for row in flow]
        if rest and done:
            self.mutate(who, pid, 'release', rest, file=done[0][0], version=done[0][1])

    def signed(self, drawing, version, body):
        """Record where the signatures sit and keep the signed copy, as the server does after each sign-off.
        The stored copy is the plain sheet: painting signatures into a PDF needs PyMuPDF, which this script does not use."""
        db = self.db
        marks = wf.rows(db, 'SELECT role,member_id,ink_key FROM drawing_signatures WHERE drawing_id=? AND version=? ORDER BY id', (drawing, version))
        for mark in marks:
            if mark['ink_key']:
                wf.save_signature_positions(db, mark['member_id'], [{'id': drawing, 'version': version}],
                                            {'signature_key': mark['ink_key'],
                                             'signature_sheets': {str(drawing): {'version': version, 'pages': [BOXES[mark['role']]]}}}, mark['role'])
        placed = [{'role': m['role'], 'page': 0, 'box': BOXES[m['role']], 'ink': m['ink_key'] or True, 'seal': m['role'] in ('review', 'approve'),
                   'x': BOXES[m['role']][0], 'baseline': BOXES[m['role']][3], 'size': round(BOXES[m['role']][3] - BOXES[m['role']][1], 3)} for m in marks]
        wf.set_signed_pdf(db, drawing, version, body, wf.signature_revision(db, drawing, version), json.dumps(placed), '[]')
        wf.apply_signature_places(db, drawing, version, placed)

    def stamp(self, stamper, drawing, version, body):
        """Register the controlled seal. The real seal is applied by the Windows stamping tool; here the receipt is a sample."""
        self.signed(drawing, version, body)
        receipt = {'verified_pages': 1, 'pages': 1, 'date': self.clock.now()[:10], 'position': 'configured',
                   'seal': hashlib.sha256(b'sample seal image').hexdigest(), 'config': hashlib.sha256(b'sample seal settings').hexdigest()}
        wf.record_stamp(self.db, self.U[stamper], drawing, {'version': version, 'reference': f'SAMPLE-{drawing:04d}', 'note': STAMP_NOTE},
                        stamped_pdf=body, receipt=receipt)

    def chain(self, pr, who, key, category, name, bodies, target, start, group=None, after=None):
        """Upload one file card and walk it to `target`. Returns when the last action happened.

        target: draft, checking, reviewing, approving, awaiting_stamp, completed, returned, returned_draft (returned,
        new version not sent yet), resubmitted (returned, new version in review), completed_v2 (returned once, second
        version complete), revised (complete, next version in draft), stamp_returned (sent back by the document clerk).
        """
        db, U, pid = self.db, self.U, pr['id']
        sheet = category in pf.DRAWING_CARDS and name.lower().endswith('.pdf')
        reviewer, approver, stamper = self.lead_of(who), OWNER, pr['stamper']
        checker = next(self.checker) if (target == 'checking' or next(self.with_check)) else None
        stages = (['checking'] if checker else []) + ['reviewing', 'approving'] + (['awaiting_stamp'] if sheet else []) + ['completed']
        actor = {'checking': checker, 'reviewing': reviewer, 'approving': approver, 'awaiting_stamp': stamper}
        upto = lambda stage: ['ok'] * stages.index(stage)
        back_at = 'checking' if checker and next(self.back_at_check) else 'reviewing'
        first = ['up', 'send']
        if target == 'draft':
            ops = ['up']
        elif target in stages:
            ops = first + upto(target)
        elif target == 'revised':
            ops = first + upto('completed') + ['up']
        elif target == 'stamp_returned':
            ops = first + upto('awaiting_stamp') + ['back']
        else:
            ops = first + upto(back_at) + ['back'] + {'returned': [], 'returned_draft': ['up'], 'resubmitted': ['up', 'send'],
                                                    'completed_v2': ['up', 'send'] + upto('completed')}[target]
        finished = target in ('completed', 'completed_v2', 'revised')
        if finished:
            gap = .5
            start = min(start, -.4 - gap * len(ops))
        else:
            start = max(start, -next(self.waits))
            gap = min(.8, max(.02, (-.25 - start) / len(ops)))
        if after is not None:
            start = max(start, after + .1)

        file, version, body, sent, at, drawing, sheet_version = None, 0, bodies[0], None, 0, None, None
        moment = start
        for op in ops:
            self.clock.set(min(moment, -.02))
            moment += gap
            if op == 'up':
                body = bodies[min(version, len(bodies) - 1)]
                saved = self.put(who, pid, category, group, name, body, file, version)
                file, version = saved['id'], saved['version']
                if version == 1:
                    self.link(pid, who, category, file, sheet)
            elif op == 'send':
                data = {'version': version, 'reviewer_id': reviewer}
                if checker:
                    data['checker_id'] = checker
                sent, at = pf.submit(db, U[who], pid, file, data), 0
                drawing, sheet_version = sent.get('drawing_id'), sent.get('drawing_version')
                if drawing:
                    wf.set_version_pdf(db, drawing, sheet_version, 'ready', body, 1)
                    self.signed(drawing, sheet_version, body)
            elif op == 'ok':
                stage = stages[at]
                if stage == 'awaiting_stamp':
                    self.stamp(stamper, drawing, sheet_version, body)
                elif drawing:
                    wf.decide_drawing(db, U[actor[stage]], drawing, {'decision': 'approve', 'note': OK_NOTE[stage], 'version': sheet_version, 'stage': stage})
                    self.signed(drawing, sheet_version, body)
                else:
                    pf.decide(db, U[actor[stage]], pid, file, {'version': version, 'decision': 'approve', 'note': OK_NOTE[stage]})
                at += 1
            else:
                stage = stages[at]
                if stage == 'awaiting_stamp':
                    wf.delivery_action(db, U[stamper], 'drawings', drawing, 'return', {'version': sheet_version, 'note': STAMP_BACK_NOTE})
                elif drawing:
                    wf.delivery_action(db, U[actor[stage]], 'drawings', drawing, 'annotations',
                                       {'version': sheet_version, 'stage': stage, 'page': 1, 'x': .42, 'y': .37, 'note': MARK_NOTE})
                    wf.decide_drawing(db, U[actor[stage]], drawing, {'decision': 'return', 'note': BACK_NOTE[key], 'version': sheet_version, 'stage': stage})
                else:
                    pf.decide(db, U[actor[stage]], pid, file, {'version': version, 'decision': 'return', 'note': LIST_BACK_NOTE})
        if finished:
            self.done.setdefault((pid, who, category), []).append((file, 1 if target == 'revised' else version))
        return moment

    def when(self, pr, level, step, i=0, n=1, k=0):
        """When a step was done. A designer on or behind the plan follows the plan dates; one who is ahead of the
        plan has the same order of events, squeezed into the time since the assignment."""
        (a, b), (c, d) = pr['prep'], pr['prod'] or (pr['prep'][1] + 1, pr['prep'][1] + 60)
        plan = lambda s, i=0: {'brief': a + 1.2, 'dfmea': a + 3 + .3 * k, 'cost': a + 5 + .3 * k, 'longlead': a + 5.6 + .3 * k,
                               'interface': b - 9 + 1.5 * i, 'purchase': c + 2 + .3 * k,
                               'drawings': c + 7 + i * max(d - c - 16, 4) / max(n, 1), 'bom': d - 6, 'output': d - 3}[s]
        begin, now = pr['t0'] + 3.2, plan(STEP_AT[level])
        scale = 1 if now <= -2 else max(.05, (-2 - begin) / (now - begin))
        return begin + (plan(step, i) - begin) * scale

    def products(self, pr, who, key):
        mine = [(code, product) for i, (code, product, _) in enumerate(pr['items']) if key in 'ME' and pr['owners'][key][i] == who]
        return mine or [('', 'HVAC and ventilation package')]

    def sheet(self, pr, key, title):
        number = self.sheet_no[pr['id'], key] = self.sheet_no.get((pr['id'], key), 0) + 1
        code = f"{pr['prefix']}-{LETTER[key]}-{number:03d}"
        return f'{code} {title}.pdf', [sheet_pdf(code, title, pr['code']), sheet_pdf(code, title + ' (rev B)', pr['code'])]

    def group(self, pid, who, category, name):
        if name is None:
            return None
        row = self.db.execute('SELECT id FROM project_file_groups WHERE project_id=? AND owner_id=? AND category=? AND name=?',
                              (pid, who, category, name)).fetchone()
        return row[0] if row else None

    def listing(self, pr, who, key, step, tag, suffix):
        title, header, fill = SHEETS_BY_STEP[step]
        rows = [[code, product, *fill()] for code, product in self.products(pr, who, key)]
        return f'{tag} {title}{suffix}.csv', table(f"{pr['code']} {title}", header, rows)

    def prep(self, pr, who, key, level, k, many):
        """Preparation: DFMEA, cost analysis, long-lead requisition, interface drawings."""
        db, U, pid, clock = self.db, self.U, pr['id'], self.clock
        tag, suffix = f"{pr['prefix']}-{LETTER[key]}", f' {k + 1}' if many else ''
        t = lambda step, i=0, n=1: self.when(pr, level, step, i, n, k)
        end = pr['t0'] + 3.2
        variety = pid + who
        for step in ('dfmea', 'cost'):
            if level < (1 if step == 'dfmea' else 2):
                continue
            clock.set(min(t(step), -.3))
            if step == 'dfmea' and who in pr['waive']:
                pf.set_dfmea(db, U[who], pid, {'skip': True})
                continue
            name, data = self.listing(pr, who, key, step, tag, suffix)
            saved = self.put(who, pid, step, None, name, data)
            self.link(pid, who, step, saved['id'], False)
            if variety % 3 == (0 if step == 'dfmea' else 1):
                clock.set(min(t(step) + 1.5, -.2))
                self.put(who, pid, step, None, name, data + b'Revision B\n', saved['id'], 1)
        if level >= 3:
            name, data = self.listing(pr, who, key, 'longlead', tag, suffix)
            target = next(self.flight_list) if level == 3 else 'completed_v2' if variety % 4 == 0 else 'completed'
            end = max(end, self.chain(pr, who, key, 'longlead', name, [data, data + b'Revision B\n'], target, t('longlead')))
        if level >= 4:
            flows = len(self.flows(pid, who, 'interface'))
            count = 2 if key == 'H' else 1 if flows <= 2 else 2 if flows <= 5 else 3
            pool = TITLES[key, 'interface']
            for i in range(count):
                kind, title = pool[i % len(pool)]
                if level == 4:
                    target = 'completed' if i == 0 and count > 1 else next(self.flight_sheet)
                else:
                    target = 'completed_v2' if i == 1 and variety % 2 == 0 else 'completed'
                name, bodies = self.sheet(pr, key, title)
                end = max(end, self.chain(pr, who, key, 'interface', name, bodies, target, t('interface', i),
                                          group=self.group(pid, who, 'interface', kind)))
            if level >= 5:
                self.cover(pid, who, 'interface')
        self.cursor[pid, who] = end

    def production(self, pr, who, key, level, k, many):
        """Production: pre-purchase list, project drawings, BOM, output files."""
        db, U, pid = self.db, self.U, pr['id']
        tag, suffix = f"{pr['prefix']}-{LETTER[key]}", f' {k + 1}' if many else ''
        t = lambda step, i=0, n=1: self.when(pr, level, step, i, n, k)
        after = self.cursor[pid, who]
        active = pr['state'] == 'active'
        variety = pid + who

        name, data = self.listing(pr, who, key, 'purchase', tag, suffix)
        target = next(self.flight_sent) if level == 5 else 'completed'
        self.chain(pr, who, key, 'purchase', name, [data, data + b'Revision B\n'], target, t('purchase'), after=after)
        if level >= 6:
            flows = len(self.flows(pid, who, 'drawings'))
            count = 2 if key == 'H' or flows <= 2 else 3 if flows <= 4 else 4 if flows <= 7 else 5
            pool = TITLES[key, 'drawings']
            own_type = None
            if who in pr['group']:
                self.clock.set(min(t('drawings') - .2, -.5))
                own_type = pf.create_group(db, U[who], pid, {'owner': who, 'category': 'drawings', 'name': ELECTRICAL_GROUP})
            for i in range(count):
                kind, title = pool[i % len(pool)]
                if level == 6:
                    target = 'completed' if i == 0 else 'draft' if i == count - 1 and count > 2 else next(self.flight_sheet)
                elif level == 7 and i == count - 1:
                    target = ('awaiting_stamp', 'approving', 'reviewing')[variety % 3]
                elif i == 1 and variety % 2:
                    target = 'completed_v2'
                elif i == 2 and active and level >= 8:
                    target = 'revised'
                else:
                    target = 'completed'
                name, bodies = self.sheet(pr, key, title)
                self.chain(pr, who, key, 'drawings', name, bodies, target, t('drawings', i, count), after=after,
                           group=own_type or self.group(pid, who, 'drawings', kind))
            if level >= 7:
                self.cover(pid, who, 'drawings')
        if level >= 7:
            name, data = self.listing(pr, who, key, 'bom', tag, suffix)
            target = next(self.flight_list) if level == 7 else 'completed'
            self.chain(pr, who, key, 'bom', name, [data, data + b'Revision B\n'], target, t('bom'), after=after)
        if level >= 8:
            title = 'Output file index'
            code = f'{tag}-OUT{suffix.strip()}'
            target = next(self.flight_list) if level == 8 else 'completed'
            self.chain(pr, who, key, 'output', f'{tag} {title}{suffix}.pdf',
                       [sheet_pdf(code, title, pr['code']), sheet_pdf(code, title + ' (rev B)', pr['code'])], target, t('output'), after=after)

    def files(self, pr):
        pid, U = pr['id'], self.U
        team = [(who, key, level, k, len(pr[key]) > 1) for key in 'MEH' for k, (who, level, *_) in enumerate(pr[key])]
        if not team:
            return
        if pr['brief']:
            first = team[0][0]
            at = max(pr['t0'] + 3, min(pr['prep'][0] + 1.2, -.5))
            self.clock.set(at)
            name = f"{pr['prefix']} Design kickoff minutes.pdf"
            code = f"{pr['prefix']}-KO"
            saved = self.put(first, pid, 'brief', None, name, sheet_pdf(code, 'Design kickoff minutes', pr['code']))
            if pid % 3 == 0:
                # Any participant may add a version of the kickoff record; here the overall lead does.
                self.clock.set(min(at + 2, -.3))
                self.put(first, pid, 'brief', None, name, sheet_pdf(code, 'Design kickoff minutes (rev B)', pr['code']), saved['id'], 1, by=pr['lead'])
        for who, key, level, k, many in team:
            self.prep(pr, who, key, level, k, many)
        for who, key, level, k, many in team:
            if level >= 5:
                self.production(pr, who, key, level, k, many)

    def packages(self):
        """Two folder packages, reviewed and sealed as a whole."""
        db, U = self.db, self.U
        for code, author, name, files, target, wait in PACKAGES:
            pid = self.pid[code]
            reviewer, checker = self.lead_of(author), CHECKERS[0]
            bodies = {file: sheet_pdf(file.split(' ')[0], 'Package sheet', code) for file, _ in files}
            self.clock.set(-wait - 1)
            plan = wf.prepare_folder(db, U[author], {'project_id': pid, 'root': name, 'reviewer_id': reviewer, 'checker_id': checker,
                                                    'files': [{'name': file, 'folder': folder, 'size': len(bodies[file])} for file, folder in files]})
            received = {}
            for file, folder in files:
                made = wf.batch_upload(db, U[author], pid, file, bodies[file], '', folder, {}, root=name, token=plan['token'])
                wf.set_version_pdf(db, made['drawing_id'], made['version'], 'ready', bodies[file], 1)
                received[f'{wf.clean_folder(folder)}/{wf.clean_upload_name(file)}'] = made['drawing_id']
            # server.py keeps this receipt list with inline SQL; there is no function for it.
            db.execute('UPDATE folder_uploads SET received=? WHERE set_id=?', (json.dumps(received), plan['set_id']))
            sheets = {made: bodies[file] for (file, _), made in zip(files, received.values())}
            def sign_all():
                for drawing, body in sheets.items():
                    self.signed(drawing, 1, body)
            self.clock.set(-wait - .8)
            wf.submit_set(db, U[author], plan['set_id'], '整包送审。', plan['token'], wf.one(db, 'drawing_sets', plan['set_id'])['revision'])
            sign_all()
            for step, (stage, actor) in enumerate((('checking', checker), ('reviewing', reviewer), ('approving', OWNER))):
                if stage == target:
                    break
                self.clock.set(-wait + step * wait / 4)
                wf.decide_set(db, U[actor], plan['set_id'], {'revision': wf.one(db, 'drawing_sets', plan['set_id'])['revision'],
                                                            'decision': 'approve', 'stage': stage, 'note': OK_NOTE[stage]})
                sign_all()

    def personal(self):
        db, U = self.db, self.U
        for n, (who, title, due, status, progress) in enumerate(PERSONAL):
            self.clock.set(-6 + n * .4)
            try:
                item = wf.save_personal_task(db, U[who], {'title': title, 'description': '', 'due_at': day(due),
                                                         'status': 'pending' if status == 'pending' else 'progress'})
            except wf.Problem:
                # A build without the "not started" state takes the task as in progress.
                item = wf.save_personal_task(db, U[who], {'title': title, 'description': '', 'due_at': day(due), 'status': 'progress'})
            if status == 'done' or progress:
                self.clock.set(-1.5 + n * .1)
                wf.save_personal_task(db, U[who], {'status': status, 'progress': progress}, item)

    def close(self, pr):
        """A finished project: every task done, then archived by the owner."""
        db, U, pid = self.db, self.U, pr['id']
        at = (pr['prod'] or pr['prep'])[1] + 2
        self.clock.set(at)
        for task in wf.rows(db, "SELECT id,assignee_id FROM tasks WHERE project_id=? AND status<>'done' ORDER BY id DESC", (pid,)):
            wf.update_task(db, U[task['assignee_id']], task['id'], {'status': 'done'})
        self.clock.set(at + .5)
        wf.save_project(db, U[OWNER], {'code': pr['code'], 'name': pr['name'], 'description': pr['text'], 'status': 'closed',
                                      'due_at': day(pr['due']) if pr['due'] is not None else '',
                                      'reviewer_id': pr['lead'], 'approver_id': OWNER, 'stamper_id': pr['stamper']}, pid)

    def run(self):
        self.people()
        for pr in PROJECTS:
            self.project(pr)
        for pr in PROJECTS:
            self.files(pr)
        self.packages()
        self.finish_tasks()
        self.wbs_tasks()
        self.personal()
        for pr in PROJECTS:
            if pr['state'] == 'closed':
                self.close(pr)


# ---------------------------------------------------------------- report

TABLES = ('members', 'member_signatures', 'projects', 'wbs_items', 'wbs_work', 'wbs_flows', 'wbs_plans', 'wbs_dates',
          'wbs_phase_assignments', 'wbs_links', 'wbs_releases', 'tasks', 'dispatch_requests', 'personal_tasks',
          'project_file_groups', 'project_files', 'project_file_versions', 'project_file_reviews', 'project_dfmea_waivers',
          'project_step_schedules', 'drawings', 'drawing_versions', 'drawing_signatures', 'drawing_events', 'annotations',
          'drawing_sets', 'set_events')


def report(db, path):
    def count(sql, *args):
        try:
            return db.execute(sql, args).fetchone()[0]
        except sqlite3.Error:
            return 'n/a'      # a table this script does not know in a later build
    grouped = lambda sql: ', '.join(f'{k} {n}' for k, n in db.execute(sql))
    print(f'Sample data written to {path}')
    print('Rows: ' + ', '.join(f'{t} {count(f"SELECT COUNT(*) FROM {t}")}' for t in TABLES))
    print('Tasks by state: ' + grouped('SELECT status,COUNT(*) FROM tasks GROUP BY status ORDER BY status'))
    print('Requests by state: ' + grouped('SELECT status,COUNT(*) FROM dispatch_requests GROUP BY status ORDER BY status'))
    print('Personal tasks by state: ' + grouped('SELECT status,COUNT(*) FROM personal_tasks GROUP BY status ORDER BY status'))
    print('File cards by stage (latest version): '
          + grouped('SELECT stage,COUNT(*) FROM project_card_versions WHERE version=latest GROUP BY stage ORDER BY stage'))
    print('File cards with more than one version: ' + str(count('SELECT COUNT(*) FROM project_files WHERE version>1')))
    print(f"Bytes in uploaded files: {count('SELECT COALESCE(SUM(size),0) FROM project_file_versions')} in file cards, "
          f"{count('SELECT COALESCE(SUM(size),0) FROM drawing_versions')} in drawings")
    # The same figures the server sends to the owner's browser.
    projects = sorted(wf.state(db, wf.one(db, 'members', OWNER))['projects'], key=lambda p: p['id'])
    print('Projects (steps are counted per WBS flow, as the build does):')
    for p in projects:
        people = count('SELECT COUNT(DISTINCT assignee_id) FROM tasks WHERE project_id=?', p['id'])
        summary = (p.get('wbs_summary') or {}).get('project') or {}
        late = sum(phase.get('late', 0) for phase in (summary.get('phases') or {}).values())
        state = 'archived' if p['status'] == 'closed' else 'not started' if not people else 'in progress'
        print(f"  {p['code']:<13} {state:<12} progress {p['progress']:>6}%  people {people:>2}  WBS items "
              f"{count('SELECT COUNT(*) FROM wbs_items WHERE project_id=?', p['id']):>2}  flows {summary.get('flows', 0):>2}  "
              f"open steps {summary.get('open', 0):>3}  late {late:>2}  unassigned {summary.get('unassigned', 0):>3}  {p['name']}")
    busy = wf.rows(db, '''SELECT m.name,COUNT(DISTINCT t.project_id) AS n FROM tasks t JOIN projects p ON p.id=t.project_id
                          JOIN members m ON m.id=t.assignee_id WHERE p.status='active' AND t.status<>'done'
                          GROUP BY m.id HAVING n>3 ORDER BY n DESC''')
    print('People with open tasks in more than three active projects: ' + (', '.join(f"{r['name']} {r['n']}" for r in busy) or 'none'))


def build(path):
    path = Path(path).resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    for suffix in ('', '-wal', '-shm'):
        Path(str(path) + suffix).unlink(missing_ok=True)
    # Demo mode without the built-in seed: the seed marker is written, the member list stays empty for this script.
    seed, wf.seed = wf.seed, lambda db: None
    try:
        wf.initialize(str(path), True)
    finally:
        wf.seed = seed
    clock = Clock()
    real_now, wf.now = wf.now, clock.now
    tmp = Path(tempfile.mkdtemp(prefix='play60-', dir=str(path.parent)))
    try:
        with wf.database(str(path), write=True) as db:
            assert not db.execute('SELECT 1 FROM members LIMIT 1').fetchone(), 'the database already has people; the seed was not switched off'
            builder = Build(db, tmp, clock)
            builder.run()
            report(db, path)
            for note in dict.fromkeys(text for text, _ in builder.notes):
                where = [code for text, code in builder.notes if text == note]
                print(f"Note: {note} {len(where)} time(s), in {', '.join(dict.fromkeys(where))}.")
    finally:
        wf.now = real_now
        shutil.rmtree(tmp, ignore_errors=True)
    with closing(sqlite3.connect(str(path))) as db:
        db.execute('PRAGMA wal_checkpoint(TRUNCATE)')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 -B playground.py <path/to/play.sqlite3>')
    build(sys.argv[1])
