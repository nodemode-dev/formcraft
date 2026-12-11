@echo off
setlocal EnableExtensions
title formcraft engine
cd /d "%~dp0..\backend"
if not exist venv\Scripts\activate.bat goto novenv
call venv\Scripts\activate.bat
if not defined FORMCRAFT_DEV set "FORMCRAFT_DEV=1"
if not defined FORMCRAFT_PORT set "FORMCRAFT_PORT=8400"
python -m uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port %FORMCRAFT_PORT%
exit /b %errorlevel%

:novenv
echo [formcraft] error: backend venv missing, run formcraft.bat install
exit /b 1
