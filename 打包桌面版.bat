@echo off
title Engineering Desk - build desktop exe
cd /d "%~dp0"
setlocal

rem Build the desktop shell (incl. the duck pet). Output goes to a NEW folder; the old desktop\exe is left untouched.
set "CODEBUDDY_SAFE_DELETE_ENABLED=0"
set "PY=C:\Users\367372\.workbuddy\binaries\python\versions\3.13.12\python.exe"
if not exist "%PY%" set "PY=python"

echo.
echo  [1/4] Checking Python has tkinter (the new pet needs it)...
"%PY%" -c "import tkinter; r=tkinter.Tk(); r.withdraw(); r.destroy(); print('     tkinter OK, Tk', tkinter.TkVersion)"
if errorlevel 1 (
  echo.
  echo  !! This Python has no working tkinter, so the pet cannot be packaged.
  echo  !! Install Python 3.13 from python.org with "tcl/tk and IDLE" ticked,
  echo  !! then set PY= at the top of this file to that python.exe.
  goto :fail
)

echo  [2/4] Checking PyInstaller and the pet module...
"%PY%" -m PyInstaller --version >nul 2>&1
if errorlevel 1 (
  echo  !! PyInstaller missing. Run:  "%PY%" -m pip install pyinstaller
  goto :fail
)
if not exist build mkdir build
"%PY%" desktop\desk_pet.py --sheet build\duck-check.png
if errorlevel 1 goto :fail

set "OUT=desktop\exe-1.1.0"
if exist "%OUT%" set "OUT=desktop\exe-1.1.0-%RANDOM%"
set "WORK=build\pyi-%RANDOM%"

echo  [3/4] Building into %OUT% ...
"%PY%" -m PyInstaller ^
  --noconfirm --windowed --name EngineeringDesk ^
  --icon desktop\icon.ico ^
  --collect-all webview ^
  --hidden-import tkinter ^
  --hidden-import webview.platforms.winforms ^
  --hidden-import pystray._win32 ^
  --add-data "desktop\icon.ico;desktop" ^
  --add-data "desktop\version.json;desktop" ^
  --distpath "%OUT%" --workpath "%WORK%" --specpath "%WORK%" ^
  desktop\app.py
if errorlevel 1 goto :fail

echo  [4/4] Checking the result...
if not exist "%OUT%\EngineeringDesk\EngineeringDesk.exe" (
  echo  !! EngineeringDesk.exe was not produced.
  goto :fail
)
if not exist "%OUT%\EngineeringDesk\_internal\_tcl_data" if not exist "%OUT%\EngineeringDesk\_internal\tcl" (
  echo  !! Tcl/Tk runtime files are missing from _internal - the pet will not show.
  goto :fail
)

echo.
echo  ============================================================
echo   Done:  %OUT%\EngineeringDesk\EngineeringDesk.exe
echo   1. Quit the running desk app first (tray icon - Exit).
echo   2. Double-click the new exe and check the duck on the taskbar.
echo   3. If all good, copy the whole EngineeringDesk folder to colleagues.
echo  ============================================================
pause
exit /b 0

:fail
echo.
echo  Build stopped. Scroll up for the error.
pause
exit /b 1
