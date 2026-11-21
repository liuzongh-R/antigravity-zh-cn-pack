# Antigravity 简体中文汉化包（Windows & macOS 双平台版 v0.5.0）

无需修改官方 `Antigravity.exe` / `Antigravity.app` 安装文件，无需单独安装 Node.js（自动优先使用系统 Node.js 22+，未安装时自动复用 Antigravity 内置 Electron Node 运行时），全程离线可装、一键可回滚。

## 核心特性（v0.5.0）

- **智能体思考过程（Thinking）汉化**：内置 `rules/AGENTS.md` Always-On 全局规则与 `antigravity-zh-cn` 技能，引导模型在内部思考（Chain of Thought）与正式回复中默认使用简体中文，同时汉化思考折叠栏（`思考中...`、`思考过程`、`已思考 X 秒`、`思考深度`）。
- **全量小菜单深度汉化**：覆盖 1,740+ 精确 UI 词条与 110+ 动态匹配模式，全面补齐步骤折叠栏、右键菜单、分屏菜单、标签页菜单、侧边栏分组/筛选/排序菜单、分支会话（Fork）、旁路提问（Side Question）、自动化与协同团队（Swarm）菜单，支持大小写变体与省略号（`...` / `…`）自动兼容。
- **Windows + macOS 双端原生适配**：Windows 提供 `.bat` 双击三件套，macOS 提供 `.command` 双击三件套与 `setup.sh` 离线零依赖安装。

## Windows 一键安装步骤

1. 将本压缩包解压到任意英文或中文目录（建议解压后再运行，不要在压缩包预览窗口里直接双击）。
2. 双击根目录中的 **`install-windows.bat`**（一键安装）。
   - 若希望仅安装更新而不立即拉起/重启应用，可在终端运行：`powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -NoLaunch`。
3. 安装脚本会自动完成：
   - 检测本机 `Antigravity.exe` 路径与运行时；
   - 将汉化插件与中文思考规则安装到 `%USERPROFILE%\.gemini\config\plugins\antigravity-zh-cn-pack`；
   - 自动备份 `%USERPROFILE%\.gemini\config\config.json` 并启用 `antigravity-zh-cn-pack/ui-localizer` 边车进程。

## 日常使用（普通图标自动加载）

安装完成后，以后直接从**开始菜单、任务栏或桌面默认图标**打开 Antigravity 即可：

- `language_server` 会自动拉起本地汉化边车进程；
- 若检测到是刚从普通图标打开的新会话（未开启调试端口），边车进程会通过无黑框后台辅助脚本向应用发送优雅关闭信号（不强杀），待释放单实例锁后自动以 `--remote-debugging-address=127.0.0.1 --remote-debugging-port=<空闲环回端口>` 重新打开并完成汉化；
- 仅连接本机 Antigravity 自己的环回端口与 Hub 页面，绝不翻译外部浏览器、其他应用、代码块、终端或用户输入内容。

## 状态诊断与一键卸载

- **状态诊断**：双击 **`doctor-windows.bat`**，检查版本、边车状态、DevTools 端口与词库注入情况。
- **一键卸载 / 回滚**：双击 **`uninstall-windows.bat`**，自动停用 `config.json` 中的汉化边车、停止后台进程并清理插件目录；随后正常退出重开 Antigravity 即可恢复英文界面。
