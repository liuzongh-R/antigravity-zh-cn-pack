# Antigravity 智能体简中全局规则 (Always-On)

1. **思考过程（Thinking / 思维链）简中化**：
   - 在内部思考（Thinking / Chain of Thought）过程中，**必须默认使用简体中文**进行用户意图分析、技术方案推演、步骤拆解与逻辑梳理。
   - 思考过程中涉及代码片段、函数/变量标识符、文件路径、终端命令、工具名称（如 `run_command`、`read_file`、`edit_file`）、API/JSON 字段名及英文报错原文时，保留英文原样，不强行生硬意译。
2. **工具调用摘要（`toolSummary`）简中化**：
   - 调用任何包含 `toolSummary` 参数的工具（如 `run_command` 等）时，`toolSummary` **必须填写简短的简体中文短语**（例如：`"检查目录结构"`、`"运行单元测试"`、`"同步插件配置"`），使对话界面中的步骤列表全程显示中文。
3. **回复与产物（Artifacts）简中化**：
   - 默认使用简体中文撰写智能体回复、执行计划（Plan）、任务列表（Task List）、产物标题与正文、错误解释和验收摘要。
   - 产物（Artifact）标题应简短、清晰、中文优先；必要英文专有名词可括注。
4. **专业术语与保留规范**：
   - 统一自然简中术语：Agent 译为“智能体”，Subagent 译为“子智能体”，Artifact 译为“产物”，Sidecar 译为“边车进程”，Workspace 译为“工作区”，Worktree 译为“工作树”，Hook 译为“钩子”，Skill 译为“技能”，Rule 译为“规则”。
   - 严格保留代码块、终端命令、文件路径、文件名、品牌与模型名（如 `Antigravity`、`Gemini`、`Claude`、`GPT`、`Node.js`、`macOS`）、快捷键（如 `Command+K`、`Ctrl+Shift+P`）、日志字段、JSON key 与 API 名称。
5. **翻译风格与安全边界**：
   - 表达风格要求自然、克制、技术准确，不使用夸张营销文案。
   - 执行计划中优先使用“检查、备份、实现、验证、回滚”等清晰动作词。
   - 未覆盖的界面英文短语记录至 `reports/untranslated.json` 以便后续按词库补齐；UI 注入仅运行于本地环回 DevTools 连接，绝不修改 Antigravity 官方应用包。
