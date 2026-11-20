#!/bin/bash
# 工程协同台 · Mac 启动器（双击运行）
# 启动本机演示服务、在浏览器里打开，并把桌宠「安全帽小鸭」放到程序坞上方。
# 关掉这个终端窗口（或按 Ctrl+C）就停止服务和小鸭。
# 小鸭要 Tk 8.6+（python.org 安装的 Python 自带）；找不到就只开浏览器版。

cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8765}"
URL="http://127.0.0.1:$PORT/"

if ! command -v python3 >/dev/null 2>&1; then
  echo "没有找到 python3。请先从 python.org 安装 Python 3，再双击本文件。"
  read -r -p "按回车关闭…"
  exit 1
fi

up() { curl -s -o /dev/null --max-time 1 "$URL"; }

# 找一个 Tk >= 8.6 的 Python 来跑小鸭（系统自带的 /usr/bin/python3 只有 Tk 8.5，做不出透明）
tk_python() {
  for p in /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
           /usr/local/bin/python3 /opt/homebrew/bin/python3 "$(command -v python3)"; do
    [ -x "$p" ] || continue
    "$p" -c 'import sys, tkinter; sys.exit(0 if tkinter.TkVersion >= 8.6 else 1)' 2>/dev/null && { echo "$p"; return 0; }
  done
  return 1
}

DUCK=""
start_duck() {
  local py
  if py=$(tk_python); then
    "$py" -B desktop/mac_duck.py --server "${URL%/}" >/dev/null 2>&1 &
    DUCK=$!
    echo "  小鸭已经出门啦（在程序坞上方）。右键它可以看全部功能。"
  else
    echo "  没找到带 Tk 8.6 的 Python，小鸭这次不出来。到 python.org 装一个 Python 3 就有了。"
  fi
}

if up; then
  echo "工作台已经在运行，直接打开浏览器。"
  open "$URL"
  start_duck
  [ -n "$DUCK" ] && disown "$DUCK"   # 工作台不是这个窗口开的，小鸭独立运行；右键它「退出小鸭」即可
  exit 0
fi

echo "正在启动工程协同台（演示模式）…"
python3 -B server.py --demo --port "$PORT" &
SERVER=$!
stop() {
  [ -n "$DUCK" ] && kill "$DUCK" 2>/dev/null
  kill "$SERVER" 2>/dev/null && { echo; echo "已停止。"; }
}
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
start_duck
echo "  演示账号：wang / test1234（所有演示账号密码都是 test1234）"
echo "  关闭这个窗口或按 Ctrl+C 即停止工作台和小鸭。"
echo
wait "$SERVER"
