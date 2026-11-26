# -*- coding: utf-8 -*-
"""比对《海外技术部人员情况 - 分组11.20》与现有库成员（只读，不改库）。"""
import sqlite3
import sys
from pathlib import Path

XLSX = r"C:\Users\367372\Desktop\海外技术部人员情况 - 分组11.20.xlsx"

# 「分组」页：小组 -> 人员（组长/专家/成员/大雁/实习生 全算组内）
GROUPS = {
    "Ehouse电气设计一组": ["亓晓辉", "牛素萍", "李宏宣", "周一帆", "陶禹宏", "尚立燕", "李扬",
                          "王蒙", "王建国"],
    "Kiosk电气设计": ["崔佳丽", "田丽丽", "陈桂珍", "王闯", "宫明杰", "于一鑫", "张飞龙",
                     "田梓桐", "马明宇"],
    "Ehouse机械设计一组": ["赵任之", "白森", "许成波", "冯国军", "牛群", "吕航", "任春霞",
                          "徐龙坤", "李硕吉", "薛青通", "李恒连", "李业兴", "赵嘉年", "仇琳淇"],
    "Kiosk机械设计一组": ["辛朝辉", "王洪涛", "王书行", "曹佳伟", "张晋东", "张强", "刘文波",
                         "高亮斗", "姜浩", "杨鸿望", "臧成涛", "宋申菲", "姜俊轩", "刘丽晶"],
    "PIE": ["陈永君", "张文龙", "李长芹", "唐庆照", "姚玉平", "陈兴隆", "李正宇",
            "陈春宇", "陈昌岱", "胡斌彬", "王志"],
}

# 旧名单（钉钉截图识别）里的错字 -> 新表正名
FIX = {
    "元晓辉": "亓晓辉", "高明杰": "宫明杰", "陶寿芬": "陶禹宏", "尚立慧": "尚立燕",
    "徐沈坤": "徐龙坤", "李亚兴": "李业兴", "王书沃": "王书行", "陈昌岑": "陈昌岱",
    "胡武彬": "胡斌彬", "宋朝菲": "宋申菲", "张成涛": "臧成涛", "高亮科": "高亮斗",
    "牛森": "牛素萍",
}

ROLE_TITLE = {"牛素萍": "主任工程师二级", "田丽丽": "主任工程师三级",
              "许成波": "主任工程师三级", "张文龙": "主任工程师一级"}


def main():
    db_path = Path(sys.argv[1] if len(sys.argv) > 1 else "engineering.sqlite3").resolve()
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    members = [dict(r) for r in con.execute("SELECT * FROM members")]
    by_name = {m["name"]: m for m in members}

    want = []
    for team, names in GROUPS.items():
        for n in names:
            want.append((team, n))
    print(f"新表 {len(want)} 人 / 库 {len(members)} 人\n")

    hit, added, used_ids = [], [], set()
    for team, name in want:
        m = by_name.get(name)
        if m:
            hit.append((team, name, m["name"], m["team"], m["role"]))
            used_ids.add(m["id"])
    # 走错字修正表
    left = [(t, n) for t, n in want if by_name.get(n) is None]
    for team, name in left:
        for wrong, right in FIX.items():
            if right == name and wrong in by_name:
                m = by_name[wrong]
                if m["id"] in used_ids:
                    continue
                hit.append((team, name, f'{wrong}→{name}', m["team"], m["role"]))
                used_ids.add(m["id"])
                break
        else:
            added.append((team, name))

    print("== 能对上（新名 | 库里旧名 | 旧分组 | 角色）==")
    for t, n, old, ot, role in hit:
        flag = "" if old == n else "  ← 改名"
        move = "" if ot == t else f"  [分组 {ot or '空'} → {t}]"
        print(f"  {n:<6} | {old:<14} | {ot or '空':<8} | {role}{flag}{move}")
    print(f"\n== 新表有、库里没有（需新增）{len(added)} ==")
    for t, n in added:
        print(f"  {n:<6} ({t}) {ROLE_TITLE.get(n, '')}")

    print("\n== 库里有、新表没有 ==")
    for m in members:
        if m["id"] not in used_ids:
            print(f"  {m['name']:<6} {m['username']:<16} {m['team']:<8} {m['role']} active={m['active']}")


if __name__ == "__main__":
    main()
