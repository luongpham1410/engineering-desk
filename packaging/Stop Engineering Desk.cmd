@echo off
rem Stops the background host that "Engineering Desk.exe" started.
"%~dp0Engineering Desk.exe" --stop
echo The Engineering Desk host has been stopped.
timeout /t 3 >nul
