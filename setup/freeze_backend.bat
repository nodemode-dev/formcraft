@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "ROOT=%CD%"
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
if not exist backend\venv\Scripts\activate.bat goto novenv
call backend\venv\Scripts\activate.bat
python -c "import PyInstaller" >nul 2>nul
if errorlevel 1 goto nopyi
if not exist backend\formcraft_engine.py goto noentry
set "TRIPLE=%FORMCRAFT_TARGET%"
if defined TRIPLE goto havetriple
for /f "tokens=2" %%t in ('rustc -vV ^| findstr /b "host:"') do set "TRIPLE=%%t"
:havetriple
if not defined TRIPLE goto norustc
if not exist frontend\dist\index.html call setup\build_frontend.bat
if errorlevel 1 exit /b 1
dir /s /b frontend\dist\*.map >nul 2>nul
if errorlevel 1 goto nomaps
call setup\build_frontend.bat
if errorlevel 1 exit /b 1
dir /s /b frontend\dist\*.map >nul 2>nul
if not errorlevel 1 goto havemaps
:nomaps
cd /d "%ROOT%\backend"
if "%FORMCRAFT_NO_CHARACTERS%"=="1" goto havebodies
python -c "import fcb_engine; from app.core import config; raise SystemExit(fcb_engine.version() != config.VERSION)" >nul 2>nul
if not errorlevel 1 goto havebodies
call "%ROOT%\setup\engine_build.bat"
if errorlevel 1 goto nobodies
cd /d "%ROOT%\backend"
:havebodies
set "EXTRA="
if exist app\data set EXTRA=--add-data "%ROOT%\backend\app\data;data"
if exist "%ROOT%\setup\mcp_stdio.py" set EXTRA=%EXTRA% --add-data "%ROOT%\setup\mcp_stdio.py;."
if defined FORMCRAFT_PYI_ARCH set EXTRA=%EXTRA% --target-arch %FORMCRAFT_PYI_ARCH%
set EXTRA=%EXTRA% --collect-all winpty
for %%p in (build\pyinstaller dist-engine) do if exist %%p rmdir /s /q %%p
pyinstaller --noconfirm --clean --onedir --contents-directory formcraft-engine-files --name formcraft-engine --distpath dist-engine --workpath build\pyinstaller --specpath build\pyinstaller --add-data "%ROOT%\frontend\dist;frontend_dist" --add-data "%ROOT%\backend\app\catalogue\data;app\catalogue\data" --add-data "%ROOT%\backend\app\pack;app\pack" --add-data "%ROOT%\backend\app\bodypacks;app\bodypacks" --add-data "%ROOT%\backend\app\garments;app\garments" --add-data "%ROOT%\backend\app\services\form_presets;app\services\form_presets" --add-data "%ROOT%\THIRD-PARTY-NOTICES.txt;." --collect-submodules app --collect-submodules uvicorn --collect-submodules keyring --copy-metadata keyring --collect-submodules win32ctypes %EXTRA% "%ROOT%\backend\formcraft_engine.py"
if errorlevel 1 exit /b 1
dist-engine\formcraft-engine\formcraft-engine.exe --selfcheck
if errorlevel 1 exit /b 1
if not exist "%ROOT%\src-tauri\binaries" mkdir "%ROOT%\src-tauri\binaries"
copy /y dist-engine\formcraft-engine\formcraft-engine.exe "%ROOT%\src-tauri\binaries\formcraft-engine-%TRIPLE%.exe" >nul
if errorlevel 1 exit /b 1
if exist "%ROOT%\src-tauri\binaries\formcraft-engine-files" rmdir /s /q "%ROOT%\src-tauri\binaries\formcraft-engine-files"
xcopy /e /i /q /y dist-engine\formcraft-engine\formcraft-engine-files "%ROOT%\src-tauri\binaries\formcraft-engine-files" >nul
if errorlevel 1 exit /b 1
echo {"jsonrpc":"2.0","id":1,"method":"ping"}| dist-engine\formcraft-engine\formcraft-engine.exe run mcp --user-data-dir "%TEMP%\formcraft-mcp-smoke" | findstr /c:"\"id\"" >nul
set "SMOKE=%ERRORLEVEL%"
if exist "%TEMP%\formcraft-mcp-smoke" rmdir /s /q "%TEMP%\formcraft-mcp-smoke"
if not "%SMOKE%"=="0" goto nosmoke
echo [formcraft] sidecar ready: %ROOT%\src-tauri\binaries\formcraft-engine-%TRIPLE%.exe and the folder formcraft-engine-files beside it
exit /b 0

:nosmoke
echo [formcraft] error: engine mcp mode did not answer a ping
exit /b 1
:nobodies
echo [formcraft] error: the character engine did not build; set FORMCRAFT_NO_CHARACTERS=1 to freeze an engine without it
exit /b 1
:novenv
echo [formcraft] error: backend venv missing, run formcraft.bat install
exit /b 1
:nopyi
echo [formcraft] error: PyInstaller missing, run formcraft.bat install-desktop
exit /b 1
:noentry
echo [formcraft] error: backend\formcraft_engine.py not found
exit /b 1
:norustc
echo [formcraft] error: rustc not found, install Rust or set FORMCRAFT_TARGET
exit /b 1
:havemaps
echo [formcraft] error: frontend\dist still holds source maps, which the engine must not ship
exit /b 1
