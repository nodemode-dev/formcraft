@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "ROOT=%CD%"
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>nul
if errorlevel 1 goto norust
if not exist backend\venv\Scripts\activate.bat goto novenv
call backend\venv\Scripts\activate.bat
python -I setup\form3d.py
if errorlevel 1 goto noform3d
python -c "import maturin" >nul 2>nul
if errorlevel 1 python -m pip install -q "maturin>=1.9,<2"
if errorlevel 1 exit /b 1
cd /d "%ROOT%\native\crates\fcb-py"
set "CARGO_TARGET_DIR=%ROOT%\native\target"
python -m maturin develop --release --locked
if errorlevel 1 exit /b 1
python -c "import fcb_engine; print('[formcraft] character engine', fcb_engine.version(), 'on form3d', fcb_engine.form3d())"
exit /b %ERRORLEVEL%

:norust
echo [formcraft] error: Rust is not installed. Install it from https://rustup.rs then run formcraft.bat characters again
exit /b 1
:novenv
echo [formcraft] error: backend venv missing, run formcraft.bat install
exit /b 1
:noform3d
echo [formcraft] error: form3d is not in vendor, see native\form3d.json; FORM3D_ARCHIVE names a local copy
exit /b 1
