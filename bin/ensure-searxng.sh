#!/usr/bin/env bash
# Install a local SearXNG service for web search. Linux only.
# Search still works through the fallback engines if this install does not finish.
set -euo pipefail

unset PYTHONHOME PYTHONPATH PYTHONNOUSERSITE || true
unset LD_LIBRARY_PATH GI_TYPELIB_PATH GDK_PIXBUF_MODULEDIR GDK_PIXBUF_MODULE_FILE || true
if [[ -n "${APPDIR:-}" && -n "${PATH:-}" ]]; then
  bundled_bin="${APPDIR%/}/usr/bin"
  PATH=":${PATH}:"
  PATH="${PATH//:$bundled_bin:/:}"
  PATH="${PATH#:}"
  PATH="${PATH%:}"
  export PATH
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SEARX_DIR="$ROOT/data/searxng"
SRC="$SEARX_DIR/src"
VENV="$SEARX_DIR/venv"
SETTINGS="$SEARX_DIR/settings.yml"
PORT_FILE="$SEARX_DIR/port"

if [[ "$(uname -s)" != "Linux" ]]; then
  exit 0
fi

run_root() {
  if [[ "$(id -u)" -eq 0 ]]; then
    "$@"
    return
  fi
  if sudo -n true 2>/dev/null; then
    sudo -n "$@"
    return
  fi
  if [[ -t 0 ]]; then
    sudo "$@"
    return
  fi
  if command -v pkexec >/dev/null 2>&1; then
    pkexec env DEBIAN_FRONTEND="${DEBIAN_FRONTEND:-noninteractive}" "$@"
    return
  fi
  return 1
}

python_bin() {
  if [[ -x /usr/bin/python3 ]]; then
    echo /usr/bin/python3
    return 0
  fi
  if command -v python3 >/dev/null 2>&1; then
    command -v python3
    return 0
  fi
  return 1
}

port_busy() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

searx_up() {
  local port="$1"
  command -v curl >/dev/null 2>&1 || return 1
  curl -fsS --max-time 2 "http://127.0.0.1:${port}/healthz" >/dev/null 2>&1 && return 0
  curl -fsS --max-time 3 "http://127.0.0.1:${port}/search?q=searxng&format=json" >/dev/null 2>&1
}

pick_port() {
  local current="" candidate
  if [[ -f "$PORT_FILE" ]]; then
    current="$(tr -d '[:space:]' < "$PORT_FILE" || true)"
  fi
  if [[ "$current" =~ ^[0-9]+$ ]] && { searx_up "$current" || ! port_busy "$current"; }; then
    echo "$current"
    return 0
  fi
  for candidate in $(seq 8888 8988); do
    if ! port_busy "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

existing_secret() {
  local secret=""
  if [[ -f "$SETTINGS" ]]; then
    secret="$(awk '/^[[:space:]]*secret_key:/{gsub(/"/, "", $2); print $2; exit}' "$SETTINGS" || true)"
  fi
  if [[ -n "$secret" && "$secret" != "ultrasecretkey" ]]; then
    echo "$secret"
    return 0
  fi
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
    return 0
  fi
  "$(python_bin)" -c 'import secrets; print(secrets.token_hex(32))'
}

install_packages() {
  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    run_root bash -c 'export DEBIAN_FRONTEND=noninteractive; apt-get update && apt-get install -y python3-venv python3-dev python3-pip git build-essential libxslt1-dev zlib1g-dev libffi-dev libssl-dev' || return 1
    return 0
  fi
  if command -v dnf >/dev/null 2>&1; then
    run_root dnf install -y python3-devel python3-pip git gcc libxml2-devel libxslt-devel zlib-devel libffi-devel openssl-devel || return 1
    return 0
  fi
  if command -v pacman >/dev/null 2>&1; then
    run_root pacman -Sy --needed --noconfirm python python-pip git base-devel libxml2 libxslt || return 1
    return 0
  fi
  echo "Install Python venv, git, and the SearXNG build packages, then run this again." >&2
  return 1
}

venv_ready() {
  local py status
  py="$(python_bin || true)"
  [[ -n "$py" ]] || return 1
  if command -v apt-get >/dev/null 2>&1 && command -v dpkg-query >/dev/null 2>&1; then
    status="$(dpkg-query -W -f='${Status}' python3-venv 2>/dev/null || true)"
    if [[ "$status" != "install ok installed" ]]; then
      return 1
    fi
  fi
  "$py" -c 'import ensurepip, venv' >/dev/null 2>&1 || return 1
  "$py" -m venv -h >/dev/null 2>&1 || return 1
  return 0
}

need_packages() {
  local py
  py="$(python_bin || true)"
  [[ -n "$py" ]] || return 0
  venv_ready || return 0
  command -v git >/dev/null 2>&1 || return 0
  command -v gcc >/dev/null 2>&1 || return 0
  return 1
}

searx_installed() {
  [[ -x "$VENV/bin/python" && -f "$SRC/searx/webapp.py" && -f "$SETTINGS" && -f "$PORT_FILE" ]]
}

write_settings() {
  local secret="$1"
  local port="$2"
  cat > "$SETTINGS" <<EOF
use_default_settings:
  engines:
    keep_only:
      - brave
      - duckduckgo
      - wikipedia
      - github
      - arxiv
      - stackoverflow

general:
  debug: false
  instance_name: "Danaco Search"

search:
  safe_search: 0
  autocomplete: ""
  formats:
    - html
    - json

server:
  secret_key: "${secret}"
  limiter: false
  public_instance: false
  bind_address: "127.0.0.1"
  port: ${port}
  image_proxy: false

engines:
  - name: brave
    disabled: false
  - name: duckduckgo
    disabled: false
  - name: wikipedia
    disabled: false
    display_type:
      - infobox
      - list
  - name: github
    disabled: false
    categories:
      - it
      - repos
      - general
  - name: arxiv
    disabled: false
    categories:
      - science
      - scientific publications
      - general
  - name: stackoverflow
    disabled: false
    categories:
      - it
      - q&a
      - general
EOF
}

mkdir -p "$SEARX_DIR"

if need_packages; then
  echo "Installing packages for local search."
  if ! install_packages; then
    echo "Local SearXNG was not installed. Web search will use the fallback engines." >&2
    exit 1
  fi
  if need_packages; then
    echo "Local search packages are still missing. Web search will use the fallback engines." >&2
    exit 1
  fi
fi

PY="$(python_bin || true)"
if [[ -z "$PY" ]]; then
  echo "Python 3 is missing. Local SearXNG was not installed. Web search will use the fallback engines." >&2
  exit 1
fi

if [[ ! -f "$SRC/searx/webapp.py" ]]; then
  echo "Fetching SearXNG."
  rm -rf "$SRC"
  if ! git clone --depth 1 https://github.com/searxng/searxng.git "$SRC"; then
    echo "Could not fetch SearXNG. Web search will use the fallback engines." >&2
    exit 1
  fi
fi

if [[ ! -f "$SRC/LICENSE" ]]; then
  echo "The SearXNG license file is missing. Web search will use the fallback engines." >&2
  exit 1
fi

if [[ ! -x "$VENV/bin/python" ]]; then
  echo "Creating the SearXNG Python environment."
  if ! "$PY" -m venv "$VENV"; then
    echo "Could not create the SearXNG Python environment. Web search will use the fallback engines." >&2
    exit 1
  fi
fi

if ! "$VENV/bin/python" -c 'import searx' >/dev/null 2>&1; then
  echo "Installing SearXNG into its own environment."
  if ! "$VENV/bin/pip" install -U pip setuptools wheel; then
    echo "Could not prepare the SearXNG Python environment. Web search will use the fallback engines." >&2
    exit 1
  fi
  if [[ -f "$SRC/requirements.txt" ]] && ! "$VENV/bin/pip" install -r "$SRC/requirements.txt"; then
    echo "Could not install SearXNG requirements. Web search will use the fallback engines." >&2
    exit 1
  fi
  if ! "$VENV/bin/pip" install --use-pep517 --no-build-isolation -e "$SRC"; then
    if ! "$VENV/bin/pip" install -e "$SRC"; then
      echo "Could not install SearXNG. Web search will use the fallback engines." >&2
      exit 1
    fi
  fi
fi

PORT="$(pick_port || true)"
if [[ -z "$PORT" ]]; then
  echo "No free localhost port for SearXNG. Web search will use the fallback engines." >&2
  exit 1
fi

SECRET="$(existing_secret)"
write_settings "$SECRET" "$PORT"
printf '%s\n' "$PORT" > "$PORT_FILE"
if ! searx_installed; then
  echo "Local SearXNG was not installed. Web search will use the fallback engines." >&2
  exit 1
fi
echo "Local SearXNG is ready on 127.0.0.1:${PORT}."
exit 0
