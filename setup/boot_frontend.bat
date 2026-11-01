@echo off
setlocal EnableExtensions
title formcraft frontend
cd /d "%~dp0..\frontend"
if not exist node_modules goto nodeps
call npm run dev
exit /b %errorlevel%

:nodeps
echo [formcraft] error: frontend dependencies missing, run formcraft.bat install
exit /b 1
