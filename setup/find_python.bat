@echo off
set "FC_PY="
call :try python
if defined FC_PY exit /b 0
call :try "py -3"
if defined FC_PY exit /b 0
call :try python3
if defined FC_PY exit /b 0
exit /b 1

:try
%~1 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
if not errorlevel 1 set "FC_PY=%~1"
exit /b 0
