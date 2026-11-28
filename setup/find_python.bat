@echo off
set "FC_PY="
set "FC_NEED=sys.version_info[:2] == (3, 12)"
call :pass
if defined FC_PY exit /b 0
set "FC_NEED=sys.version_info >= (3, 11)"
call :pass
if not defined FC_PY exit /b 1
for /f "delims=" %%v in ('%FC_PY% -V 2^>^&1') do echo [formcraft] Python 3.12 was not found, using %%v. 3.12 is the tested version. 1>&2
exit /b 0

:pass
call :try "py -3.12"
if defined FC_PY exit /b 0
call :try python3.12
if defined FC_PY exit /b 0
call :try python
if defined FC_PY exit /b 0
call :try "py -3"
if defined FC_PY exit /b 0
call :try python3
exit /b 0

:try
%~1 -c "import sys; raise SystemExit(0 if %FC_NEED% else 1)" >nul 2>nul
if not errorlevel 1 set "FC_PY=%~1"
exit /b 0
