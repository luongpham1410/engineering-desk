#!/bin/bash
# 工程协同台 · Mac 启动器（双击运行）
# 启动本机演示服务并在浏览器里打开；关掉这个终端窗口（或按 Ctrl+C）就停止服务。
# Windows 的桌面版（托盘、桌宠小鸭）用的是 Windows 专属接口，Mac 上用浏览器版。

cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8765}"
URL="http://127.0.0.1:$PORT/"

if ! command -v python3 >/dev/null 2>&1; then
  echo "没有找到 python3。请先从 python.org 安装 Python 3，再双击本文件。"
  read -r -p "按回车关闭…"
  exit 1
fi

up() { curl -s -o /dev/null --max-time 1 "$URL"; }

if up; then
  echo "工作台已经在运行，直接打开浏览器。"
  open "$URL"
  exit 0
fi

echo "正在启动工程协同台（演示模式）…"
python3 -B server.py --demo --port "$PORT" &
SERVER=$!
stop() { kill "$SERVER" 2>/dev/null && { echo; echo "已停止。"; }; }
trap stop EXIT
trap 'exit 0' INT TERM HUP

for _ in $(seq 1 40); do
  up && break
  if ! kill -0 "$SERVER" 2>/dev/null; then
    echo "服务启动失败，请看上面的报错。"
    read -r -p "按回车关闭…"
    exit 1
  fi
  sleep 0.5
done

open "$URL"
echo
echo "  已在浏览器打开：$URL"
echo "  演示账号：wang / test1234（所有演示账号密码都是 test1234）"
echo "  关闭这个窗口或按 Ctrl+C 即停止工作台。"
echo
wait "$SERVER"
