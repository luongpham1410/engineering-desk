@echo off
setlocal
cd /d "%~dp0"
if defined DESK_PYTHON goto run
if exist ".venv\Scripts\python.exe" set "DESK_PYTHON=%CD%\.venv\Scripts\python.exe"
if defined DESK_PYTHON goto run
where py.exe >nul 2>nul && set "DESK_PYTHON=py.exe"
if defined DESK_PYTHON goto run
if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" set "DESK_PYTHON=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if not defined DESK_PYTHON set "DESK_PYTHON=python.exe"
:run
if not "%~1"=="" goto custom
"%DESK_PYTHON%" -B server.py --port 49183
goto done
:custom
"%DESK_PYTHON%" -B server.py %*
:done
if errorlevel 1 pause
