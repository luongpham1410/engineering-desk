@echo off
title Engineering Desk - build desktop exe
cd /d "%~dp0"
setlocal EnableExtensions
set "ROOT=%~dp0"
set "CODEBUDDY_SAFE_DELETE_ENABLED=0"

rem Build the desktop shell (incl. the desk pet). Output goes to a NEW folder; the old desktop\exe is left untouched.
rem The pet needs a Python WITH tkinter. The WorkBuddy Python has none, so we look for one.
rem To force a specific Python:  set DESK_PY=C:\path\to\python.exe  before running this file.

echo.
echo  [1/4] Looking for a Python that has tkinter (the desk pet needs it)...
set "PY="
if defined DESK_PY call :try "%DESK_PY%"
for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do if not defined PY call :try "%%~D\python.exe"
for /d %%D in ("%ProgramFiles%\Python3*") do if not defined PY call :try "%%~D\python.exe"
if not defined PY call :trycmd py -3
if not defined PY call :trycmd python
for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\python\versions\*") do if not defined PY call :try "%%~D\python.exe"
if not defined PY goto :nopython
echo      Using: %PY%

echo  [2/4] Checking build packages (pywebview, pystray, pillow, pyinstaller)...
"%PY%" -c "import webview, pystray, PIL, PyInstaller, clr" >nul 2>&1
if errorlevel 1 (
  echo      Some are missing in this Python.
  choice /c YN /m "     Install them now from PyPI (about 30 MB)"
  if errorlevel 2 goto :fail
  "%PY%" -m pip install --upgrade pywebview pystray pillow pyinstaller
  if errorlevel 1 "%PY%" -m pip install --user --upgrade pywebview pystray pillow pyinstaller
)
"%PY%" -c "import webview, pystray, PIL, PyInstaller, clr" >nul 2>&1
if errorlevel 1 (
  echo  !! The packages still do not import. If pip printed errors about "pythonnet",
  echo  !! this Python version is too new for it: install Python 3.13 instead and run again.
  goto :fail
)
if not exist build mkdir build
"%PY%" desktop\desk_pet.py --sheet build\pet-check.png >nul
if errorlevel 1 goto :fail
"%PY%" -c "import json; print(json.load(open('desktop/version.json', encoding='utf-8'))['shell'])" > build\version.txt
set /p VER=<build\version.txt

set "OUT=desktop\exe-%VER%"
if exist "%OUT%" set "OUT=desktop\exe-%VER%-%RANDOM%"
set "WORK=build\pyi-%RANDOM%"

echo  [3/4] Building version %VER% into %OUT% ...
"%PY%" -m PyInstaller ^
  --noconfirm --windowed --name EngineeringDesk ^
  --icon "%ROOT%desktop\icon.ico" ^
  --collect-all webview ^
  --hidden-import tkinter ^
  --hidden-import webview.platforms.winforms ^
  --hidden-import pystray._win32 ^
  --add-data "%ROOT%desktop\icon.ico;desktop" ^
  --add-data "%ROOT%desktop\version.json;desktop" ^
  --distpath "%OUT%" --workpath "%WORK%" --specpath "%WORK%" ^
  desktop\app.py
if errorlevel 1 goto :fail

echo  [4/4] Checking the result...
if not exist "%OUT%\EngineeringDesk\EngineeringDesk.exe" (
  echo  !! EngineeringDesk.exe was not produced.
  goto :fail
)
rem tkinter must be inside the bundle. Tcl/Tk 8.6 ships a _tcl_data folder; Tcl/Tk 9 (Python 3.14+)
rem keeps its scripts inside tcl9*.dll instead, so either one is fine.
set "TKOK="
for /r "%OUT%\EngineeringDesk\_internal" %%F in (_tkinter*.pyd) do set "TKOK=1"
if not defined TKOK (
  echo  !! tkinter is missing from the bundle - the pet will not show.
  goto :fail
)
set "TCLOK="
if exist "%OUT%\EngineeringDesk\_internal\_tcl_data" set "TCLOK=1"
for /r "%OUT%\EngineeringDesk\_internal" %%F in (tcl9*.dll) do set "TCLOK=1"
if not defined TCLOK echo  !! Warning: no Tcl/Tk runtime found in _internal. If the pet does not appear, tell us.

echo.
echo  ============================================================
echo   Done:  %OUT%\EngineeringDesk\EngineeringDesk.exe
echo   1. Quit the running desk app first (tray icon - Exit).
echo   2. Double-click the new exe and check the pet on the taskbar.
echo   3. If all good, copy the whole EngineeringDesk folder to colleagues.
echo  ============================================================
pause
exit /b 0

:try
rem %1 = full path to a python.exe; keep it if tkinter really works there
if not exist "%~1" exit /b 0
"%~1" -c "import tkinter; r = tkinter.Tk(); r.withdraw(); r.destroy()" >nul 2>&1 && set "PY=%~1"
exit /b 0

:trycmd
rem %* = a command such as "py -3"; keep the python.exe behind it if tkinter works
%* -c "import tkinter; r = tkinter.Tk(); r.withdraw(); r.destroy()" >nul 2>&1 || exit /b 0
for /f "delims=" %%I in ('%* -c "import sys; print(sys.executable)"') do set "PY=%%I"
exit /b 0

:nopython
echo.
echo  !! No Python with tkinter was found on this PC.
echo     (The Python that comes with WorkBuddy does not include tkinter.)
echo.
echo     1. Download Python 3.13 - "Windows installer (64-bit)":
echo        https://www.python.org/downloads/windows/
echo     2. Run it, tick "Add python.exe to PATH", then click "Install Now".
echo        "Install Now" already includes tcl/tk, which the pet needs.
echo     3. Run this file again - it will find the new Python by itself.
echo.
choice /c YN /m "     Open the download page in your browser now"
if errorlevel 2 goto :fail
start "" https://www.python.org/downloads/windows/
goto :fail

:fail
echo.
echo  Build stopped. Scroll up for the error.
pause
exit /b 1
