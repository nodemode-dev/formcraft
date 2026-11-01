@echo off
setlocal EnableExtensions
cd /d "%~dp0..\frontend"
where npm >nul 2>nul
if errorlevel 1 goto nonpm
if not exist node_modules call npm install
if errorlevel 1 exit /b 1
call npm run build
if errorlevel 1 exit /b 1
echo [formcraft] built frontend\dist
exit /b 0

:nonpm
echo [formcraft] error: npm is required, it ships with Node
exit /b 1
