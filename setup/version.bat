@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
call setup\find_python.bat
if not defined FC_PY goto nopython
%FC_PY% setup\versions.py %*
exit /b %errorlevel%

:nopython
echo [formcraft] error: Python 3.11 or newer is required
exit /b 1
