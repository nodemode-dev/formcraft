@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "ROOT=%CD%"
set "DESKTOP="
:parse
if "%~1"=="" goto parsed
if /i "%~1"=="--desktop" goto flag_desktop
echo [formcraft] error: unknown boot option: %~1 - only --desktop is accepted
exit /b 2
:flag_desktop
set "DESKTOP=1"
shift
goto parse
:parsed
if not exist backend\venv\Scripts\activate.bat goto novenv
if not exist frontend\node_modules goto nodeps
if not defined DESKTOP goto skiptauri
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>nul
if errorlevel 1 goto norust
if not exist frontend\node_modules\.bin\tauri.cmd goto notauri
for /f "tokens=2" %%t in ('rustc -vV ^| findstr /b "host:"') do set "HOSTTRIPLE=%%t"
if not defined HOSTTRIPLE goto norust
if not exist src-tauri\binaries mkdir src-tauri\binaries
if not exist src-tauri\binaries\formcraft-engine-files ( mkdir src-tauri\binaries\formcraft-engine-files & type nul > src-tauri\binaries\formcraft-engine-files\placeholder )
if exist "src-tauri\binaries\formcraft-engine-%HOSTTRIPLE%.exe" goto havesidecar
type nul > "src-tauri\binaries\formcraft-engine-%HOSTTRIPLE%.exe"
echo [formcraft] created an empty placeholder src-tauri\binaries\formcraft-engine-%HOSTTRIPLE%.exe so the dev shell compiles, desktop build freezes the real engine
:havesidecar
if exist frontend\dist\index.html goto havedist
echo [formcraft] frontend\dist is missing and the window loads the engine-served build, building it once
call setup\build_frontend.bat
if errorlevel 1 exit /b 1
:havedist
:skiptauri
set "FORMCRAFT_DEV=1"
if not defined FORMCRAFT_PORT set "FORMCRAFT_PORT=8400"
set "FORMCRAFT_VITE_PORT=5400"
set "FORMCRAFT_BACKEND_PORT=%FORMCRAFT_PORT%"
if defined DESKTOP if not "%FORMCRAFT_PORT%"=="8400" goto desktopport
if not defined FORMCRAFT_BOOT_WAIT set "FORMCRAFT_BOOT_WAIT=60"
netstat -ano | findstr /r /c:":%FORMCRAFT_PORT% .*LISTENING" >nul
if not errorlevel 1 goto busyengine
netstat -ano | findstr /r /c:":%FORMCRAFT_VITE_PORT% .*LISTENING" >nul
if not errorlevel 1 goto busyvite

set "ENGINE_PID="
set "VITE_PID="
for /f "usebackq delims=" %%p in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\setup\spawn.ps1" "%ROOT%\setup\boot_backend.bat"`) do set "ENGINE_PID=%%p"
if not defined ENGINE_PID goto spawnfail
for /f "usebackq delims=" %%p in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\setup\spawn.ps1" "%ROOT%\setup\boot_frontend.bat"`) do set "VITE_PID=%%p"
if not defined VITE_PID goto spawnfail

echo [formcraft] starting the engine on http://127.0.0.1:%FORMCRAFT_PORT% and Vite on http://localhost:%FORMCRAFT_VITE_PORT%
set /a WAITED=0
:waitengine
curl.exe -s -f -o nul --max-time 2 http://127.0.0.1:%FORMCRAFT_PORT%/api/health
if not errorlevel 1 goto engineup
set /a WAITED+=1
if %WAITED% geq %FORMCRAFT_BOOT_WAIT% goto enginefail
ping -n 2 127.0.0.1 >nul
goto waitengine
:engineup
set /a WAITED=0
:waitvite
curl.exe -s -f -o nul --max-time 2 http://localhost:%FORMCRAFT_VITE_PORT%/
if not errorlevel 1 goto viteup
set /a WAITED+=1
if %WAITED% geq %FORMCRAFT_BOOT_WAIT% goto vitefail
ping -n 2 127.0.0.1 >nul
goto waitvite
:viteup
echo [formcraft] ready
echo [formcraft]   engine   http://127.0.0.1:%FORMCRAFT_PORT%/api/health
if defined DESKTOP goto rundesktop
echo [formcraft]   open     http://localhost:%FORMCRAFT_VITE_PORT%/  - add --desktop to open the window instead
echo [formcraft] press any key here to stop the engine and Vite, or close their two windows
pause >nul
set "CODE=0"
goto stopall

:rundesktop
echo [formcraft]   frontend http://localhost:%FORMCRAFT_VITE_PORT%/
echo [formcraft] opening the desktop window, close it to stop everything
call frontend\node_modules\.bin\tauri.cmd dev
set "CODE=%errorlevel%"
goto stopall

:stopall
taskkill /PID %ENGINE_PID% /T /F >nul 2>nul
taskkill /PID %VITE_PID% /T /F >nul 2>nul
echo [formcraft] stopped
exit /b %CODE%

:enginefail
echo [formcraft] error: the engine did not answer /api/health within %FORMCRAFT_BOOT_WAIT% seconds, see its window
set "CODE=1"
goto stopall
:vitefail
echo [formcraft] error: Vite did not answer within %FORMCRAFT_BOOT_WAIT% seconds, see its window
set "CODE=1"
goto stopall
:spawnfail
echo [formcraft] error: could not start the engine and Vite windows
set "CODE=1"
if defined ENGINE_PID goto stopall
exit /b 1

:novenv
echo [formcraft] error: backend venv missing, run formcraft.bat install
exit /b 1
:nodeps
echo [formcraft] error: frontend dependencies missing, run formcraft.bat install
exit /b 1
:norust
echo [formcraft] error: Rust is not installed, run formcraft.bat install-desktop
exit /b 1
:notauri
echo [formcraft] error: the Tauri CLI is missing, run formcraft.bat install-desktop
exit /b 1
:desktopport
echo [formcraft] error: --desktop attaches to the engine on port 8400, clear FORMCRAFT_PORT
exit /b 1
:busyengine
echo [formcraft] error: port %FORMCRAFT_PORT% is already in use, stop the other process first
exit /b 1
:busyvite
echo [formcraft] error: port %FORMCRAFT_VITE_PORT% is already in use, stop the other process first
exit /b 1
