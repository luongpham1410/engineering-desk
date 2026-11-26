# -*- coding: utf-8 -*-
"""导出《海外技术部账号清单》xlsx（按 11.20 分组）。"""
import sqlite3
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

DB = Path(__file__).resolve().parent / "engineering.sqlite3"
OUT = Path(__file__).resolve().parent / "海外技术部账号清单-2026.11.20.xlsx"

# 分组顺序 + 每人备注
ORDER = [
    ("Ehouse电气设计一组", [
        ("亓晓辉", "组长（质量）"), ("牛素萍", "专家（兼）"), ("李宏宣", ""), ("周一帆", ""),
        ("陶禹宏", "产假至 12 月"), ("尚立燕", ""), ("李扬", ""), ("王蒙", "大雁"),
        ("王建国", "大雁")]),
    ("Kiosk电气设计", [
        ("崔佳丽", "组长（质量）"), ("田丽丽", "专家"), ("陈桂珍", "专家"), ("王闯", "组长（计划）"),
        ("宫明杰", ""), ("于一鑫", ""), ("张飞龙", ""), ("田梓桐", "大雁"), ("马明宇", "大雁")]),
    ("Ehouse机械设计一组", [
        ("赵任之", "组长（质量）"), ("白森", "组长（质量）"), ("许成波", "专家"),
        ("冯国军", "组长（计划）"), ("牛群", ""), ("吕航", ""), ("任春霞", ""),
        ("徐龙坤", ""), ("李硕吉", ""), ("薛青通", ""), ("李恒连", ""),
        ("李业兴", "大雁"), ("赵嘉年", "大雁"), ("仇琳淇", "大雁")]),
    ("Kiosk机械设计一组", [
        ("辛朝辉", "组长（质量）"), ("王洪涛", "专家"), ("王书行", "组长（计划）"),
        ("曹佳伟", ""), ("张晋东", ""), ("张强", ""), ("刘文波", ""), ("高亮斗", ""),
        ("姜浩", ""), ("杨鸿望", ""), ("臧成涛", ""), ("宋申菲", ""),
        ("姜俊轩", "大雁"), ("刘丽晶", "大雁")]),
    ("PIE", [
        ("陈永君", "组长（质量）"), ("张文龙", "专家"), ("李长芹", ""), ("唐庆照", ""),
        ("姚玉平", ""), ("陈兴隆", ""), ("李正宇", ""), ("陈春宇", "大雁"),
        ("陈昌岱", "实习生"), ("胡斌彬", "实习生"), ("王志", "实习生")]),
    ("管理", [("徐国川", "超级管理员")]),
]

ROLE_CN = {"owner": "超级管理员", "admin": "一级管理员", "lead": "二级管理员", "member": "成员"}


def main():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    people = {r["name"]: dict(r) for r in con.execute("SELECT * FROM members")}

    wb = Workbook()
    ws = wb.active
    ws.title = "账号清单"
    head = ["序号", "分组", "姓名", "账号", "角色", "说明"]
    widths = [6, 22, 12, 20, 14, 18]

    ws.append(["海外交付中心 · 技术部账号清单（2026-11-20 分组，测试阶段免密码）"])
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(head))
    title = ws.cell(row=1, column=1)
    title.font = Font(name="微软雅黑", size=14, bold=True, color="1F2937")
    title.alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 30

    ws.append(head)
    for c in range(1, len(head) + 1):
        cell = ws.cell(row=2, column=c)
        cell.font = Font(name="微软雅黑", size=10, bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="2F5597")
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[2].height = 22

    thin = Side(style="thin", color="D9DEE7")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    seq = 0
    r = 3
    for team, members in ORDER:
        for name, note in members:
            m = people.get(name)
            if not m:
                continue
            seq += 1
            role = ROLE_CN.get(m["role"], m["role"])
            ws.append([seq, team, name, m["username"], role, note])
            for c in range(1, len(head) + 1):
                cell = ws.cell(row=r, column=c)
                cell.font = Font(name="微软雅黑", size=10)
                cell.border = border
                cell.alignment = Alignment(
                    horizontal="center" if c in (1, 3, 4, 5) else "left", vertical="center")
            if m["role"] in ("owner", "admin"):
                ws.cell(row=r, column=5).font = Font(name="微软雅黑", size=10, bold=True, color="C00000")
            r += 1

    # 已移出
    out = [dict(x) for x in con.execute(
        "SELECT * FROM members WHERE active=0 ORDER BY name")]
    if out:
        r += 1
        ws.cell(row=r, column=1, value="以下人员不在 11.20 分组表中，已停用并归入「未分组」，保留记录可随时恢复：")
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(head))
        ws.cell(row=r, column=1).font = Font(name="微软雅黑", size=10, bold=True, color="7F7F7F")
        r += 1
        for m in out:
            ws.append(["—", "未分组", m["name"], m["username"], "已停用", ""])
            for c in range(1, len(head) + 1):
                cell = ws.cell(row=r, column=c)
                cell.font = Font(name="微软雅黑", size=10, color="7F7F7F")
                cell.border = border
                cell.alignment = Alignment(
                    horizontal="center" if c in (1, 3, 4, 5) else "left", vertical="center")
            r += 1

    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A3"
    ws.sheet_view.showGridLines = False

    wb.save(OUT)
    print(f"已生成 {OUT.name}：{seq} 人 + 已停用 {len(out)} 人")


if __name__ == "__main__":
    main()
