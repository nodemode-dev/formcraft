@echo off
setlocal EnableExtensions
set "FORMCRAFT_CALLER_DIR=%CD%"
cd /d "%~dp0"
set "CMD=%~1"
if "%CMD%"=="" set "CMD=boot"
set "ARG2=%~2"
set "REST="
set "SKIP=0"
if /i "%CMD%"=="desktop" set "SKIP=1"
if /i "%CMD%"=="--mcp" set "CMD=mcp"
if /i "%CMD%"=="run" if /i "%ARG2%"=="mcp" ( set "SKIP=1" & set "CMD=mcp" )
:collect
shift
if "%~1"=="" goto collected
if "%SKIP%"=="1" goto skipone
set REST=%REST% %1
goto collect
:skipone
set "SKIP=0"
goto collect
:collected
if /i "%CMD%"=="boot" goto do_boot
if /i "%CMD%"=="dev" goto do_boot
if /i "%CMD%"=="install" goto do_install
if /i "%CMD%"=="characters" goto do_characters
if /i "%CMD%"=="install-desktop" goto do_install_desktop
if /i "%CMD%"=="engine" goto do_engine
if /i "%CMD%"=="backend" goto do_engine
if /i "%CMD%"=="frontend" goto do_frontend
if /i "%CMD%"=="build" goto do_build
if /i "%CMD%"=="freeze" goto do_freeze
if /i "%CMD%"=="desktop" goto do_desktop
if /i "%CMD%"=="selfcheck" goto do_selfcheck
if /i "%CMD%"=="test" goto do_test
if /i "%CMD%"=="mcp" goto do_mcp
if /i "%CMD%"=="agents" goto do_agents
if /i "%CMD%"=="version" goto do_version
if /i "%CMD%"=="--version" goto do_version
if /i "%CMD%"=="-V" goto do_version
if /i "%CMD%"=="help" goto usage
if /i "%CMD%"=="-h" goto usage
if /i "%CMD%"=="--help" goto usage
echo [formcraft] unknown command: %CMD%
echo.
call :usage_text
exit /b 2

:do_boot
call setup\boot_all.bat%REST%
exit /b %errorlevel%

:do_install
call setup\install_all.bat%REST%
exit /b %errorlevel%

:do_characters
call setup\engine_build.bat%REST%
exit /b %errorlevel%

:do_install_desktop
call setup\install_desktop.bat%REST%
exit /b %errorlevel%

:do_engine
call setup\boot_backend.bat%REST%
exit /b %errorlevel%

:do_frontend
call setup\boot_frontend.bat%REST%
exit /b %errorlevel%

:do_build
call setup\build_frontend.bat%REST%
exit /b %errorlevel%

:do_freeze
call setup\freeze_backend.bat%REST%
exit /b %errorlevel%

:do_desktop
if /i "%ARG2%"=="build" goto do_desktop_build
echo [formcraft] unknown desktop command: %ARG2% - use: desktop build
echo.
call :usage_text
exit /b 2

:do_desktop_build
call setup\desktop_build.bat%REST%
exit /b %errorlevel%

:do_selfcheck
call setup\selfcheck.bat%REST%
exit /b %errorlevel%

:do_test
call setup\test.bat%REST%
exit /b %errorlevel%

:do_mcp
call setup\mcp.bat%REST%
exit /b %errorlevel%

:do_agents
call setup\agents.bat%REST%
exit /b %errorlevel%

:do_version
call setup\version.bat%REST%
exit /b %errorlevel%

:usage
call :usage_text
exit /b 0

:usage_text
echo formcraft.bat [command] [options]
echo.
echo   boot [--desktop]    engine (8400) and Vite (5400) in dev mode, each in its own window; --desktop opens the window (it loads the engine-served frontend\dist, built once if missing)
echo   install [--lite]    backend venv with pip install, the character engine where Rust is installed, then frontend npm install (--lite leaves the character engine out)
echo   characters          build the character engine (Rust) into the backend venv; FORM3D_ARCHIVE names a local form3d pack
echo   install-desktop     check Rust, install PyInstaller into the venv, add the Tauri CLI to frontend only if missing
echo   engine              boot the engine only
echo   frontend            boot Vite only
echo   build               production build of the frontend into frontend\dist
echo   freeze              freeze the engine into src-tauri\binaries
echo   desktop build [--config FILE] [--target TRIPLE]   build the frontend, freeze the engine, then tauri build
echo   selfcheck           engine --selfcheck and the frontend typecheck
echo   test [interface^|engine]   run the tests: interface (vitest), engine (pytest), or both when no layer is given
echo   run mcp [--attach] [--root DIR] [--read-root DIR] [--where]   MCP server on stdio for agents (mcp alone works too)
echo   run mcp --check     print the MCP server's name, version and number of tools, then stop
echo   agents install^|sync   set up Claude Code, Codex, Cursor, Antigravity and Grok for formcraft (install, --dry-run shows what), or mirror the skills and write agents\manifest.json (sync, --check changes nothing)
echo   version             every version site and whether they agree
echo   help                this text
exit /b 0
