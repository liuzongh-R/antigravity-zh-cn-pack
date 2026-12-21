# 更新日志 (Changelog)

## 0.6.2 (2026-12-21)

### 模型列表与设置页模型分组小圆点悬停介绍全量汉化
- **补齐 2.42.0 模型小圆点（`ⓘ`）悬停说明与额度提示**：
  - `Gemini Carbon` 小圆点介绍：`For your hardest, long-horizon tasks` → `适用于最高难度、长周期的复杂任务`
  - `Gemini Hydrogen` 小圆点介绍：`The precursor to Helium for speed and efficiency` → `Helium 的前代模型，主打高速度与高效率`
  - `Orchestrator (Neon)` / `Orchestrator (Carbon)` 协调器模型小圆点说明、设置页“模型与用量”中模型分组小圆点提示（`Models within this group: ...` → `此分组包含的模型：...`）、思考力度（`Extra High` → `极高`）以及额度重置/升级提示。

## 0.6.1 (2026-12-21)

### Antigravity 2.42.0 全量小菜单、设置页与插件市场残留英文清零
- **实机全界面逐项排查补齐（+92 条精确词条 · +11 条动态模式，累计 3,048 精确短语 + 167 动态模式）**：
  - **小菜单与右键菜单**：补齐侧边栏 `Show N More`（`展开其余 N 项`）、左上角应用菜单 `Application Menu` / `Version x.y.z`（`版本 x.y.z`）、会话更多选项与右键菜单 `Mark Unread` / `Mark Read`（`标为未读` / `标为已读`）、底部模型选择器订阅卡片（`Higher limits on AI Ultra`、`Upgrade to AI Ultra`）及智能体运行中权限提示。
  - **设置页与自定义项**：补齐左侧搜索框（`Search settings`）、分组标题（`PREFERENCES` / `SYSTEM`）、通用页副标题、隐私与节日装饰选项（`Hide name and email`、`Seasonal touches`、`Small holiday details through Jan 1`）、Token 预算明细（`Skills: N tokens`、`Mcp Tools: N tokens`、`N / M tokens (P%)`）、数据收集提示，以及 `automation`、`document_deliverables`、`genie-4-live-world`、`swarm_pane`、`theme`、`antigravity-guide`、`conversations`、`gemini-api-dev`、`gemini-live-api-dev` 等 2.42.0 新增/更新的内置技能介绍。
  - **插件市场**：补齐 2.42.0 新增的机器人与硬件工程、科研套件（`CAD and Simulation`、`Robotics Simulation (MuJoCo)`、`Human-Robot Interaction`、`Mass Spectrometry`、`Structural Biology`、`Chemistry`）及 `Kling AI`、`Tripo 3D`、`CodeRabbit`、`Databricks`、`Zapier`、`mumo`、`Scriptivox`、`Obsidian`、`Adspirer` 等卡片介绍与隐私声明。

## 0.6.0 (2026-12-21)

### 适配 Antigravity 2.42.0+（Electron 44 / Chromium 152）
- **解决升级新版后全平台汉化失效的问题**：
  - Antigravity 2.42.0 将底层升级至 Electron 44.9.1 / Chromium 152。受 Chromium 136+ 上游安全变更影响，使用默认 Electron `userData` 目录时 `--remote-debugging-port` 会被静默忽略，导致本地汉化边车无法连接 CDP 端口。
  - **Windows & macOS 统一适配**：所有启动入口（`install-windows.ps1` 快捷方式配置、`scripts/setup.mjs`、`src/relaunch-helper.mjs`）现统一传入专用的非默认 `--user-data-dir`（Windows 为 `%APPDATA%\Antigravity-zh-cn`，macOS 为 `~/Library/Application Support/Antigravity-zh-cn`），并在首次创建时自动迁移窗口/偏好状态；所有聊天记录、登录凭据与插件数据均位于 `~/.gemini/`，100% 完整保留。
  - **自动更新后无缝恢复**：`src/sidecar.mjs` 新增 `hasCustomUserDataDir` 检测，在自动更新重启后未带 `--user-data-dir` 时也能触发安全交接恢复汉化；卸载脚本 `uninstall-windows.ps1` 同步清理 `--user-data-dir` 参数。
- **消除 `HostBridgeServer` 日志刷屏**：优化 `src/antigravity.mjs` 的 `discoverDebugPorts()`，当已配置调试端口但未监听时不再向内部 `HostBridgeServer` 端口盲发 `/json/version` 请求。

## 0.5.0 (2026-11-22)

### 核心新特性
- **思考过程（Thinking / 思维链）与工具摘要全程简中化**：新增 Antigravity 2.x 原生 Always-On 全局规则 `rules/AGENTS.md`（同步更新 `rules/zh-cn-agent.md` 与 `skills/antigravity-zh-cn/SKILL.md`），引导智能体在内部思考、工具调用摘要（`toolSummary`）、回复、执行计划、任务列表与产物标题中默认使用简体中文，同时严格保留代码、路径、命令、快捷键与模型名。
- **全界面深度汉化（2,955+ 精确词条 · 156+ 动态模式）**：
  - 完整汉化设置面板（含 `Orchestrator` 协调器设置、权限预设、终端自动执行与沙箱、浏览器子智能体、Cookie 与浏览数据、细粒度 GitHub 权限、语音音色、快捷键方案、实验标志与环境覆盖）及全部小字说明；
  - 完整汉化插件市场 9 大分类货架与 97+ 款官方/合作伙伴插件介绍，以及所有内置技能和斜杠命令介绍；
  - 完整汉化模型选择器中的各模型悬停介绍、标签徽章、思考力度（Thinking effort）说明、每日/每周限额与重置倒计时；
  - 同步支持注入并汉化 `plugin://` 协同团队（Swarm）侧边面板。
- **右键菜单完整汉化（引擎 `v9`）**：在不修改官方应用包的前提下，运行时自动启用 Antigravity 官方内置 Base UI 右键菜单并实时汉化全部右键菜单项（卸载/停用时自动还原）。
- **防半中半英保护机制**：修复宽泛动词正则模式（`Configure`/`Open`/`Enable`/`Toggle` 等）导致未收录长句变成半中半英的问题，并内置半中半英 DOM 自动复原逻辑。

### 关键修复
- **修复 Windows 重启电脑后打开英文并反复闪退的问题**：
  - 在 `src/sidecar.mjs` 中，Windows 端改用 WMI `Win32_Process.Create` 拉起 `relaunch-helper.mjs`，彻底脱离 `Antigravity.exe` / `language_server` 的 Windows Job Object（`KILL_ON_JOB_CLOSE`），解决关窗重启时 helper 被连坐杀死导致的闪退；
  - 在 `evaluateAutoHandoff` 熔断器中补全 `'launching'` 状态，彻底杜绝异常场景下的循环重启；
  - 在 `scripts/install-windows.ps1` 中自动为桌面、开始菜单与任务栏快捷方式注入 `--remote-debugging-address=127.0.0.1 --remote-debugging-port=9222`（并在 `scripts/uninstall-windows.ps1` 卸载时自动清理还原），实现重启电脑后直接双击图标秒开中文。

### 跨平台与打包优化
- **Windows / macOS 独立分包发布**：`scripts/package-release.mjs` 分别构建 `antigravity-zh-cn-pack-0.5.0-windows.zip` 与 `antigravity-zh-cn-pack-0.5.0-macos.zip`，各自仅保留对应平台脚本，内置纯 Node.js ZIP 打包器为 macOS `.command`/`.sh` 自动写入 Unix `0755` 权限位并统一 `LF` 换行符。
- **macOS 零依赖开箱即用**：同时支持 Apple Silicon（`arm64`）与 Intel（`x64`），未安装 Node.js 22+ 时自动复用 `Antigravity.app` 内置运行时（`ELECTRON_RUN_AS_NODE=1`），全程支持离线安装。

## 0.4.0

- 新增 Windows 一键安装/诊断/卸载脚本（`install-windows.bat`、`doctor-windows.bat`、`uninstall-windows.bat`）与本地环回自动切换。
- 适配 Antigravity 2.34.0 词库。
