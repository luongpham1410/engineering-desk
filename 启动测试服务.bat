@echo off
title Engineering Desk - Demo Server (LAN)
cd /d "%~dp0"

set "CODEBUDDY_SAFE_DELETE_ENABLED=0"
rem 转换内核：E 盘为维护中的新版（自动忽略缺 SHX 弹窗、修正空白页），F 盘是旧副本
set "CAD_PDF_HOME=E:\tuxu-cad-pdf"
set "PY=C:\Users\367372\.workbuddy\binaries\python\versions\3.13.12\python.exe"
if not exist "%PY%" set "PY=python"

echo.
echo  ============================================================
echo   Engineering Desk / demo server for LAN testing
echo   KEEP THIS WINDOW OPEN while colleagues are testing.
echo   Close the window or press Ctrl+C to stop the server.
echo  ============================================================
echo.

"%PY%" -B server.py --demo --lan

echo.
echo  Server stopped. Press any key to close.
pause >nul
