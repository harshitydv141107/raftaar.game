@echo off
setlocal
cd /d "%~dp0"
title Raftaar - Phone controller
python -V >nul 2>&1
if errorlevel 1 (
  py -3 server.py --https --open
) else (
  python server.py --https --open
)
if errorlevel 1 pause
