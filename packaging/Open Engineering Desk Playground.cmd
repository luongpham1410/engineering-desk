@echo off
rem Opens the Engineering Desk playground: a separate copy filled with sample data
rem (sample people, projects, tasks and drawings) for trying out every role.
rem It never touches the real data. Close this window to stop the playground.
setlocal
chcp 65001 >nul
title Engineering Desk Playground
cd /d "%~dp0"
"%~dp0runtime\python.exe" -E -s -B -X utf8 "%~dp0launch_playground.py" %*
if errorlevel 1 pause
