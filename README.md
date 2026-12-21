# Antigravity 简中汉化包 (`antigravity-zh-cn-pack`)

> 为 **Google Antigravity 2.x** 智能体模式提供全界面简体中文汉化与中文思考过程（Thinking / 思维链）引导，支持 **Windows (`x64` / `arm64`)** 与 **macOS (`Apple Silicon` / `Intel`)**，零侵入官方应用包、一键安装与可回滚卸载。

[![Version](https://img.shields.io/badge/version-0.6.0-blue.svg)](https://github.com/liuzongh-R/antigravity-zh-cn-pack/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey.svg)](https://github.com/liuzongh-R/antigravity-zh-cn-pack/releases)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

---

## 核心特性

### 1. 思考过程（Thinking）与工具步骤全程简体中文
- 内置 Antigravity 2.x 原生识别的 Always-On 全局规则（`rules/AGENTS.md`、`rules/zh-cn-agent.md`）、技能（`skills/antigravity-zh-cn/SKILL.md`）与钩子（`hooks/zh-cn-agent-policy.mjs`）。
- 引导模型在**内部思考（Thinking / 思维链）**、**工具调用摘要（`toolSummary`）**、最终回复、执行计划、任务列表及产物标题中默认使用自然、准确的简体中文。
- 严格保留代码块、文件路径、终端命令、快捷键（如 `Ctrl+Shift+P`）、API 名称、JSON 键名与品牌/模型名称，避免过度翻译。

### 2. 全界面深度汉化（2,955+ 精确词条 · 156+ 动态模式）
- **设置面板与小字说明**：完整覆盖通用设置、权限与沙箱、浏览器子智能体、`Orchestrator` 协调器设置、GitHub 细粒度权限、快捷键方案、语音音色、实验标志等标题与全部小字描述。
- **插件与插件市场**：完整汉化插件市场 9 大分类货架与 97+ 款官方/合作伙伴插件简介，以及所有内置技能和斜杠命令说明。
- **模型选择器**：覆盖各模型的悬停介绍（`tagDescription`）、标签徽章、思考力度（Thinking effort）说明、每日/每周配额及重置倒计时。
- **右键菜单完整汉化**：无需修改官方应用包，运行时自动启用 Antigravity 内置 Base UI 右键菜单并完成实时汉化，卸载后自动恢复默认行为。
- **内置面板支持**：同步注入并汉化 `plugin://` 协同团队（Swarm）侧边面板。
- **防半中半英保护**：内置动态模式句子保护与半中半英自动复原机制，防止未收录长句出现“开头中文 + 后面英文”的割裂显示。

### 3. 安全边界与可回滚设计
- **绝不修改官方安装包**：不篡改 `Antigravity.exe`、`Antigravity.app` 或 `app.asar` 任何原始文件。
- **仅限本地环回**：边车进程 `ui-localizer` 仅通过 `127.0.0.1` 本地调试端口注入界面翻译层，不外发任何数据。
- **一键卸载回滚**：支持随时清理插件与注入状态，退出重开 Antigravity 即可恢复原生英文界面。

---

## 快速安装

请前往 [Releases](https://github.com/liuzongh-R/antigravity-zh-cn-pack/releases) 页面，按操作系统下载对应的独立安装包：

### Windows 安装（`antigravity-zh-cn-pack-0.6.0-windows.zip`）
1. 解压压缩包并进入 `antigravity-zh-cn-pack` 目录。
2. 双击 **`install-windows.bat`** 一键安装（已全面适配 Antigravity 2.42+ / Electron 44+，自动配置快捷方式本地调试参数与独立 `--user-data-dir`，不影响 `~/.gemini` 下的聊天记录、账号与插件）。
3. 常用辅助脚本：
   - **`doctor-windows.bat`**：运行状态与汉化注入诊断。
   - **`uninstall-windows.bat`**：一键卸载并还原快捷方式。

详细说明可查看 [README-WINDOWS.md](README-WINDOWS.md)。

### macOS 安装（`antigravity-zh-cn-pack-0.6.0-macos.zip`）
支持 Apple Silicon（`M1/M2/M3/M4`）与 Intel 机型，**无需提前安装 Node.js**（若未检测到系统 Node.js 22+，会自动复用 `Antigravity.app` 内置运行时，支持离线安装）：
1. 解压压缩包并进入 `antigravity-zh-cn-pack` 目录。
2. 双击 **`install.command`** 一键安装。
   - 若 macOS 提示“无法验证开发者”，请在 `install.command` 上 **右键 → 打开**，或在终端执行：
     ```bash
     cd antigravity-zh-cn-pack
     bash setup.sh
     ```
3. 常用辅助脚本：
   - **`doctor.command`**：状态诊断。
   - **`uninstall.command`**：一键卸载并回滚。

---

## 开发者与终端命令

```bash
# 安装（不主动重启正在运行的 Antigravity）
bash setup.sh --no-restart

# 仅安装配置，不拉起应用
bash setup.sh --skip-launch

# 常规诊断 / 严格诊断（含实时 UI 注入与误翻审计）
npm run doctor
npm run doctor:strict

# 生成 UI 漏翻与误翻审计报告
npm run audit

# 分别构建 Windows 与 macOS 独立发布压缩包
npm run package:release

# 卸载并回滚
npm run uninstall:local
```

---

## 目录结构

```text
antigravity-zh-cn-pack/
├── rules/                  # Always-On 简中思考与回复全局规则 (AGENTS.md)
├── skills/                 # 智能体简中技能定义 (SKILL.md)
├── hooks/                  # 简中策略钩子
├── sidecars/ui-localizer/  # 本地 UI 翻译边车配置
├── src/                    # 翻译引擎、CDP 注入器、跨平台路径与进程检测
├── translations/zh-cn.json # 2,955+ 精确词条与 156+ 动态模式词库
├── scripts/                # 安装、卸载、诊断、UI 审计与双端打包脚本
├── install-windows.bat     # Windows 一键安装入口
├── install.command         # macOS 一键安装入口
└── setup.sh                # macOS / POSIX 终端安装脚本
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
