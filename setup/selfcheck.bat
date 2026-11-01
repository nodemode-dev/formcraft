@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "ROOT=%CD%"
if not exist backend\venv\Scripts\activate.bat goto novenv
if not exist frontend\node_modules goto nodeps
if not exist backend\formcraft_engine.py goto noentry
call backend\venv\Scripts\activate.bat
set "FAILED="
echo [formcraft] engine selfcheck
pushd "%ROOT%\backend"
python formcraft_engine.py --selfcheck
if errorlevel 1 set "FAILED=1"
popd
echo [formcraft] frontend typecheck
pushd "%ROOT%\frontend"
call npm run typecheck
if errorlevel 1 set "FAILED=1"
popd
if defined FAILED goto failed
echo [formcraft] selfcheck passed
exit /b 0

:failed
echo [formcraft] selfcheck failed, see the output above
exit /b 1
:novenv
echo [formcraft] error: backend venv missing, run formcraft.bat install
exit /b 1
:nodeps
echo [formcraft] error: frontend dependencies missing, run formcraft.bat install
exit /b 1
:noentry
echo [formcraft] error: backend\formcraft_engine.py not found
exit /b 1
