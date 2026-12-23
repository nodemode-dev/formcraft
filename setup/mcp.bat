@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "ROOT=%CD%"
set "PY=%ROOT%\backend\venv\Scripts\python.exe"
if exist "%PY%" goto run
call "%ROOT%\setup\find_python.bat"
if not defined FC_PY goto nopy
set "PY=%FC_PY%"
:run
if /i "%~1"=="--check" goto check
%PY% "%ROOT%\setup\mcp_stdio.py" %*
exit /b %errorlevel%
:check
%PY% "%ROOT%\backend\formcraft_engine.py" run mcp --check
exit /b %errorlevel%
:nopy
echo [formcraft] error: no Python 3.11+ found, run formcraft.bat install 1>&2
exit /b 1
