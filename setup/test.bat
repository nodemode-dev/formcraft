@echo off
setlocal EnableExtensions
set "LAYER=%~1"
if "%LAYER%"=="" set "LAYER=all"
if /i "%LAYER%"=="interface" goto interface_only
if /i "%LAYER%"=="engine" goto engine_only
if /i "%LAYER%"=="all" goto all
echo [formcraft] error: unknown layer: %LAYER% (interface, engine, or nothing for both)
exit /b 2

:all
call :interface || exit /b 1
call :engine || exit /b 1
exit /b 0

:interface_only
call :interface
exit /b %errorlevel%

:engine_only
call :engine
exit /b %errorlevel%

:interface
if not exist "%~dp0..\frontend\node_modules" (
  echo [formcraft] error: frontend dependencies missing, run formcraft.bat install
  exit /b 1
)
echo [formcraft] interface tests (vitest)
pushd "%~dp0..\frontend"
call npx --no-install vitest run
set "RC=%errorlevel%"
popd
exit /b %RC%

:engine
set "FC_VPY=%~dp0..\backend\venv\Scripts\python.exe"
if not exist "%FC_VPY%" (
  echo [formcraft] error: backend venv missing, run formcraft.bat install
  exit /b 1
)
"%FC_VPY%" -c "import pytest, httpx" 2>nul || "%FC_VPY%" -m pip install -q -r "%~dp0..\backend\requirements-test.txt" || exit /b 1
echo [formcraft] engine tests (pytest)
pushd "%~dp0..\backend"
"%FC_VPY%" -m pytest
set "RC=%errorlevel%"
popd
exit /b %RC%
