@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "CHECK="
set "DESKTOP="
set "PASS="
set "FAIL="
:parse
if "%~1"=="" goto parsed
if /i "%~1"=="--check" goto flag_check
if /i "%~1"=="--desktop" goto flag_desktop
if /i "%~1"=="--lite" goto flag_lite
if /i "%~1"=="--help" goto usage
if /i "%~1"=="-h" goto usage
echo [formcraft] error: unknown option: %~1 - use --lite, --desktop, --check
exit /b 2
:flag_check
set "CHECK=1"
shift
goto parse
:flag_desktop
set "DESKTOP=1"
shift
goto parse
:flag_lite
set "PASS= --lite"
shift
goto parse
:usage
echo usage: formcraft_oc_install.bat [--lite] [--desktop] [--check]
echo   checks git, Python 3.11+, Node 20.19+ or 22.12+ and npm, then runs formcraft.bat install
echo   --desktop  also require Rust and run formcraft.bat install-desktop
echo   --check    check the prerequisites and stop
exit /b 0

:parsed
echo [formcraft] prerequisites - windows
where git >nul 2>nul
if errorlevel 1 (call :fail "git" "install it from https://git-scm.com") else (call :ok "git")
call setup\find_python.bat
if defined FC_PY (call :ok "python via %FC_PY%") else (call :fail "python" "Python 3.11 or newer is required")
where node >nul 2>nul
if errorlevel 1 goto badnode
node -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit((m===20&&n>=19)||(m===22&&n>=12)||m>=23?0:1)" >nul 2>nul
if errorlevel 1 goto badnode
for /f "delims=" %%v in ('node -v') do call :ok "node %%v"
goto nodedone
:badnode
call :fail "node" "Node 20.19 or 22.12 or newer is required"
:nodedone
where npm >nul 2>nul
if errorlevel 1 (call :fail "npm" "it ships with Node") else (call :ok "npm")
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>nul
if errorlevel 1 goto norust
for /f "tokens=2" %%v in ('rustc --version') do call :ok "rust %%v"
goto rustdone
:norust
if defined DESKTOP (call :fail "rust" "install it from https://rustup.rs") else (call :note "rust" "install it from https://rustup.rs, only needed for desktop builds")
:rustdone
if defined DESKTOP call :note "desktop" "also needs the Visual Studio Build Tools with the C++ workload and WebView2"
if defined FAIL goto prereqfail
if defined CHECK goto ready
call setup\install_all.bat%PASS%
if errorlevel 1 exit /b 1
if defined DESKTOP call setup\install_desktop.bat
exit /b %errorlevel%

:ready
echo [formcraft] prerequisites ready
exit /b 0

:prereqfail
echo [formcraft] error: fix the FAIL lines above and run this again
exit /b 1

:ok
echo   ok     %~1
exit /b 0

:fail
echo   FAIL   %~1 - %~2
set "FAIL=1"
exit /b 0

:note
echo   note   %~1 - %~2
exit /b 0
