#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT" || exit 1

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

NODE_BIN=""
USE_ELECTRON=0
if command -v node >/dev/null 2>&1; then
  NP="$(command -v node)"
  MAJOR="$("$NP" -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
  if [[ "$MAJOR" =~ ^[0-9]+$ ]] && [ "$MAJOR" -ge 22 ]; then
    NODE_BIN="$NP"
  fi
fi

if [ -z "$NODE_BIN" ]; then
  for ag_exe in \
    "${ANTIGRAVITY_EXE:-}" \
    "/Applications/Antigravity.app/Contents/MacOS/Antigravity" \
    "$HOME/Applications/Antigravity.app/Contents/MacOS/Antigravity"; do
    if [ -n "$ag_exe" ] && [ -x "$ag_exe" ]; then
      NODE_BIN="$ag_exe"
      USE_ELECTRON=1
      break
    fi
  done
fi

if [ -z "$NODE_BIN" ]; then
  echo "[错误] 未找到 Node.js 22+ 或 Antigravity.app。"
  exit 1
fi

echo "正在卸载 Antigravity 简体中文汉化包并恢复英文默认设置..."
if [ "$USE_ELECTRON" -eq 1 ]; then
  ELECTRON_RUN_AS_NODE=1 "$NODE_BIN" "$ROOT/scripts/uninstall.mjs" "$@"
else
  "$NODE_BIN" "$ROOT/scripts/uninstall.mjs" "$@"
fi
STATUS=$?

echo
if [ "$STATUS" -eq 0 ]; then
  echo "[完成] 已卸载简中包。请正常退出并重新打开 Antigravity 即可恢复英文界面。"
fi

if [ -t 0 ]; then
  printf "按回车键 (Return) 关闭此窗口..."
  read -r _
fi
exit "$STATUS"
