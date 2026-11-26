"""Extract contract data from bordered JL533-style PDF tables."""
import io
import re

import pdfplumber


WBS = re.compile(r'(?<![A-Z0-9])[A-Z]-\d+(?:\.\d+){2,}(?![\d.])', re.I)


def compact(value):
    return re.sub(r'\s+', '', value)


def parse_contract(content):
    fields, products, components, wbs, pages, warnings = {}, [], [], [], [], []
    mode, columns, previous = '', [], None
    with pdfplumber.open(io.BytesIO(content)) as document:
        if len(document.pages) > 250:
            raise ValueError('单份传递表超过 250 页，请按合同批次导入。')
        for number, page in enumerate(document.pages, 1):
            text = page.extract_text() or ''
            pages.append(text)
            for key, pattern in [('合同批次', r'合同批次[：:]\s*(\S+)'), ('日期', r'日期[：:]\s*(\d{4}[-./]\d+[-./]\d+)')]:
                match = re.search(pattern, text)
                if match:
                    fields.setdefault(key, match[1])
            for table in page.extract_tables():
                for raw in table:
                    cells = [v.strip() for v in raw if v is not None]
                    keys = [compact(v) for v in cells]
                    if any(k in keys for k in ('二级产成品信息', '顾客财产信息', '总价合计：', 'SAP代产产品')):
                        mode, previous = '', None
                    if '物料编号' in keys and 'WBS编号' in keys:
                        mode, columns, previous = 'products', keys, None
                        continue
                    if '单元编号' in keys and '相关产成品' in keys:
                        mode, columns, previous = 'components', keys, None
                        continue
                    for cell in keys:
                        for code in WBS.findall(cell):
                            if code not in wbs:
                                wbs.append(code)
                    if mode and len(cells) == len(columns):
                        row = dict(zip(columns, cells))
                        if cells[0]:
                            previous = dict(row, 页码=number)
                            (products if mode == 'products' else components).append(previous)
                        elif previous:
                            for key, value in row.items():
                                if value:
                                    previous[key] += '\n' + value
                        elif any(cells):
                            warnings.append(f'第 {number} 页有未归属的续行。')
                    elif mode and any(cells):
                        warnings.append(f'第 {number} 页有未识别的明细行。')
                    elif number == 1:
                        for index, key in enumerate(keys[:-1]):
                            if key.endswith(('：', ':')) or key == '施工相关负责人':
                                fields[key.rstrip('：:')] = cells[index + 1]
            page.close()
    for row in products + components:
        key = 'WBS编号' if 'WBS编号' in row else '相关产成品'
        value = compact(row.get(key, ''))
        row[key] = value
        if value and WBS.fullmatch(value):
            if value not in wbs:
                wbs.append(value)
        else:
            warnings.append(f'第 {row["页码"]} 页的 {key} 需要核对。')
    if not fields.get('合同项目名称') or not products:
        raise ValueError('未能识别合同项目名称或产成品表，请选择带文字和表格的合同信息传递表 PDF。')
    return dict(fields=fields, products=products, components=components, wbs=sorted(set(wbs)),
                pages=pages, warnings=list(dict.fromkeys(warnings)))
