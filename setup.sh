#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# Strip macOS quarantine attribute if downloaded from browser/chat and ensure scripts are executable
if command -v xattr >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine "$ROOT" 2>/dev/null || true
fi
chmod +x "$ROOT/setup.sh" "$ROOT/install.command" "$ROOT/doctor.command" "$ROOT/uninstall.command" 2>/dev/null || true

# Enrich PATH for Finder double-click (.command) sessions on macOS (Apple Silicon & Intel)
for candidate_dir in \
  "/opt/homebrew/bin" \
  "/usr/local/bin" \
  "$HOME/.volta/bin" \
  "$HOME/.fnm/current/bin" \
  "$HOME/Library/Application Support/fnm/current/bin" \
  "$HOME/.asdf/shims" \
  "$HOME/.local/share/mise/shims"; do
  if [ -d "$candidate_dir" ]; then
    export PATH="$candidate_dir:$PATH"
  fi
done

if [ -d "$HOME/.nvm/versions/node" ]; then
  NVM_LATEST_BIN="$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$NVM_LATEST_BIN" ] && [ -d "$NVM_LATEST_BIN" ]; then
    export PATH="$NVM_LATEST_BIN:$PATH"
  fi
fi

find_node_runtime() {
  if command -v node >/dev/null 2>&1; then
    local node_path
    node_path="$(command -v node)"
    local major
    major="$("$node_path" -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
    if [[ "$major" =~ ^[0-9]+$ ]] && [ "$major" -ge 22 ]; then
      NODE_BIN="$node_path"
      USE_ELECTRON_NODE=0
      return 0
    fi
  fi

  for ag_exe in \
    "${ANTIGRAVITY_EXE:-}" \
    "/Applications/Antigravity.app/Contents/MacOS/Antigravity" \
    "$HOME/Applications/Antigravity.app/Contents/MacOS/Antigravity"; do
    if [ -n "$ag_exe" ] && [ -x "$ag_exe" ]; then
      NODE_BIN="$ag_exe"
      USE_ELECTRON_NODE=1
      return 0
    fi
  done

  return 1
}

NODE_BIN=""
USE_ELECTRON_NODE=0

if ! find_node_runtime; then
  cat <<'EOF'
[antigravity-zh-cn-pack] 未找到 Antigravity.app 或 Node.js 22+。

请确保已安装 Antigravity 到 /Applications/Antigravity.app（或安装 Node.js 22+：brew install node / https://nodejs.org/），
然后重新双击 install.command 或运行：
  bash setup.sh
EOF
  exit 1
fi

if [ "$USE_ELECTRON_NODE" -eq 1 ]; then
  echo "[antigravity-zh-cn-pack] 使用 Antigravity 内置 Electron Node 运行时: $NODE_BIN"
  ELECTRON_RUN_AS_NODE=1 "$NODE_BIN" scripts/setup.mjs "$@"
else
  echo "[antigravity-zh-cn-pack] 使用系统 Node.js 运行时: $NODE_BIN ($("$NODE_BIN" -v 2>/dev/null || echo unknown))"
  "$NODE_BIN" scripts/setup.mjs "$@"
fi
