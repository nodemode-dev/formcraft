#!/usr/bin/env bash
# shellcheck disable=SC2034
FORMCRAFT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export FORMCRAFT_ROOT
FORMCRAFT_ENGINE_PORT="${FORMCRAFT_PORT:-8400}"
FORMCRAFT_VITE_PORT=5400
FORMCRAFT_ASGI="app.main:app"
FORMCRAFT_ENGINE_ENTRY="formcraft_engine.py"
FORMCRAFT_ENGINE_NAME="formcraft-engine"
FORMCRAFT_TAURI_CLI_VERSION="2.12.4"
FORMCRAFT_APT_PACKAGES="libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf pkg-config"

fc_say() { printf '[formcraft] %s\n' "$*"; }
fc_die() { printf '[formcraft] error: %s\n' "$*" >&2; exit 1; }

fc_os() {
  case "$(uname -s 2>/dev/null)" in
    Darwin) echo macos ;;
    Linux) echo linux ;;
    MINGW*|MSYS*|CYGWIN*|*_NT-*) echo windows ;;
    *) echo unknown ;;
  esac
}

fc_exe() { if [ "$(fc_os)" = windows ]; then echo ".exe"; else echo ""; fi; }

fc_python() {
  local c v fallback="" fallback_v=""
  for c in python3.12 python3.14 python3.13 python3.11 python3 python; do
    command -v "$c" >/dev/null 2>&1 || continue
    v="$("$c" -c 'import sys; print(sys.version_info[0], sys.version_info[1])' 2>/dev/null)" || continue
    case "$v" in
      "3 12") echo "$c"; return 0 ;;
      "3 1"[1-9]|"3 "[2-9][0-9])
        if [ -z "$fallback" ]; then fallback="$c"; fallback_v="$("$c" -V 2>&1)"; fi ;;
    esac
  done
  [ -n "$fallback" ] || return 1
  printf '[formcraft] Python 3.12 was not found, using %s. 3.12 is the tested version.\n' "$fallback_v" >&2
  echo "$fallback"
}

fc_venv_activate() {
  local act="$FORMCRAFT_ROOT/backend/venv/bin/activate"
  [ -f "$act" ] || act="$FORMCRAFT_ROOT/backend/venv/Scripts/activate"
  [ -f "$act" ] || fc_die "backend venv missing, run ./formcraft install"
  # shellcheck disable=SC1090
  source "$act"
}

fc_node_ok() {
  command -v node >/dev/null 2>&1 && node -e 'const [m,n]=process.versions.node.split(".").map(Number);process.exit((m===20&&n>=19)||(m===22&&n>=12)||m>=23?0:1)' 2>/dev/null
}

fc_need_node() {
  fc_node_ok || fc_die "Node 20.19+ or 22.12+ is required (found: $(node -v 2>/dev/null || echo none))"
  command -v npm >/dev/null 2>&1 || fc_die "npm is required, it ships with Node"
}

fc_cargo_path() {
  if [ -d "$HOME/.cargo/bin" ]; then PATH="$HOME/.cargo/bin:$PATH"; fi
  export PATH
}

fc_rust_ok() {
  fc_cargo_path
  command -v cargo >/dev/null 2>&1 && command -v rustc >/dev/null 2>&1
}

fc_webkit_ok() {
  command -v pkg-config >/dev/null 2>&1 && pkg-config --exists webkit2gtk-4.1 2>/dev/null
}

fc_native_path() {
  if [ "$(fc_os)" = windows ] && command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s\n' "$1"; fi
}

fc_target_triple() {
  if [ -n "${FORMCRAFT_TARGET:-}" ]; then echo "$FORMCRAFT_TARGET"; return 0; fi
  command -v rustc >/dev/null 2>&1 || return 1
  rustc -vV | awk '/^host:/ {print $2}'
}

fc_tauri_bin() { printf '%s\n' "$FORMCRAFT_ROOT/frontend/node_modules/.bin/tauri"; }

fc_dev_sidecar() {
  local triple bin
  if [ "$(fc_os)" = macos ]; then
    if [ ! -d "$FORMCRAFT_ROOT/src-tauri/engine" ]; then
      mkdir -p "$FORMCRAFT_ROOT/src-tauri/engine"
      fc_say "created an empty src-tauri/engine folder so the dev shell compiles, desktop build freezes the real engine"
    fi
    return 0
  fi
  triple="$(fc_target_triple)" || fc_die "rustc not found, run ./formcraft install-desktop"
  bin="$FORMCRAFT_ROOT/src-tauri/binaries/${FORMCRAFT_ENGINE_NAME}-${triple}$(fc_exe)"
  if [ -n "$(fc_exe)" ] && [ ! -d "$FORMCRAFT_ROOT/src-tauri/binaries/${FORMCRAFT_ENGINE_NAME}-files" ]; then
    mkdir -p "$FORMCRAFT_ROOT/src-tauri/binaries/${FORMCRAFT_ENGINE_NAME}-files"
    : > "$FORMCRAFT_ROOT/src-tauri/binaries/${FORMCRAFT_ENGINE_NAME}-files/placeholder"
  fi
  if [ ! -e "$bin" ]; then
    mkdir -p "$FORMCRAFT_ROOT/src-tauri/binaries"
    : > "$bin"
    fc_say "created an empty placeholder src-tauri/binaries/$(basename "$bin") so the dev shell compiles, desktop build freezes the real engine"
  fi
}

fc_pyver() {
  python -c "import importlib.metadata as m; print(m.version('$1'))" 2>/dev/null || true
}

fc_http_ok() {
  python - "$1" <<'PY' 2>/dev/null
import sys
import urllib.request

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
try:
    with opener.open(sys.argv[1], timeout=2) as response:
        raise SystemExit(0 if 200 <= response.status < 300 else 1)
except Exception:
    raise SystemExit(1)
PY
}

fc_wait_http() {
  local url="$1" limit="$2" pid="$3" waited=0
  while [ "$waited" -lt "$limit" ]; do
    if fc_http_ok "$url"; then return 0; fi
    kill -0 "$pid" 2>/dev/null || return 2
    sleep 1
    waited=$((waited + 1))
  done
  return 1
}

fc_port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

fc_config_arg() {
  case "$1" in
    "{"*) printf '%s\n' "$1"; return 0 ;;
  esac
  if [ -n "${FORMCRAFT_CALLER_DIR:-}" ] && [ -f "$FORMCRAFT_CALLER_DIR/$1" ]; then
    printf '%s\n' "$FORMCRAFT_CALLER_DIR/$1"
  else
    printf '%s\n' "$1"
  fi
}
