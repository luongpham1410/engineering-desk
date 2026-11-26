"""把《设计人员名单》导进一条新的工作台数据库。

规则（按 2026-11-20 用户口径）：
- 主任工程师（Senior Principal Engineer）→ 一级管理员；
- 其余人 → 普通成员，二级管理员由主任工程师在「成员目录」里授予；
- 专业先落成初始分组（电气设计 / 机械设计），分组同样由主任工程师调整。

用法：
    python import_roster.py engineering.sqlite3 --password Design2026
"""
import argparse
import re
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import workflow as wf

XLSX = Path(r"E:\Wechat缓存\xwechat_files\wxid_apobz2b0s3m222_d33d\msg\file\2026-11\设计人员名单.xlsx")

# 名单里没有英文名的，手工给拼音（姓.名，全小写）
PINYIN = {
    '田梓桐': 'tian.zitong', '马明宇': 'ma.mingyu', '陈昌岑': 'chen.changcen',
    '胡武彬': 'hu.wubin', '仇琳淇': 'qiu.linqi', '陈春宇': 'chen.chunyu',
    '史祖一': 'shi.zuyi', '刘丽晶': 'liu.lijing', '李亚兴': 'li.yaxing',
    '赵嘉年': 'zhao.jianian', '王志': 'wang.zhi', '张强': 'zhang.qiang',
    '姜俊轩': 'jiang.junxuan', '刘文波': 'liu.wenbo', '孙洋': 'sun.yang',
    '张飞龙': 'zhang.feilong', '王建国': 'wang.jianguo', '王蒙': 'wang.meng',
}
# 英文名不完整或有备注的，直接指定
FORCE = {
    '许成波 CHENG': 'chengbo.xu',
    '元晓辉 Qxh316338@': 'yuan.xiaohui',
    '吕航 Galahad': 'galahad.lv',
    '云泉 Luong': 'luong.yun',
}


def split_name(raw):
    """「田丽丽 Lily Tian」→ ('田丽丽', 'Lily Tian')。"""
    parts = raw.split()
    zh = []
    en = []
    for part in parts:
        if re.search(r'[\u4e00-\u9fff]', part):
            zh.append(part)
        else:
            en.append(part)
    return ''.join(zh) or raw, ' '.join(en)


def username_of(raw):
    if raw in FORCE:
        return FORCE[raw]
    zh, en = split_name(raw)
    if zh in PINYIN:
        return PINYIN[zh]
    words = [w for w in re.split(r'[^A-Za-z]', en) if w]
    if len(words) >= 2:
        return f'{words[0]}.{words[-1]}'.lower()
    if words:
        return words[0].lower()
    return re.sub(r'[^a-z0-9]', '', zh.lower())


def read_rows():
    import openpyxl
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb['明细']
    out = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r or r[0] is None or not r[1]:
            continue
        out.append({'seq': int(r[0]), 'raw': str(r[1]).strip(),
                    'major': str(r[2] or '').strip(), 'title': str(r[3] or '').strip()})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('db')
    ap.add_argument('--password', default='Design2026')
    args = ap.parse_args()

    path = Path(args.db).resolve()
    if path.exists() and path.stat().st_size > 0:
        con = sqlite3.connect(path)
        n = con.execute('SELECT COUNT(*) FROM members').fetchone()[0]
        con.close()
        if n:
            sys.exit(f'{path} 里已经有 {n} 个成员，先清空再导入。')

    wf.initialize(path, False)
    rows = read_rows()
    used = {}
    made = []
    with wf.database(path, write=True) as db:
        db.execute('DELETE FROM members')
        for item in rows:
            zh, en = split_name(item['raw'])
            user = username_of(item['raw'])
            if user in used:
                used[user] += 1
                user = f'{user}{used[user]}'
            else:
                used[user] = 1
            chief = item['title'] == 'Senior Principal Engineer'
            team = item['major'] or '未分组'
            db.execute(
                'INSERT INTO members(username,name,team,role,manager_id,discipline,password_hash,active) '
                'VALUES (?,?,?,?,?,?,?,1)',
                (user, zh, team, 'admin' if chief else 'member', None, wf.team_discipline(team),
                 wf.password_hash(args.password)))
            made.append((item['seq'], zh, user, team, item['title'], '一级管理员' if chief else '成员'))
    print(f'导入 {len(made)} 人 → {path}')
    for row in made:
        print(f'{row[0]:>3}  {row[1]:<6} {row[2]:<18} {row[3]:<6} {row[4]:<28} {row[5]}')


if __name__ == '__main__':
    main()
