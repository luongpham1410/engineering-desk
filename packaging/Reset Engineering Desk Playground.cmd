@echo off
rem Throws away the playground's sample data, builds it again and opens it.
rem Only the playground is affected. The real data is in a different folder and is not touched.
setlocal
chcp 65001 >nul
title Engineering Desk Playground
cd /d "%~dp0"
"%~dp0runtime\python.exe" -E -s -B -X utf8 "%~dp0launch_playground.py" --reset %*
if errorlevel 1 pause
