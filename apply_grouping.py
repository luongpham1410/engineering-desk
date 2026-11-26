# -*- coding: utf-8 -*-
"""按《海外技术部人员情况 - 分组11.20》更新成员：分组、正名、补人、移出。

- 分组以「分组」页 5 个小组为准（组长/专家/成员/大雁/实习生都算组内）；
- 旧名单是钉钉截图 OCR，12 个错字按新表改正（含 username）；
- 新增 牛素萍（主任工程师二级 → 一级管理员）、张晋东；
- 新表里没有的 7 人 → 停用并归入「未分组」，不删记录。
"""
import shutil
import sqlite3
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import workflow as wf

DB = Path(__file__).resolve().parent / "engineering.sqlite3"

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

# 旧名 -> (新名, 新 username)
FIX = {
    "元晓辉": ("亓晓辉", "qi.xiaohui"),
    "陶寿芬": ("陶禹宏", "tao.yuhong"),
    "尚立慧": ("尚立燕", "shang.liyan"),
    "高明杰": ("宫明杰", "lucas.gong"),
    "徐沈坤": ("徐龙坤", "xu.longkun"),
    "李亚兴": ("李业兴", "li.yexing"),
    "王书沃": ("王书行", "wayland.wang"),
    "高亮科": ("高亮斗", "gao.liangdou"),
    "张成涛": ("臧成涛", "zang.chengtao"),
    "宋朝菲": ("宋申菲", "song.shenfei"),
    "陈昌岑": ("陈昌岱", "chen.changdai"),
    "胡武彬": ("胡斌彬", "hu.binbin"),
}

NEW = [
    # name, username, team, role
    ("牛素萍", "sue.niu", "Ehouse电气设计一组", "admin"),
    ("张晋东", "zhang.jindong", "Kiosk机械设计一组", "member"),
]

REMOVE = ["史祖一", "张雷东", "孙洋", "Anna M", "Agosto", "云泉", "Elizuba"]


def main():
    apply = "--apply" in sys.argv
    ts = time.strftime("%m%d-%H%M")
    if apply:
        bak = DB.with_name(f"backup-before-grouping-{ts}.sqlite3")
        bak.parent.mkdir(exist_ok=True)
        shutil.copy2(DB, bak)
        print(f"备份 → {bak.name}")

    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    by_name = {r["name"]: dict(r) for r in con.execute("SELECT * FROM members")}
    usernames = {r["username"] for r in con.execute("SELECT username FROM members")}

    ops = []
    # 1) 改名（名 + username）
    for old, (new, user) in FIX.items():
        m = by_name.get(old)
        if not m:
            ops.append(("skip", old, "库里没有"))
            continue
        if user != m["username"] and user in usernames - {m["username"]}:
            ops.append(("skip", old, f"username {user} 已被占用"))
            continue
        usernames.discard(m["username"])
        usernames.add(user)
        ops.append(("rename", m["id"], f"{old} → {new} / {m['username']} → {user}"))
        con.execute("UPDATE members SET name=?, username=? WHERE id=?",
                    (new, user, m["id"]))
        by_name[new] = {**m, "name": new, "username": user}

    # 2) 分组
    for team, names in GROUPS.items():
        for n in names:
            m = by_name.get(n)
            if not m:
                ops.append(("miss", n, team))
                continue
            if m["team"] != team:
                con.execute("UPDATE members SET team=? WHERE id=?", (team, m["id"]))
                ops.append(("team", m["id"], f"{n}: {m['team'] or '空'} → {team}"))

    # 3) 补人（免密：password_hash='!'）
    for name, user, team, role in NEW:
        if name in by_name:
            ops.append(("skip", name, "已存在"))
            continue
        cur = con.execute(
            "INSERT INTO members(username,name,team,role,manager_id,password_hash,active) "
            "VALUES (?,?,?,?,NULL,?,1)", (user, name, team, role, wf.NOT_OPEN))
        ops.append(("add", cur.lastrowid, f"{name} / {user} / {team} / {role}"))

    # 4) 移出：停用 + 未分组
    for name in REMOVE:
        m = by_name.get(name)
        if not m:
            ops.append(("skip", name, "库里没有"))
            continue
        con.execute("UPDATE members SET active=0, team='未分组', manager_id=NULL WHERE id=?",
                    (m["id"],))
        ops.append(("off", m["id"], f"{name}: 停用，归入未分组"))

    # 5) 徐国川
    x = by_name.get("徐国川")
    if x:
        con.execute("UPDATE members SET role='owner', team='管理', active=1 WHERE id=?", (x["id"],))
        ops.append(("owner", x["id"], "徐国川 → 超级管理员 / 管理"))

    if apply:
        con.execute("DELETE FROM sessions")
        con.commit()
        print("已提交，会话已清空")
    else:
        con.rollback()
        print("【预演，未写库】加 --apply 才执行")

    for kind, key, text in ops:
        print(f"  {kind:<7} {str(key):<8} {text}")


if __name__ == "__main__":
    main()
