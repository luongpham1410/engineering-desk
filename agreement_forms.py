"""协议录入的表单定义。

工作簿里 15 种协议共用「首页填写」这一张表，格子是横排的：
A 列放标题、C 列是值。这里把这些格子翻译成带标签、单位和必填标记的字段，
前端只认这份定义渲染表单，不再直接画 Excel 网格。

要加新协议：在 agreements.SHEETS 里加一行，再在下面补一段 FORMS。
字段的 cell 就是「首页填写」里的格子坐标，type 支持 text / number / select。
"""

PROJECT_FIELDS = [
    {'cell': 'C2', 'label': '项目名称', 'required': True, 'span': 2, 'placeholder': '填写在协议抬头的项目名'},
    {'cell': 'C3', 'label': 'WBS 编号', 'span': 1, 'placeholder': '如 WBS-2026-001'},
]

PANEL_COLORS = {'cell': 'C9', 'label': '净化板颜色', 'required': True, 'placeholder': '如 RAL9010'}
PANEL_WIDTH = {'cell': 'C23', 'label': '板宽', 'type': 'number', 'unit': 'mm', 'default': 1150}

NAMES = ['墙面', '支撑墙', '吊顶']


def _panel(kind, title, color_cell, width_cell, first, last, cols, area_cell, total_cell, note=''):
    """净化板订货的四种规格共用一套版式，只有列和行不同。"""
    name_col, height_col, qty_col, memo_col = cols
    return {
        'kind': kind,
        'title': title,
        'note': note or '填高度和张数，面积按板宽自动算；空行留白即可。',
        'groups': [
            {'title': '项目信息', 'fields': PROJECT_FIELDS},
            {'title': '订货参数', 'fields': [
                {**PANEL_COLORS, 'cell': color_cell},
                {**PANEL_WIDTH, 'cell': width_cell},
            ]},
        ],
        'tables': [{
            'title': '订货明细',
            'first': first, 'last': last,
            'columns': [
                {'cell': name_col, 'label': '名称', 'type': 'select', 'options': NAMES, 'width': 96},
                {'cell': height_col, 'label': '高度', 'type': 'number', 'unit': 'mm'},
                {'cell': qty_col, 'label': '张数', 'type': 'number'},
                {'cell': memo_col, 'label': '备注', 'width': 150},
            ],
            'computed': [{'cell': area_cell, 'label': '面积', 'unit': '㎡'}],
            'total': {'cell': total_cell, 'label': '订货面积合计', 'unit': '㎡'},
        }],
    }


def _construction(kind, title, color_cell, first, last, total_cell):
    return {
        'kind': kind,
        'title': title,
        'note': '按名称、高度、长度填明细，面积按展开宽度自动计算。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '施工参数', 'fields': [{**PANEL_COLORS, 'cell': color_cell}]}],
        'tables': [{
            'title': '施工明细',
            'first': first, 'last': last,
            'columns': [
                {'cell': 'T', 'label': '名称', 'type': 'select', 'options': NAMES, 'width': 96},
                {'cell': 'U', 'label': '高度', 'type': 'number', 'unit': 'mm'},
                {'cell': 'W', 'label': '长度', 'type': 'number', 'unit': 'm'},
                {'cell': 'Z', 'label': '备注', 'width': 140},
            ],
            'computed': [{'cell': 'X', 'label': '面积', 'unit': '㎡'}],
            'total': {'cell': total_cell, 'label': '施工面积合计', 'unit': '㎡'},
        }],
    }


FORMS = {
    '01净化板订货': _panel('01净化板订货', '100mm 普通净化板订货', 'C9', 'C23',
                      12, 20, ('B', 'C', 'E', 'H'), 'F', 'F22'),
    '02净化板订货-UL': _panel('02净化板订货-UL', '100mm UL 净化板订货', 'L9', 'L23',
                          12, 20, ('K', 'L', 'N', 'Q'), 'O', 'O22'),
    '01净化板订货-50mm': _panel('01净化板订货-50mm', '50mm 普通净化板订货', 'C30', 'C44',
                            33, 41, ('B', 'C', 'E', 'H'), 'F', 'F43'),
    '01净化板订货-BBMG': _panel('01净化板订货-BBMG', '50mm BBMG 净化板订货', 'L30', 'L44',
                            33, 41, ('K', 'L', 'N', 'Q'), 'O', 'O43'),
    '03净化板施工': {
        'kind': '03净化板施工',
        'title': '净化板施工',
        'note': '100mm 与 50mm 两段分别填写；施工面积按展开宽度自动算。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '施工参数', 'fields': [
                       {'cell': 'C9', 'label': '100mm 净化板颜色', 'placeholder': '如 RAL9010'},
                       {'cell': 'L9', 'label': '50mm 净化板颜色', 'placeholder': '如 RAL9010'},
                   ]}],
        'tables': [
            {**_construction('', '', 'C9', 12, 20, 'X21')['tables'][0], 'title': '100mm 施工明细'},
            {**_construction('', '', 'L9', 33, 41, 'X42')['tables'][0], 'title': '50mm 施工明细'},
        ],
    },
    '05防静电地板施工': {
        'kind': '05防静电地板施工',
        'title': '防静电地板施工',
        'note': '填施工面积，可附现场图；导出时附图会单独成页。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'F53', 'label': '物料号', 'span': 2},
                       {'cell': 'F54', 'label': '物料描述', 'span': 2},
                       {'cell': 'F55', 'label': '施工面积', 'type': 'number', 'unit': '㎡', 'required': True},
                   ]}],
        'files': True,
        'tables': [],
    },
    '06防火门订货': {
        'kind': '06防火门订货',
        'title': '防火门订货',
        'note': '门板颜色、类型和三个尺寸都要与现场核对后再下单。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'S53', 'label': '物料号', 'span': 2},
                       {'cell': 'S54', 'label': '物料描述', 'span': 2},
                       {'cell': 'S55', 'label': '运行最低温度', 'type': 'number', 'unit': '℃'},
                   ]}],
        'tables': [{
            'title': '规格及数量明细',
            'first': 58, 'last': 63,
            'columns': [
                {'cell': 'O', 'label': '门板颜色', 'width': 90},
                {'cell': 'P', 'label': '门板类型', 'type': 'select', 'width': 175,
                 'options': ['户内单开门(门轴在右)', '户内单开门(门轴在左)', '户内双开门(左右等宽)',
                             '户外单开门(门轴在右)', '户外对开门(左右等宽)', '户内子母门']},
                {'cell': 'Q', 'label': '门框内部净尺寸 A 宽×高', 'unit': 'mm', 'width': 125},
                {'cell': 'S', 'label': '门框外部成形尺寸 B 宽×高', 'unit': 'mm', 'width': 125},
                {'cell': 'T', 'label': '墙体洞口预留尺寸 C 宽×高', 'unit': 'mm', 'width': 125},
                {'cell': 'U', 'label': '数量', 'type': 'number', 'width': 60},
                {'cell': 'V', 'label': '备注', 'width': 85},
            ],
            'computed': [],
        }],
    },
    '07硅酸铝防火棉订货': {
        'kind': '07硅酸铝防火棉订货',
        'title': '硅酸铝防火棉订货',
        'note': '按位置填面积和厚度，用量合计自动汇总。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'F69', 'label': '物料号', 'span': 2},
                       {'cell': 'F70', 'label': '物料描述', 'span': 2},
                       {'cell': 'F71', 'label': '数量', 'type': 'number', 'unit': '套'},
                   ]}],
        'tables': [{
            'title': '硅酸铝棉用量',
            'first': 75, 'last': 83,
            'columns': [
                {'cell': 'C', 'label': '位置', 'width': 130},
                {'cell': 'E', 'label': '面积', 'type': 'number', 'unit': '㎡'},
                {'cell': 'H', 'label': '厚度', 'type': 'number', 'unit': 'mm'},
                {'cell': 'J', 'label': '施工节点', 'width': 210},
            ],
            'computed': [],
            'total': {'cell': 'F84', 'label': '用量面积合计', 'unit': '㎡'},
        }],
    },
    '08硅酸铝防火棉施工': {
        'kind': '08硅酸铝防火棉施工',
        'title': '硅酸铝防火棉施工',
        'note': '按位置填面积和厚度，用量合计自动汇总。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'S69', 'label': '物料号', 'span': 2},
                       {'cell': 'S70', 'label': '物料描述', 'span': 2},
                       {'cell': 'S71', 'label': '数量', 'type': 'number', 'unit': '套'},
                   ]}],
        'tables': [{
            'title': '硅酸铝棉用量',
            'first': 75, 'last': 83,
            'columns': [
                {'cell': 'P', 'label': '位置', 'width': 130},
                {'cell': 'R', 'label': '面积', 'type': 'number', 'unit': '㎡'},
                {'cell': 'U', 'label': '厚度', 'type': 'number', 'unit': 'mm'},
                {'cell': 'W', 'label': '施工节点', 'width': 210},
            ],
            'computed': [],
            'total': {'cell': 'S84', 'label': '用量面积合计', 'unit': '㎡'},
        }],
    },
    '11钢格栅订货': {
        'kind': '11钢格栅订货',
        'title': '钢格栅订货',
        'note': '环境参数会写进协议正文，按项目实际使用环境填写。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'F92', 'label': '物料号', 'span': 2},
                       {'cell': 'F93', 'label': '物料描述', 'span': 2},
                   ]},
                   {'title': '环境参数', 'fields': [
                       {'cell': 'I95', 'label': '极端户外最低气温', 'placeholder': '如 -35℃'},
                       {'cell': 'I96', 'label': '环境腐蚀等级', 'placeholder': '如 Ⅴ级'},
                       {'cell': 'I97', 'label': '材质', 'placeholder': '如 Q235B'},
                   ], 'columns': 3}],
        'tables': [{
            'title': '规格及数量明细',
            'first': 100, 'last': 110,
            'columns': [
                {'cell': 'B', 'label': '名称', 'type': 'select', 'options': ['踏板', '平台'], 'width': 90},
                {'cell': 'C', 'label': 'L', 'type': 'number', 'unit': 'mm'},
                {'cell': 'E', 'label': 'W', 'type': 'number', 'unit': 'mm'},
                {'cell': 'H', 'label': '数量', 'type': 'number'},
                {'cell': 'J', 'label': '备注', 'width': 180},
            ],
            'computed': [],
        }],
    },
    '15吊具订货': {
        'kind': '15吊具订货',
        'title': '吊具订货',
        'note': '吊具明细与舱体信息都要填，重量和重心用于吊装方案。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'S92', 'label': '物料号', 'span': 2},
                       {'cell': 'S93', 'label': '物料描述', 'span': 2},
                       {'cell': 'S94', 'label': '吊装最低温度', 'type': 'number', 'unit': '℃'},
                   ]},
                   {'title': '环境参数', 'fields': [
                       {'cell': 'V96', 'label': '极端户外最低气温', 'placeholder': '如 -35℃'},
                       {'cell': 'V97', 'label': '环境腐蚀等级', 'placeholder': '如 Ⅴ级'},
                       {'cell': 'V98', 'label': '材质', 'placeholder': '如 Q235B'},
                   ], 'columns': 3}],
        'tables': [
            {'title': '吊具明细', 'first': 101, 'last': 109,
             'columns': [
                 {'cell': 'O', 'label': '产品名称', 'width': 120},
                 {'cell': 'Q', 'label': '规格', 'width': 160},
                 {'cell': 'T', 'label': '数量', 'type': 'number', 'width': 80},
                 {'cell': 'W', 'label': '备注', 'width': 160},
             ], 'computed': []},
            {'title': '舱体信息', 'first': 112, 'last': 120,
             'columns': [
                 {'cell': 'P', 'label': '舱体编号', 'width': 120},
                 {'cell': 'R', 'label': '舱体节数', 'width': 110},
                 {'cell': 'T', 'label': '外形尺寸（长×宽×高）', 'unit': 'mm', 'width': 180},
                 {'cell': 'V', 'label': '重量', 'unit': 't', 'width': 90},
                 {'cell': 'X', 'label': '重心位置', 'width': 120},
             ], 'computed': []},
        ],
    },
    '16集装箱订货': {
        'kind': '16集装箱订货',
        'title': '集装箱订货',
        'note': '内外尺寸和数量按舱体填；环境参数会写进协议正文。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'F130', 'label': '物料号', 'span': 2},
                       {'cell': 'F131', 'label': '物料描述', 'span': 2},
                       {'cell': 'F132', 'label': '采购数量', 'type': 'number', 'unit': '套'},
                   ]},
                   {'title': '环境参数', 'fields': [
                       {'cell': 'G145', 'label': '最高温度', 'placeholder': '如 ＋30℃'},
                       {'cell': 'G146', 'label': '最低温度', 'placeholder': '如 ﹣60℃'},
                       {'cell': 'G147', 'label': '平均风速', 'placeholder': '如 45m/s'},
                       {'cell': 'G148', 'label': '污秽等级', 'placeholder': '如 IV'},
                       {'cell': 'G149', 'label': '设计基本地震加速度', 'placeholder': '如 0.25 A0(G)'},
                   ], 'columns': 3}],
        'tables': [{
            'title': '规格及数量明细',
            'first': 135, 'last': 143,
            'columns': [
                {'cell': 'B', 'label': '集装箱类型', 'width': 120},
                {'cell': 'D', 'label': '外尺寸（长*宽*高）', 'width': 150},
                {'cell': 'E', 'label': '内尺寸（长*宽*高）', 'width': 150},
                {'cell': 'G', 'label': '数量', 'type': 'number', 'width': 60},
                {'cell': 'H', 'label': '备注', 'width': 105},
                {'cell': 'J', 'label': '校对签字', 'width': 80},
                {'cell': 'K', 'label': '审核签字', 'width': 80},
            ],
            'computed': [],
        }],
    },
    '17木包装箱订货': {
        'kind': '17木包装箱订货',
        'title': '木包装箱订货',
        'note': '项目特殊要求逐条填「内容要求」，木箱明细按编号填尺寸与承重。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'S130', 'label': '物料号', 'span': 2},
                       {'cell': 'S131', 'label': '物料描述', 'span': 2},
                       {'cell': 'S132', 'label': '采购数量', 'type': 'number', 'unit': '套'},
                   ]}],
        'tables': [
            {'title': '项目特殊要求', 'first': 135, 'last': 144,
             'columns': [
                 {'cell': 'N', 'label': '项目特殊项', 'width': 190},
                 {'cell': 'R', 'label': '内容要求', 'width': 460},
             ], 'computed': []},
            {'title': '规格及数量明细', 'first': 148, 'last': 156,
             'columns': [
                 {'cell': 'O', 'label': '名称', 'width': 110},
                 {'cell': 'P', 'label': '数量', 'type': 'number', 'width': 70},
                 {'cell': 'Q', 'label': '外形 长*宽*高', 'unit': 'cm', 'width': 150},
                 {'cell': 'R', 'label': '内部尺寸 长*宽*高', 'unit': 'cm', 'width': 160},
                 {'cell': 'T', 'label': '物料', 'width': 100},
                 {'cell': 'U', 'label': '承重', 'width': 80},
                 {'cell': 'V', 'label': '备注', 'width': 110},
             ], 'computed': []},
        ],
    },
    '19瓦楞板加工': {
        'kind': '19瓦楞板加工',
        'title': '瓦楞板加工',
        'note': '按宽度、高度、数量填明细，合计自动汇总。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'F165', 'label': '物料号', 'span': 2},
                       {'cell': 'F166', 'label': '物料描述', 'span': 2},
                       {'cell': 'F167', 'label': '钢材牌号', 'placeholder': '如 A572/A572M'},
                       {'cell': 'F168', 'label': '板厚', 'type': 'number', 'unit': 'mm'},
                   ]},
                   {'title': '环境参数', 'fields': [
                       {'cell': 'G170', 'label': '最高温度', 'placeholder': '如 ＋30℃'},
                       {'cell': 'G171', 'label': '最低温度', 'placeholder': '如 ﹣60℃'},
                   ], 'columns': 2}],
        'tables': [{
            'title': '规格及数量明细',
            'first': 174, 'last': 182,
            'columns': [
                {'cell': 'C', 'label': '瓦楞板宽度', 'type': 'number', 'unit': 'mm'},
                {'cell': 'E', 'label': '瓦楞板高度', 'type': 'number', 'unit': 'mm'},
                {'cell': 'G', 'label': '数量', 'type': 'number'},
                {'cell': 'I', 'label': '校对签字', 'width': 100},
                {'cell': 'K', 'label': '审核签字', 'width': 100},
            ],
            'computed': [],
            'total': {'cell': 'G183', 'label': '合计'},
        }],
    },
    '20乙烯薄膜板订货': {
        'kind': '20乙烯薄膜板订货',
        'title': '乙烯薄膜板订货',
        'note': '卷材规格按实际到货填写，施工面积用于结算。',
        'groups': [{'title': '项目信息', 'fields': PROJECT_FIELDS},
                   {'title': '协议内容', 'fields': [
                       {'cell': 'S165', 'label': '物料号'},
                       {'cell': 'S166', 'label': '物料描述', 'span': 2},
                       {'cell': 'S167', 'label': '铺设卷数', 'type': 'number', 'unit': '卷'},
                       {'cell': 'S168', 'label': '每卷长度', 'type': 'number', 'unit': 'm'},
                       {'cell': 'S169', 'label': '每卷宽度', 'type': 'number', 'unit': 'm'},
                       {'cell': 'S170', 'label': '实际施工面积', 'type': 'number', 'unit': '㎡'},
                       {'cell': 'S171', 'label': '出口地区'},
                       {'cell': 'S172', 'label': '型号', 'placeholder': '如 9112'},
                       {'cell': 'S173', 'label': '厚度', 'type': 'number', 'unit': 'mm'},
                   ]}],
        'tables': [],
    },
}


def form(kind: str):
    return FORMS.get(kind)
