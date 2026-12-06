"""演示样例库：在一个全新的演示库上造一套够大的样例，用来试各种情形。

Playground data: builds a larger demo database so every screen has something to show.

用法 / usage:  python playground.py <数据库文件路径>

做法：先让后台建好自带的演示库，再用后台自己的函数往里加人、项目、任务、子任务、跨组申请、
个人任务、单张图纸和图纸包，并把它们推进到不同的审签环节。所有记录都走正常的规则，
只有两处直接改库：把时间往前拨（造出「等了几天」「逾期」），以及把少数图纸标成已盖章
（盖章需要 Windows 上的 PDF 组件，这里只为了让图纸库里有已盖章的样例）。
样例里的姓名、项目和图纸都是虚构的，不是真实业务数据。
"""
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import workflow as wf


def day(offset):
    return (datetime.now() + timedelta(days=offset)).date().isoformat()


def stamp(offset_days, hour=10):
    moment = (datetime.now() + timedelta(days=offset_days)).replace(hour=hour, minute=0, second=0, microsecond=0)
    return moment.isoformat(timespec='seconds')


def sheet_pdf(code, title):
    """一页 A3 横向的示意图框：外框、标题栏和图号。只用标准字体，所以标题栏里写图号和英文说明。"""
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
        'BT /F1 9 Tf 40 40 Td (Engineering Desk sample sheet - not a production drawing) Tj ET\n'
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


PEOPLE = [
    # id, 账号, 姓名, 角色, 分组, 直属上级
    (11, 'liu.director', '刘主任', 'admin', '管理', 1),
    (12, 'he.lead', '何组长', 'lead', '暖通', 11),
    (13, 'qian.yi', '钱一', 'member', '暖通', 12),
    (14, 'wu.er', '吴二', 'member', '暖通', 12),
    (15, 'zheng.gong', '郑工', 'member', '电气', 2),
    (16, 'feng.gong', '冯工', 'member', '电气', 2),
    (17, 'jiang.gong', '蒋工', 'member', '电气', 2),
    (18, 'shen.gong', '沈工', 'member', '机械', 3),
    (19, 'han.gong', '韩工', 'member', '机械', 3),
    (20, 'yang.gong', '杨工', 'member', '机械', 3),
    (21, 'zhu.gong', '朱工', 'member', '文控', 10),
    (22, 'qin.gong', '秦工', 'member', '技术', 10),
    (23, 'xu.gong', '许工', 'member', '技术', 10),
    (24, 'nguyen.an', 'Nguyen Van An', 'member', '电气', 2),
    (25, 'ahmed.khalid', 'Ahmed Khalid', 'member', '机械', 3),
    (26, 'maria.santos', 'Maria Santos', 'member', '暖通', 12),
    # 两个用来看「内容很少」时页面长什么样的人：林新刚入职，什么都还没有；唐工只在一个项目里有一个任务。
    (27, 'lin.xin', '林新', 'member', '电气', 2),
    (28, 'tang.gong', '唐工', 'member', '机械', 3),
]
MANAGERS = {2: 11, 3: 11, 10: 11, 6: 2, 7: 3, 8: 3, 9: 10}

PROJECTS = [
    # 编号, 名称, 说明, 截止（天）, 状态, 审核人, 盖章人, 会签审核, 会签批准
    ('PC-2026-018', '沙特 NEOM 储能预制舱', '40 尺储能预制舱，含暖通与消防接口。', 54, 'active', 6, 9, [16], []),
    ('PC-2026-021', '印尼雅加达数据中心电力模块', '2 MVA 电力模块，一次、二次及舱体结构。', 20, 'active', 15, 9, [], [11]),
    ('PC-2026-025', '阿联酋变电站二次设备舱', '二次设备舱：保护屏、直流屏与通风散热。', 92, 'active', 18, 21, [], []),
    ('PC-2026-031', '卡塔尔多哈配电预制舱', '配电预制舱，合同刚签，尚未派发。', 107, 'active', 6, 21, [], []),
    ('PC-2026-009', '越南海防光伏升压站预制舱', '35 kV 升压站预制舱，现场等图，已过合同交图日期。', -5, 'active', 15, 9, [17], []),
    ('PC-2025-044', '智利铜矿移动变电站', '移动式变电站，图纸已全部盖章归档。', -40, 'closed', 6, 9, [], []),
    # 下面这几个项目是为了看不同情形：名称很长、只有任务没有图纸、接近收尾、刚启动、已归档。
    ('PC-2026-033', '哈萨克斯坦阿拉木图 110 kV 预制舱式变电站（含二次设备舱与站用电系统）', '110 kV 预制舱式变电站。名称很长，用来看长名称怎么显示。', 36, 'active', 6, 9, [], []),
    ('PC-2026-035', '菲律宾马尼拉储能舱二期', '二期扩容：任务已经派发，还没有上传图纸。', 28, 'active', 15, 21, [], []),
    ('PC-2026-036', '墨西哥蒙特雷数据中心配电模块', '接近收尾：大部分任务已完成，图纸多数已盖章。', 6, 'active', 6, 9, [], []),
    ('PC-2026-038', '南非开普敦光伏箱变', '刚启动，第一批任务在做。', 75, 'active', 18, 21, [], []),
    ('PC-2026-040', '巴西圣保罗移动储能车', '车载储能，结构与电气并行出图。', 44, 'active', 6, 9, [], []),
    ('PC-2026-041', '埃及新开罗配电舱', '配电舱，暖通方案还在比选。', 61, 'active', 15, 21, [], []),
    ('PC-2025-039', '泰国罗勇工业园配电舱', '已交付归档。', -70, 'closed', 6, 9, [], []),
]

# 封面：这几个项目由人挑了图库里的图，其余的不选，让系统按项目名称自动配（光伏、储能、变电……）。
COVERS = {'PC-2026-018': 'desert', 'PC-2026-035': 'coast', 'PC-2026-036': 'mountains', 'PC-2026-041': 'contour', 'PRJ-2026-001': 'factory'}

# 项目编号 -> [(任务名称, 负责人, 截止（天）, 状态, 已签收, [子任务...])]；子任务：(名称, 负责人, 截止（天）, 状态, 已签收)
TASKS = {
    'PC-2026-018': [
        ('舱体结构总图', 3, 8, 'progress', True, [('底架与吊点详图', 18, 5, 'progress', True), ('舱门与检修口详图', 19, 6, 'progress', False), ('侧墙开孔图', 20, 7, 'pending', False)]),
        ('一次系统接线图', 2, 15, 'progress', True, [('储能变流器接线图', 15, 10, 'progress', True), ('电池簇汇流图', 16, 12, 'pending', False)]),
        ('暖通负荷计算书', 12, -3, 'progress', True, [('空调选型计算', 13, -4, 'done', True), ('风道布置图', 14, -2, 'progress', True)]),
        ('吊装与运输方案图', 3, 25, 'pending', False, []),
        ('消防系统接口图', 10, 18, 'progress', False, []),
    ],
    'PC-2026-021': [
        ('底座与框架详图', 3, -2, 'done', True, [('底座焊接详图', 18, -6, 'done', True), ('框架节点图', 25, -4, 'done', True)]),
        ('母线槽布置图', 2, 5, 'progress', True, [('低压母线槽走向图', 17, 3, 'progress', True), ('母线槽支架图', 24, 4, 'progress', False)]),
        ('空调风道布置', 12, 13, 'pending', False, []),
        ('二次回路原理图', 2, 9, 'progress', True, [('保护回路图', 4, 6, 'progress', True), ('信号回路图', 6, 7, 'pending', False)]),
    ],
    'PC-2026-025': [
        ('二次回路原理图', 2, 49, 'progress', True, [('直流屏原理图', 15, 30, 'pending', False)]),
        ('设备舱结构方案', 3, 42, 'progress', False, []),
        ('通风散热方案', 12, 31, 'pending', False, [('散热量核算', 26, 20, 'pending', False)]),
    ],
    'PC-2026-009': [
        ('升压变基础与舱体接口图', 3, -8, 'progress', True, [('基础预埋件图', 19, -10, 'done', True), ('舱体接口尺寸复核', 20, -7, 'progress', True)]),
        ('35 kV 开关柜一次图', 2, -6, 'progress', True, [('开关柜排列图', 16, -9, 'done', True), ('电缆进出线图', 17, -5, 'progress', False)]),
        ('站用电与照明图', 2, 2, 'progress', True, []),
        ('通风与除湿方案', 12, 1, 'pending', False, []),
    ],
    'PC-2025-044': [
        ('移动变电站总装图', 3, -60, 'done', True, []),
        ('一次接线与保护配置', 2, -55, 'done', True, []),
    ],
    'PRJ-2026-001': [],
    'PC-2026-033': [
        ('110 kV GIS 舱结构图', 3, 20, 'progress', True, [('GIS 舱底架图', 18, 12, 'progress', True), ('GIS 舱屋面与吊装图', 28, 14, 'pending', False)]),
        ('主变进线一次图', 2, 16, 'progress', True, [('主接线图', 15, -12, 'done', True), ('进线间隔图', 24, 9, 'progress', True)]),
        ('站用电系统图', 2, -20, 'done', True, [('站用变接线图', 16, -24, 'done', True)]),
        ('二次设备舱通风方案', 12, 22, 'pending', False, []),
        ('合同技术澄清', 10, -30, 'done', True, []),
    ],
    'PC-2026-035': [
        ('电池舱结构复用评估', 3, 10, 'progress', True, [('一期图纸差异清单', 19, 4, 'progress', True)]),
        ('PCS 接线调整', 2, 12, 'pending', False, []),
        ('消防联动接口确认', 10, 7, 'progress', True, []),
    ],
    'PC-2026-036': [
        ('配电模块总装图', 3, -25, 'done', True, [('框架详图', 18, -30, 'done', True), ('门板与面板图', 20, -27, 'done', True)]),
        ('低压配电系统图', 2, -18, 'done', True, [('进线柜图', 15, -22, 'done', True), ('馈线柜图', 16, -20, 'done', True), ('电容补偿柜图', 17, -19, 'done', True)]),
        ('空调与新风图', 12, -10, 'done', True, [('风量计算', 13, -14, 'done', True)]),
        ('竣工图整理', 10, 4, 'progress', True, [('图纸目录', 22, 2, 'progress', True)]),
        ('出厂试验配合图', 2, 3, 'progress', True, []),
    ],
    'PC-2026-038': [
        ('箱变外壳方案', 3, 30, 'progress', True, [('外壳三视图', 25, 18, 'pending', False)]),
        ('高低压接线方案', 2, 35, 'pending', False, []),
    ],
    'PC-2026-040': [
        ('车载底盘接口图', 3, 14, 'progress', True, [('减振支座图', 19, 8, 'progress', True), ('走线槽图', 20, -1, 'progress', True)]),
        ('电池系统电气图', 2, 18, 'progress', True, [('高压盒接线图', 17, -3, 'done', True), ('BMS 通讯图', 24, 11, 'progress', False)]),
        ('热管理方案', 12, -1, 'progress', True, [('液冷管路图', 14, -2, 'progress', True)]),
    ],
    'PC-2026-041': [
        ('配电舱结构图', 3, 40, 'pending', False, []),
        ('一次系统图', 2, 33, 'progress', True, [('单线图', 4, -8, 'done', True)]),
        ('暖通方案比选', 12, 26, 'pending', False, []),
    ],
    'PC-2025-039': [
        ('配电舱总装图', 3, -90, 'done', True, []),
        ('一次接线图', 2, -85, 'done', True, []),
    ],
}

# 跨组派发申请：(项目, 发起人, 任务名称, 负责人, 截止（天）, 结果)；结果 pending / approve / reject
REQUESTS = [
    ('PC-2026-018', 3, '舱体通风百叶开孔核对', 13, 9, 'pending'),
    ('PC-2026-018', 2, '电缆沟与底架干涉检查', 18, 6, 'approve'),
    ('PC-2026-021', 12, '空调电源回路确认', 16, 8, 'pending'),
    ('PC-2026-021', 3, '母线槽吊架受力复核', 22, 5, 'reject'),
    ('PC-2026-009', 2, '舱体接地扁钢预留位置', 19, 3, 'pending'),
]

PERSONAL = [
    (1, '周会：海外项目交图进度', 1, 'progress'), (1, '核对演示清单', 5, 'progress'), (1, '回复业主关于消防接口的邮件', -1, 'progress'),
    (2, '整理电气标准图清单', 3, 'progress'), (2, '更新保护定值表模板', 0, 'done'),
    (3, '准备结构评审材料', 2, 'progress'), (4, '学习新版图框模板', 6, 'progress'),
    (12, '暖通选型软件续期', 10, 'progress'), (18, '补交上周工时', -2, 'progress'), (15, '校对端子排编号规则', 4, 'progress'),
    (28, '熟悉 GIS 舱标准节点', 3, 'progress'),
]

# 单张图纸：(项目, 设计人, 图号, 名称, 标准化人, 目标环节, 关联任务名称, 等待天数)；已盖章的图纸，最后一个数是几天前盖的章
SHEETS = [
    ('PC-2026-018', 18, 'NE-S-001', '舱体结构总图', 3, 'reviewing', '底架与吊点详图', 7),
    ('PC-2026-018', 19, 'NE-S-002', '舱门与检修口详图', 3, 'reviewing', '舱门与检修口详图', 5),
    ('PC-2026-018', 18, 'NE-S-003', '吊点布置图', 3, 'stamped', '底架与吊点详图', 11),
    ('PC-2026-018', 15, 'NE-E-001', '一次系统接线图', 2, 'checking', '储能变流器接线图', 1),
    ('PC-2026-018', 16, 'NE-E-002', '接地系统图', 2, 'awaiting_stamp', None, 3),
    ('PC-2026-018', 14, 'NE-H-001', '暖通风道布置图', 12, 'returned', '风道布置图', 6),
    ('PC-2026-018', 13, 'NE-H-002', '空调选型计算书', 12, 'approving', '空调选型计算', 2),
    ('PC-2026-018', 20, 'NE-S-004', '侧墙开孔图', 3, 'draft', '侧墙开孔图', 0),
    ('PC-2026-021', 18, 'JK-S-001', '底座与框架详图', 3, 'stamped', '底座焊接详图', 26),
    ('PC-2026-021', 25, 'JK-S-002', '框架节点图', 3, 'stamped', '框架节点图', 18),
    ('PC-2026-021', 17, 'JK-E-001', '母线槽布置图', 2, 'approving', '低压母线槽走向图', 4),
    ('PC-2026-021', 4, 'JK-E-002', '保护回路图', 2, 'reviewing', '保护回路图', 2),
    ('PC-2026-021', 24, 'JK-E-003', '母线槽支架图', 2, 'checking', '母线槽支架图', 0),
    ('PC-2026-025', 15, 'AE-E-001', '直流屏原理图', 2, 'draft', '直流屏原理图', 0),
    ('PC-2026-025', 3, 'AE-S-001', '设备舱结构方案图', 19, 'checking', '设备舱结构方案', 1),
    ('PC-2026-009', 19, 'HP-S-001', '基础预埋件图', 3, 'awaiting_stamp', '基础预埋件图', 8),
    ('PC-2026-009', 16, 'HP-E-001', '开关柜排列图', 2, 'reviewing', '开关柜排列图', 9),
    ('PC-2026-009', 17, 'HP-E-002', '电缆进出线图', 2, 'returned', '电缆进出线图', 4),
    ('PC-2025-044', 3, 'CL-S-001', '移动变电站总装图', 18, 'stamped', '移动变电站总装图', 47),
    ('PC-2025-044', 2, 'CL-E-001', '一次接线图', 15, 'stamped', '一次接线与保护配置', 44),
    ('PC-2026-033', 18, 'AL-S-001', 'GIS 舱底架图', 3, 'reviewing', 'GIS 舱底架图', 2),
    ('PC-2026-033', 15, 'AL-E-001', '主接线图', 2, 'stamped', '主接线图', 15),
    ('PC-2026-033', 16, 'AL-E-002', '站用变接线图', 2, 'stamped', '站用变接线图', 22),
    ('PC-2026-033', 24, 'AL-E-003', '进线间隔图', 2, 'checking', '进线间隔图', 1),
    ('PC-2026-036', 18, 'MX-S-001', '框架详图', 3, 'stamped', '框架详图', 33),
    ('PC-2026-036', 20, 'MX-S-002', '门板与面板图', 3, 'stamped', '门板与面板图', 29),
    ('PC-2026-036', 15, 'MX-E-001', '进线柜图', 2, 'stamped', '进线柜图', 24),
    ('PC-2026-036', 16, 'MX-E-002', '馈线柜图', 2, 'stamped', '馈线柜图', 19),
    ('PC-2026-036', 17, 'MX-E-003', '电容补偿柜图', 2, 'stamped', '电容补偿柜图', 17),
    ('PC-2026-036', 13, 'MX-H-001', '风量计算书', 12, 'stamped', '风量计算', 12),
    ('PC-2026-036', 18, 'MX-S-003', '吊装图', 3, 'stamped', None, 9),
    ('PC-2026-036', 16, 'MX-E-004', '接地图', 2, 'stamped', None, 6),
    ('PC-2026-036', 15, 'MX-E-005', '电缆清册附图', 2, 'awaiting_stamp', None, 2),
    ('PC-2026-036', 22, 'MX-D-001', '图纸目录', 10, 'reviewing', '图纸目录', 1),
    ('PC-2026-038', 25, 'ZA-S-001', '外壳三视图', 3, 'draft', '外壳三视图', 0),
    ('PC-2026-040', 19, 'BR-S-001', '减振支座图', 3, 'approving', '减振支座图', 3),
    ('PC-2026-040', 17, 'BR-E-001', '高压盒接线图', 2, 'stamped', '高压盒接线图', 4),
    ('PC-2026-040', 14, 'BR-H-001', '液冷管路图', 12, 'returned', '液冷管路图', 2),
    ('PC-2026-040', 20, 'BR-S-002', '走线槽图', 3, 'checking', '走线槽图', 6),
    ('PC-2026-041', 4, 'EG-E-001', '单线图', 2, 'awaiting_stamp', '单线图', 5),
    ('PC-2025-039', 3, 'TH-S-001', '配电舱总装图', 18, 'stamped', '配电舱总装图', 80),
    ('PC-2025-039', 2, 'TH-E-001', '一次接线图', 15, 'stamped', '一次接线图', 84),
]

# 图纸包：(项目, 设计人, 包名, 标准化人, [(文件名, 子目录)...], 目标环节, 关联任务名称, 等待天数)
PACKAGES = [
    ('PC-2026-018', 16, '电池簇汇流与配电图册', 2, [('NE-E-101 电池簇汇流图.pdf', ''), ('NE-E-102 直流配电图.pdf', ''), ('NE-E-103 交流配电图.pdf', ''), ('NE-E-104 辅助电源图.pdf', '辅助'), ('NE-E-105 照明与插座图.pdf', '辅助')], 'reviewing', '电池簇汇流图', 3),
    ('PC-2026-021', 6, '信号回路图册', 2, [('JK-E-201 信号回路总图.pdf', ''), ('JK-E-202 遥信回路.pdf', ''), ('JK-E-203 遥测回路.pdf', ''), ('JK-E-204 端子排图.pdf', '')], 'checking', '信号回路图', 2),
    ('PC-2026-009', 20, '舱体接口图册', 3, [('HP-S-101 舱体外形图.pdf', ''), ('HP-S-102 基础接口图.pdf', ''), ('HP-S-103 吊装图.pdf', ''), ('HP-S-104 运输固定图.pdf', ''), ('HP-S-105 铭牌与标识图.pdf', ''), ('HP-S-106 门锁详图.pdf', '')], 'awaiting_stamp', '舱体接口尺寸复核', 5),
    ('PC-2026-025', 26, '散热核算附图', 12, [('AE-H-101 散热量核算表.pdf', ''), ('AE-H-102 风机布置图.pdf', '')], 'draft', '散热量核算', 0),
]


# ---- 设计计划（第五十四版）----
# 每个项目一份：steps 是流程里的步骤，sheets 是两个图纸集下面的图纸卡片。日期都是相对今天的天数，None 表示还没有。
#   steps:  (步骤, 负责人, 计划开始, 计划完成, 实际开始, 实际完成)
#   sheets: (属于哪个步骤, 图纸类型, 单元, 专业, 负责人, 计划开始, 计划完成, 实际开始, 实际完成)
#   approval: (步骤, 提交人, 校对人, 审核人, 走到哪：check 等校对 / review 等审核 / done 通过 / returned 被退回)
#   notes:  (卡片, 写的人, 内容, 是不是卡点, 几天前写的)；卡片写成「步骤」或「步骤/图纸类型/单元」
#   replan: (卡片, 原定完成, 改期原因)——先按原定日期排，开始以后再改到上面写的日期，这样卡片上有一次改期记录
#   skip:   (步骤, 谁标的, 原因)；body: (步骤, 写的人, 共用草稿的内容)
M, E, H = '机械设计', '电气设计', '暖通设计'
PLANS = {
    # 进行到一半：准备阶段快收尾（请购清单等审核），生产阶段刚开始，有一个卡点、一次改期、一张逾期的提资图。
    'PC-2026-018': {
        'steps': [('briefing', 2, -40, -36, -40, -36), ('dfmea', 3, -36, -30, -35, -28), ('cost', 22, -34, -27, -34, -29),
                  ('longlead', 4, -30, -8, -29, None), ('requisition', 16, -6, 5, -5, None), ('bom', 4, 12, 30, None, None), ('output', 21, 34, 50, None, None)],
        'sheets': [('input', 'GA 图', '', M, 5, -28, -20, -28, -21), ('input', '结构详图', '', M, 18, -26, -14, -26, -15), ('input', '接地图', '', E, 15, -20, -4, -18, None),
                   ('input', '基础载荷图', '', M, 19, -16, 3, -12, None), ('input', '暖通计算书', '', H, 13, -10, 6, None, None),
                   ('drawings', '底座', '1# 舱', M, 18, -8, 6, -7, None), ('drawings', '框架', '1# 舱', M, 19, -4, 12, -3, None), ('drawings', '门板', '1# 舱', M, 20, 4, 18, None, None),
                   ('drawings', '底座', '2# 舱', M, 18, 8, 20, None, None), ('drawings', '框架', '2# 舱', M, 19, 14, 26, None, None),
                   ('drawings', '一次图', '', E, 15, -5, 10, -5, None), ('drawings', '二次图', '', E, 16, 2, 22, None, None), ('drawings', '暖通图', '', H, 13, 6, 24, None, None)],
        'approval': [('longlead', 4, 2, 6, 'review')],
        'notes': [('drawings/框架/1# 舱', 19, '等客户确认消防接口位置，框架开孔暂时定不了。', True, -4), ('requisition', 16, '电缆和断路器已询价，等报价回来。', False, -2),
                  ('input/接地图/', 15, '客户改了接地方案，按新方案重画。', False, -9)],
        'replan': [('input/接地图/', -8, '客户接地方案改了一次')],
        'body': [('briefing', 2, '范围：40 尺储能预制舱 2 台，含暖通与消防接口。\n标准：IEC 62933，客户技术规格书 V3。\n交付物：GA 图、结构详图、一次和二次图、暖通计算书、物料清单。\n待澄清：消防接口位置；舱体吊装方式。')],
    },
    # 交期紧：准备阶段拖了，DFMEA 标为不需要，请购清单被组长退回，有等客户返资的卡点。
    'PC-2026-021': {
        'steps': [('briefing', 2, -24, -21, -24, -20), ('dfmea', 3, None, None, None, None), ('cost', 23, -20, -14, -19, -12), ('longlead', 17, -18, -6, -16, None),
                  ('requisition', 16, -2, 6, None, None), ('bom', 24, 8, 16, None, None), ('output', 9, 14, 20, None, None)],
        'sheets': [('input', '一次系统图', '', E, 4, -16, -5, -15, None), ('input', '二次原理图', '', E, 17, -14, 2, -10, None), ('input', 'GA 图', '', M, 7, -15, -9, -15, -9),
                   ('drawings', '一次图', '', E, 4, 0, 10, None, None), ('drawings', '二次图', '', E, 24, 2, 12, None, None), ('drawings', '底座', '', M, 7, -3, 7, -2, None), ('drawings', '框架', '', M, 8, 1, 11, None, None)],
        'approval': [('longlead', 17, 2, 15, 'returned')],
        'skip': [('dfmea', 3, '和去年交付的同型号电力模块设计一致，沿用那一次的 DFMEA。')],
        'notes': [('input/一次系统图/', 4, '等客户返回主变参数，一次系统图定不了稿。', True, -6)],
    },
    # 现场等图：准备阶段做完了，图纸和物料清单逾期，卡点挂了几天。
    'PC-2026-009': {
        'steps': [('briefing', 2, -60, -57, -60, -57), ('dfmea', 3, -57, -50, -57, -51), ('cost', 22, -55, -48, -54, -48), ('longlead', 15, -50, -40, -50, None),
                  ('requisition', 16, -38, -30, -38, -28), ('bom', 17, -14, -6, -10, None), ('output', 21, -6, -2, None, None)],
        'sheets': [('input', 'GA 图', '', M, 5, -48, -40, -48, -41), ('input', '一次系统图', '', E, 15, -48, -38, -47, -38), ('input', '基础载荷图', '', M, 8, -44, -36, -44, -33),
                   ('drawings', '底座', '', M, 5, -34, -24, -34, -25), ('drawings', '框架', '', M, 8, -30, -18, -30, -16), ('drawings', '门板', '', M, 7, -24, -12, -22, -9),
                   ('drawings', '顶盖', '', M, 8, -18, -8, -15, None), ('drawings', '一次图', '', E, 15, -30, -16, -30, -16), ('drawings', '二次图', '', E, 17, -24, -7, -22, None)],
        'approval': [('longlead', 15, 2, 6, 'done')],
        'notes': [('drawings/二次图/', 17, '保护定值单客户还没给，二次图的端子排没法收口。', True, -5), ('bom', 17, '二次图定稿以后一天内出清单。', False, -3)],
        'replan': [('drawings/顶盖/', -12, '顶盖开孔等暖通确认'), ('drawings/二次图/', -12, '等保护定值单')],
    },
    # 接近收尾：只剩输出资料。
    'PC-2026-036': {
        'steps': [('briefing', 2, -70, -67, -70, -67), ('dfmea', 3, -66, -60, -66, -60), ('cost', 22, -64, -58, -64, -59), ('longlead', 6, -60, -50, -60, None),
                  ('requisition', 16, -48, -40, -48, -41), ('bom', 4, -20, -10, -19, -11), ('output', 21, -8, 4, -6, None)],
        'sheets': [('input', 'GA 图', '', M, 5, -58, -50, -58, -50), ('input', '一次系统图', '', E, 6, -58, -48, -57, -49),
                   ('drawings', '底座', '', M, 5, -46, -36, -46, -37), ('drawings', '框架', '', M, 18, -42, -30, -42, -30), ('drawings', '门板', '', M, 19, -36, -24, -35, -25),
                   ('drawings', '一次图', '', E, 6, -44, -30, -44, -31), ('drawings', '二次图', '', E, 16, -38, -22, -38, -20)],
        'approval': [('longlead', 6, 2, 15, 'done')],
    },
    # 排好了还没开始：人和日期都有，都是待开始；请购清单已经提交，等组长校对。
    'PC-2026-025': {
        'steps': [('briefing', 3, 2, 5, None, None), ('dfmea', 3, 5, 12, None, None), ('cost', 23, 6, 14, None, None), ('longlead', 20, -3, 16, -3, None),
                  ('requisition', 16, 30, 40, None, None), ('bom', 24, 60, 72, None, None), ('output', 21, 78, 90, None, None)],
        'sheets': [('input', 'GA 图', '', M, 18, 10, 20, None, None), ('input', '接地图', '', E, 24, 12, 24, None, None), ('input', '暖通计算书', '', H, 14, 12, 26, None, None)],
        'approval': [('longlead', 20, 3, 18, 'check')],
    },
    # 刚启动：交底在写，后面的步骤有的还没指定负责人、有的还没排期。
    'PC-2026-038': {
        'steps': [('briefing', 3, -3, 4, -2, None), ('dfmea', 3, 4, 12, None, None), ('cost', 22, None, None, None, None), ('longlead', 19, 6, 20, None, None), ('bom', None, 50, 62, None, None)],
        'sheets': [('input', 'GA 图', '', M, 25, 8, 18, None, None), ('input', '一次系统图', '', E, None, 10, 22, None, None)],
        'body': [('briefing', 3, '范围：光伏箱变 6 台。\n标准：IEC 62271-202。\n待澄清：低压侧出线方式；防护等级是 IP54 还是 IP55。')],
    },
    # 暖通方案在比选：请购清单已过组长校对，等王总审核。
    'PC-2026-041': {
        'steps': [('briefing', 2, -18, -15, -18, -15), ('dfmea', 12, -14, -6, -13, None), ('cost', 22, -12, -5, -12, -6), ('longlead', 16, -10, 2, -9, None)],
        'sheets': [('input', 'GA 图', '', M, 20, -8, 4, -6, None), ('input', '暖通计算书', '', H, 26, -8, 1, -7, None)],
        'approval': [('longlead', 16, 2, 1, 'review')],
        'notes': [('dfmea', 12, '两个暖通方案的失效模式都要过一遍，周五评审。', False, -1)],
    },
    # 标准流程以外加了一步「客户技术澄清」（自定义流程），进行中。
    'PC-2026-040': {
        'custom': True,
        'steps': [('briefing', 2, -20, -17, -20, -17), ('客户技术澄清', 10, -17, -10, -16, -11), ('dfmea', 3, -12, -5, -11, -5), ('cost', 23, -10, -3, -9, None), ('longlead', 6, -8, 6, -6, None),
                  ('requisition', 16, 8, 16, None, None), ('bom', 4, 26, 36, None, None), ('output', 21, 36, 44, None, None)],
        'sheets': [('input', 'GA 图', '', M, 7, -6, 3, -5, None), ('input', '一次系统图', '', E, 6, -6, 5, -4, None),
                   ('drawings', '底座', '', M, 7, 6, 18, None, None), ('drawings', '框架', '', M, 8, 10, 22, None, None), ('drawings', '一次图', '', E, 6, 8, 20, None, None)],
    },
    # 自带的三个演示项目：让张三（成员）和袁组长（组长）各有几张自己的卡片。
    'PRJ-2026-001': {
        'steps': [('briefing', 2, -12, -9, -12, -9), ('dfmea', 3, -9, -2, -8, None), ('cost', 4, -8, 2, -6, None), ('longlead', 4, 0, 12, None, None), ('requisition', 6, 14, 22, None, None)],
        'sheets': [('input', '一次系统图', '', E, 4, -6, -1, -5, None), ('input', 'GA 图', '', M, 5, -6, 4, -4, None)],
    },
    'PRJ-2026-002': {
        'steps': [('briefing', 2, -5, -2, -5, -3), ('dfmea', 3, 0, 6, None, None), ('cost', 4, 1, 9, None, None), ('longlead', 6, 3, 15, None, None)],
    },
}


# 里程碑：（名称，离今天几天，说明，到了没有）
MILESTONES = {
    'PC-2026-018': [('客户设计评审', -22, '客户到厂评审提资图。', True), ('长周期物料到货', 9, '断路器和电缆到厂，到货后才能装配。', False),
                    ('工厂验收 FAT', 38, '', False), ('发运', 52, '两台舱一起装船。', False)],
    'PC-2026-021': [('主变参数返资', -3, '客户答应这一天给主变参数。', False), ('首台模块发运', 18, '', False)],
    'PC-2026-009': [('现场交图', -5, '合同交图日期。', False)],
}


def plan_samples(db, project_id, person):
    """按 PLANS 造设计计划的样例：都走后台自己的规则，只把备注的时间往前拨。"""
    owner = person(1)
    for code, plan in PLANS.items():
        pid = project_id[code]
        top = lambda: {c['kind'] or c['title']: c for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL', (pid,))}
        if plan.get('custom'):
            phases = [{**ph, 'steps': [{'id': c['id'], 'title': c['title'], 'weight': c['weight'], 'mode': c['mode'], 'optional': c['optional'], 'guide': c['guide']}
                                       for c in wf.rows(db, 'SELECT * FROM plan_cards WHERE project_id=? AND parent_id IS NULL AND phase=? ORDER BY seq', (pid, ph['key']))]}
                      for ph in wf.plan_flow(db, pid)]
            phases[0]['steps'].insert(1, {'title': '客户技术澄清', 'weight': 10, 'mode': 'plain', 'optional': 0, 'guide': '整理澄清问题清单\n和客户开澄清会\n会议纪要双方确认'})
            phases[0]['steps'][-1]['weight'] -= 10
            base = db.execute('SELECT updated_at FROM plan_flows WHERE project_id=?', (pid,)).fetchone()[0]
            wf.plan_flow_save(db, owner, pid, {'phases': phases, 'base': base})
        replans = {key: (due0, reason) for key, due0, reason in plan.get('replan', [])}
        cards = {}

        def run(key, card_id, who, start, due, begun, ended):
            due0, reason = replans.get(key, (None, ''))
            change = {'start_at': day(start) if start is not None else '', 'due_at': day(due0 if due0 is not None else due) if due is not None else ''}
            if who is not None:
                change['owner_id'] = who
            wf.plan_update(db, owner, card_id, change)
            actor = person(who) if who is not None else owner
            if begun is not None:
                wf.plan_action(db, actor, card_id, {'action': 'start', 'on': day(begun)})
            if due0 is not None:
                wf.plan_update(db, actor, card_id, {'due_at': day(due), 'reason': reason})
            if ended is not None:
                wf.plan_action(db, actor, card_id, {'action': 'done', 'on': day(ended)})
            cards[key] = card_id

        approvals = {row[0]: row for row in plan.get('approval', [])}
        for kind, who, start, due, begun, ended in plan.get('steps', []):
            card = top()[kind]
            # 要审批的步骤不能直接点开始和完成：实际日期由提交和审核通过带出来。
            run(kind, card['id'], who, start, due, None if kind in approvals else begun, ended)
        for parent, title, unit, discipline, who, start, due, begun, ended in plan.get('sheets', []):
            made = wf.plan_add(db, owner, {'parent_id': top()[parent]['id'], 'titles': [title], 'unit': unit, 'discipline': discipline})
            run(f'{parent}/{title}/{unit}', made['ids'][0], who, start, due, begun, ended)
        for kind, sender, checker, reviewer, stage in approvals.values():
            card_id = cards[kind]
            wf.plan_file_add(db, person(sender), card_id, '长周期物料请购清单.xlsx', b'PK sample requisition list')
            wf.plan_action(db, person(sender), card_id, {'action': 'submit', 'checker_id': checker, 'reviewer_id': reviewer})
            if stage == 'returned':
                wf.plan_action(db, person(checker), card_id, {'action': 'return', 'note': '断路器的型号和技术协议不一致，请核对后重新提交。'})
            if stage in ('review', 'done'):
                wf.plan_action(db, person(checker), card_id, {'action': 'check'})
            if stage == 'done':
                wf.plan_action(db, person(reviewer), card_id, {'action': 'approve'})
        for kind, who, reason in plan.get('skip', []):
            wf.plan_action(db, person(who), top()[kind]['id'], {'action': 'skip', 'note': reason})
        for kind, who, body in plan.get('body', []):
            wf.plan_body(db, person(who), cards[kind], {'body': body, 'base': ''})
        for key, who, body, blocker, ago in plan.get('notes', []):
            note = wf.plan_note_add(db, person(who), cards[key], {'body': body, 'blocker': blocker})
            db.execute('UPDATE plan_notes SET created_at=? WHERE id=?', (stamp(ago, 15), note['id']))
    # 第五十七版：里程碑——项目里不是任务的日子（客户评审、到货、发运），甘特图、表格和概览上都标出来。
    for code, items in MILESTONES.items():
        for title, offset, note, reached in items:
            made = wf.plan_milestone_save(db, owner, {'title': title, 'due_at': day(offset), 'note': note, 'done': reached}, project_id=project_id[code])
            if reached:
                db.execute('UPDATE plan_milestones SET done_at=? WHERE id=?', (stamp(offset, 16), made['id']))
    # 记录里的时间跟着事情走：排期记在计划开始前一周，改期记在原定完成那天。
    for row in db.execute("SELECT e.id,e.action,e.detail,c.start_at,c.due_at FROM plan_events e JOIN plan_cards c ON c.id=e.card_id WHERE e.action IN ('update','replan')").fetchall():
        if row['action'] == 'replan':
            found = wf.re.search(r'至 (\d{4}-\d{2}-\d{2}) 改为', row['detail'])
            when = found[1] if found else None
        else:
            base = row['start_at'] or row['due_at']
            when = (datetime.fromisoformat(base) - timedelta(days=7)).date().isoformat() if base else None
        if when and when < day(0):
            db.execute('UPDATE plan_events SET created_at=? WHERE id=?', (when + 'T10:00:00', row['id']))
    # 记录里的时间跟着实际日期走：开始、完成的那一条记在当天下午。
    for row in db.execute("SELECT id,detail FROM plan_events WHERE action IN ('start','done')").fetchall():
        found = wf.re.search(r'（(\d{4}-\d{2}-\d{2})）', row['detail'])
        if found:
            db.execute('UPDATE plan_events SET created_at=? WHERE id=?', (found[1] + 'T16:30:00', row['id']))


def rebalance(db):
    """第五十八版：一个人通常同时在两三个项目里，样例里不能一个人挂五六个项目。

    算每个人手上「还没做完的事」分布在几个进行中的项目里：步骤（叶子卡片）和手工派的任务都算。
    成员和组长超过 3 个时，把他在事情最少的那几个项目里的活交给同组里项目还少的人（先找已经在这个项目里的）。
    名下有没盖完章图纸的项目不动（图纸的设计人换不了）；林新、唐工是专门用来看「内容很少」的样例，不参与。
    """
    from collections import defaultdict
    keep_out = {27, 28}
    cap = {'member': 3, 'lead': 3}
    people = {r['id']: dict(r) for r in wf.rows(db, "SELECT * FROM members WHERE active=1 AND role IN ('member','lead')")}

    def load():
        work = defaultdict(lambda: defaultdict(list))
        for c in wf.rows(db, "SELECT c.id,c.project_id,c.owner_id FROM plan_cards c JOIN projects p ON p.id=c.project_id WHERE p.status='active' AND c.status IN ('todo','active') "
                            "AND c.owner_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM plan_cards k WHERE k.parent_id=c.id)"):
            work[c['owner_id']][c['project_id']].append(('card', c['id']))
        for t in wf.rows(db, "SELECT t.id,t.project_id,t.assignee_id FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.status='active' AND t.status<>'done' AND t.auto=0 AND t.assignee_id IS NOT NULL"):
            work[t['assignee_id']][t['project_id']].append(('task', t['id']))
        fixed = defaultdict(set)
        for r in db.execute("SELECT author_id,project_id FROM drawings WHERE status<>'stamped' UNION SELECT author_id,project_id FROM drawing_sets WHERE status<>'stamped'").fetchall():
            fixed[r[0]].add(r[1])
        for r in db.execute("SELECT t.assignee_id,t.project_id FROM tasks t WHERE EXISTS (SELECT 1 FROM drawings d WHERE d.task_id=t.id) OR EXISTS (SELECT 1 FROM drawing_sets s WHERE s.task_id=t.id)").fetchall():
            fixed[r[0]].add(r[1])
        return work, fixed

    for _ in range(60):
        work, fixed = load()
        over = [(pid, len(work[pid]) - cap[people[pid]['role']]) for pid in people if pid not in keep_out and len(work[pid]) > cap[people[pid]['role']]]
        if not over:
            break
        moved = False
        for who, extra in sorted(over, key=lambda x: -x[1]):
            projects = sorted((p for p in work[who] if p not in fixed[who]), key=lambda p: len(work[who][p]))
            for project in projects[:extra]:
                team = people[who]['team']
                pool = [m for m in people.values() if m['id'] not in keep_out and m['id'] != who and m['team'] == team and m['role'] == 'member'
                        and (project in work[m['id']] or len(work[m['id']]) < 3)]
                if not pool:
                    continue
                pool.sort(key=lambda m: (project not in work[m['id']], len(work[m['id']]), m['id']))
                to = pool[0]['id']
                for kind, item in work[who][project]:
                    if kind == 'card':
                        db.execute('UPDATE plan_cards SET owner_id=? WHERE id=?', (to, item))
                        wf.plan_task_sync(db, None, item)
                    else:
                        db.execute('UPDATE tasks SET assignee_id=?,received_at=NULL WHERE id=?', (to, item))
                moved = True
                break
            if moved:
                break
        if not moved:
            break


def build(path):
    path = Path(path)
    wf.initialize(path, True)
    with wf.database(path, write=True) as db:
        if db.execute("SELECT 1 FROM meta WHERE key='playground'").fetchone():
            return 'already built'
        person = lambda i: wf.one(db, 'members', i)
        owner = person(1)

        # ---- 人：加到 26 人，补齐上下级，这样跨组派发、可搜索的下拉、组织架构都有内容 ----
        password = wf.password_hash(wf.DEMO_PASSWORD)
        db.executemany('INSERT INTO members(id,username,name,role,team,manager_id,password_hash,discipline) VALUES (?,?,?,?,?,?,?,?)',
                       [(*p, password, wf.team_discipline(p[4])) for p in PEOPLE])
        for member_id, manager_id in MANAGERS.items():
            db.execute('UPDATE members SET manager_id=? WHERE id=?', (manager_id, member_id))
        owner = person(1)

        # ---- 项目 ----
        project_id = {r['code']: r['id'] for r in db.execute('SELECT id,code FROM projects')}
        for code, name, description, due, status, reviewer, stamper, co_reviewers, co_approvers in PROJECTS:
            data = {'code': code, 'name': name, 'description': description, 'status': 'active', 'due_at': day(due),
                    'reviewer_id': reviewer, 'approver_id': 1, 'stamper_id': stamper,
                    'co_reviewers': co_reviewers, 'co_approvers': co_approvers}
            wf.save_project(db, owner, data)
            project_id[code] = db.execute('SELECT id FROM projects WHERE code=?', (code,)).fetchone()[0]
        db.execute("UPDATE projects SET due_at=? WHERE code='PRJ-2026-001'", (day(12),))
        db.execute("UPDATE projects SET due_at=? WHERE code='PRJ-2026-002'", (day(-2),))
        for code, key in COVERS.items():
            wf.set_project_cover(db, owner, db.execute('SELECT id FROM projects WHERE code=?', (code,)).fetchone()['id'], {'gallery': key})

        # ---- 任务与子任务：一级任务由超级管理员派给组长，子任务由组长派给自己组里的人 ----
        task_id = {}
        def settle(tid, status, received, assignee):
            if received:
                wf.delivery_action(db, person(assignee), 'tasks', tid, 'receive', {})
            if status == 'done':
                wf.update_task(db, person(assignee), tid, {'status': 'done'})
        for code, items in TASKS.items():
            pid = project_id[code]
            for title, assignee, due, status, received, kids in items:
                first = 'pending' if status == 'pending' else 'progress'
                tid = wf.create_tasks(db, owner, {'project_id': pid, 'parent_id': None, 'status': first, 'assignee_ids': [assignee],
                                                 'title': title, 'description': '按合同技术协议出图，有变更在任务里备注。', 'due_at': day(due)})['ids'][0]
                task_id[(code, title)] = tid
                for kid_title, kid_assignee, kid_due, kid_status, kid_received in kids:
                    kid_first = 'pending' if kid_status == 'pending' else 'progress'
                    made = wf.create_tasks(db, person(assignee), {'project_id': pid, 'parent_id': tid, 'status': kid_first, 'assignee_ids': [kid_assignee],
                                                                  'title': kid_title, 'description': '', 'due_at': day(min(kid_due, due))})
                    if not made['ids']:
                        raise SystemExit(f'样例子任务「{kid_title}」跨组了：{assignee} 不能直接派给 {kid_assignee}')
                    kid = made['ids'][0]
                    task_id[(code, kid_title)] = kid
                    settle(kid, kid_status, kid_received, kid_assignee)
                settle(tid, status, received, assignee)

        # ---- 跨组派发申请：待审批、已同意、已退回各有几条 ----
        for code, requester, title, assignee, due, outcome in REQUESTS:
            result = wf.create_tasks(db, person(requester), {'project_id': project_id[code], 'parent_id': None, 'status': 'progress', 'assignee_ids': [assignee],
                                                           'title': title, 'description': '跨组配合，请安排。', 'due_at': day(due)})
            for request_id in result['request_ids']:
                request = wf.one(db, 'dispatch_requests', request_id)
                if outcome == 'approve':
                    wf.decide_dispatch(db, person(request['approver_id']), request_id, {'decision': 'approve', 'note': ''})
                elif outcome == 'reject':
                    wf.decide_dispatch(db, person(request['approver_id']), request_id, {'decision': 'reject', 'note': '本周人手已排满，请改到下周或换人。'})

        # ---- 个人任务 ----
        for owner_id, title, due, status in PERSONAL:
            pid = wf.save_personal_task(db, person(owner_id), {'title': title, 'description': '', 'due_at': day(due)})
            if status == 'done':
                wf.save_personal_task(db, person(owner_id), {'status': 'done'}, pid)

        # ---- 单张图纸：建图、上传、按环节一步步审签 ----
        def advance_sheet(drawing_id, target):
            order = ['checking', 'reviewing', 'approving', 'awaiting_stamp']
            while True:
                d = wf.one(db, 'drawings', drawing_id)
                if d['status'] == target or d['status'] not in order[:3]:
                    return
                if target == 'returned' and d['status'] == 'reviewing':
                    wf.decide_drawing(db, person(d['reviewer_id']), drawing_id, {'decision': 'return', 'note': '开孔尺寸与结构总图不一致，请核对后重新提交。', 'version': d['version'], 'stage': 'reviewing'})
                    return
                view = wf.view_drawing(db, owner, drawing_id)
                signers = view.get('pending_assignees') or [view['current_assignee_id']]
                for signer in signers:
                    wf.decide_drawing(db, person(signer), drawing_id, {'decision': 'approve', 'note': '', 'version': d['version'], 'stage': d['status']})
        def seal(drawing_id):
            t = wf.now()
            db.execute("UPDATE drawings SET status='stamped',stamp_reference=?,stamp_provider='样例',stamped_pdf=(SELECT contents FROM drawing_versions WHERE drawing_id=drawings.id AND version=drawings.version),stamp_page=0,updated_at=? WHERE id=?",
                       (f'SAMPLE-{drawing_id:04d}', t, drawing_id))
            d = wf.one(db, 'drawings', drawing_id)
            wf.drawing_event(db, drawing_id, d['version'], d['stamper_id'], 'stamped', '样例数据：已盖章')
            wf.complete_sealed_task(db, d['task_id'])
        sheet_id = {}
        for code, author, number, title, checker, target, task_title, waited in SHEETS:
            pid = project_id[code]
            data = {'project_id': pid, 'code': number, 'title': title, 'description': '', 'checker_id': checker}
            if task_title:
                data['task_id'] = task_id[(code, task_title)]
            drawing_id = wf.create_drawing(db, person(author), data)
            sheet_id[number] = drawing_id
            if target != 'draft':
                wf.submit_drawing(db, person(author), drawing_id, f'{number}.pdf', sheet_pdf(number, 'Sample sheet'), '首次提交。')
                advance_sheet(drawing_id, 'awaiting_stamp' if target == 'stamped' else target)
                if target == 'stamped':
                    seal(drawing_id)
            if waited:
                moment = stamp(-waited)
                db.execute('UPDATE drawing_events SET created_at=? WHERE drawing_id=?', (moment, drawing_id))
                db.execute('UPDATE drawings SET updated_at=? WHERE id=?', (moment, drawing_id))

        # ---- 图纸包：登记清单、逐个上传、整包送审，再整包审签 ----
        for code, author, name, checker, files, target, task_title, waited in PACKAGES:
            pid, user = project_id[code], person(author)
            contents = {filename: sheet_pdf(filename.split(' ')[0], 'Sample sheet') for filename, _ in files}
            plan = wf.prepare_folder(db, user, {'project_id': pid, 'root': name, 'checker_id': checker, 'task_id': task_id[(code, task_title)],
                                               'files': [{'name': filename, 'folder': folder, 'size': len(contents[filename])} for filename, folder in files]})
            for filename, folder in files:
                outcome = wf.batch_upload(db, user, pid, filename, contents[filename], '', folder, {'checker_id': checker}, name, plan['token'])
                row = db.execute('SELECT received FROM folder_uploads WHERE set_id=?', (plan['set_id'],)).fetchone()
                received = wf.json.loads(row[0])
                received[f'{wf.clean_folder(folder)}/{wf.clean_upload_name(filename)}'] = outcome['drawing_id']
                db.execute('UPDATE folder_uploads SET received=? WHERE set_id=?', (wf.json.dumps(received), plan['set_id']))
            set_id = plan['set_id']
            if target != 'draft':
                wf.submit_set(db, user, set_id, '整包送审。', plan['token'])
                order = ['checking', 'reviewing', 'approving', 'awaiting_stamp']
                while True:
                    s = wf.one(db, 'drawing_sets', set_id)
                    if s['status'] == target or s['status'] not in order[:3]:
                        break
                    detail = wf.set_detail(db, owner, set_id)['set']
                    signers = detail.get('pending_assignees') or [detail['current_assignee_id']]
                    # 会签只签一半，留一个「已签 1/2」的样例。
                    if s['status'] == 'reviewing' and target == 'reviewing' and len(signers) > 1:
                        wf.decide_set(db, person(signers[-1]), set_id, {'decision': 'approve', 'note': '', 'stage': 'reviewing', 'revision': s['revision']})
                        break
                    for signer in signers:
                        s = wf.one(db, 'drawing_sets', set_id)
                        wf.decide_set(db, person(signer), set_id, {'decision': 'approve', 'note': '', 'stage': s['status'], 'revision': s['revision']})
            if waited:
                moment = stamp(-waited)
                db.execute('UPDATE set_events SET created_at=? WHERE set_id=?', (moment, set_id))
                db.execute('UPDATE drawing_sets SET updated_at=? WHERE id=?', (moment, set_id))
                db.execute('UPDATE drawing_events SET created_at=? WHERE drawing_id IN (SELECT id FROM drawings WHERE set_id=?)', (moment, set_id))

        # ---- 设计计划 ----
        plan_samples(db, project_id, person)

        # ---- 收尾：PDF 样张本身就是 PDF，直接可以预览；派发时间往前拨，甘特图才有长短；归档项目关掉 ----
        db.execute("UPDATE drawing_versions SET pdf=contents,pdf_state='ready',pdf_pages=1 WHERE filename LIKE '%.pdf' AND pdf_state<>'ready'")
        for row in db.execute('SELECT id,due_at FROM tasks WHERE id>9').fetchall():
            # 派发时间不能排到今天之后：截止日期还远的任务，按编号错开在最近两周里。
            start = min(datetime.fromisoformat(row['due_at']) - timedelta(days=10 + row['id'] % 16),
                        datetime.now() - timedelta(days=row['id'] % 13, hours=1 + row['id'] % 7))
            db.execute('UPDATE tasks SET created_at=? WHERE id=?', (start.isoformat(timespec='seconds'), row['id']))
        db.execute("UPDATE tasks SET received_at=created_at WHERE received_at IS NOT NULL")
        # 已完成的任务：把完成时间拨到截止日期前后，这样「每周完成」的图有起伏，不会全挤在今天。
        latest = datetime.now() - timedelta(hours=2)
        for row in db.execute("SELECT id,due_at FROM tasks WHERE id>9 AND status='done'").fetchall():
            done = min(datetime.fromisoformat(row['due_at'][:10]) + timedelta(days=row['id'] % 4 - 2, hours=15), latest)
            db.execute('UPDATE tasks SET updated_at=? WHERE id=?', (done.isoformat(timespec='seconds'), row['id']))
        db.execute("UPDATE projects SET status='closed' WHERE code IN ('PC-2025-044','PC-2025-039')")
        # 任务类型：按名称里的词归到五类里的一类，认不出来的留空（未分类）；子任务没有自己的词就跟上级任务走。
        words = (('output', ('竣工', '交付', '出厂', '发货', '归档', '输出')), ('bill_of_materials', ('清单', 'BOM', '物料', '点表')),
                 ('purchase_requisition', ('采购', '选型', '询价', '订货')), ('input', ('确认', '核对', '条件', '输入', '校核', '复核', '周会', '方案')),
                 ('drawing', ('图', '布置', '设计')))
        for row in db.execute('SELECT id,parent_id,title FROM tasks ORDER BY id').fetchall():
            kind = next((key for key, keys in words if any(w in row['title'] for w in keys)), '')
            if not kind and row['parent_id']:
                kind = db.execute('SELECT task_type FROM tasks WHERE id=?', (row['parent_id'],)).fetchone()[0]
            db.execute('UPDATE tasks SET task_type=? WHERE id=?', (kind, row['id']))
        # 排了负责人和日期、还没做完的步骤，各有一条任务（和正式使用时一样）。
        wf.plan_tasks_backfill(db, again=True)
        rebalance(db)
        db.execute("INSERT INTO meta VALUES ('playground','1')")
    counts = {}
    with wf.database(path) as db:
        for table in ('members', 'projects', 'tasks', 'dispatch_requests', 'personal_tasks', 'drawings', 'drawing_sets', 'plan_cards', 'plan_notes'):
            counts[table] = db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]
    return counts


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('usage: python playground.py <database file>')
    print(build(sys.argv[1]))
