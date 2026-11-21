#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT" || exit 1

echo "=================================================="
echo "  Antigravity 简体中文汉化包 - macOS 一键安装"
echo "=================================================="
echo "项目目录: $ROOT"
echo

bash "$ROOT/setup.sh" "$@"
STATUS=$?

echo
if [ "$STATUS" -eq 0 ]; then
  echo "[完成] Antigravity 简体中文汉化包安装成功！"
  echo "以后直接从 Dock / 启动台正常打开 Antigravity 即可自动加载中文界面。"
  echo "如需状态诊断请双击 doctor.command；如需卸载回滚请双击 uninstall.command。"
else
  echo "[提示] 安装未完成，请查看上方提示或参阅 docs/TROUBLESHOOTING.md。"
fi

if [ -t 0 ]; then
  printf "按回车键 (Return) 关闭此窗口..."
  read -r _
fi

exit "$STATUS"
