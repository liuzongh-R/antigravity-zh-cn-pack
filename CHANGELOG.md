# Changelog

## 0.5.0

- **Added Chinese Thinking (Chain-of-Thought) guidance**: Added plugin Always-On `rules/AGENTS.md` and updated `rules/zh-cn-agent.md` and `skills/antigravity-zh-cn/SKILL.md` so the agent defaults to Simplified Chinese during internal reasoning (`Thinking`) as well as final replies, plans, and artifacts.
- **Localized Thinking & Step Group UI**: Added UI translations and dynamic patterns for `Thinking`, `Thinking...`, `Thought Process`, `Thought for Xs`, `Thinking for Xs`, `Still thinking, X seconds`, `Thinking effort`, and unblocked step group headers (`[data-testid="tool-group-collapsible"]`) while keeping code/filenames protected.
- **Expanded small menu coverage (+774 exact entries, +58 patterns, +18 placeholders)**: Covered context menus, split-pane menus, tab menus, sidebar customization/grouping/sorting/filtering menus, Fork menus, Side Question menus, Automations, Swarm/Coordinator menus, Git/VCS diff menus, and built-in browser menus.
- **Upgraded translation matching engine (`v4`)**: Added whitespace normalization (`\u00a0`), automatic `...` <-> `…` ellipsis equivalence, safe case-insensitive whole-string fallback for UI menu labels, and `data-tooltip-content` attribute translation.
- **Full macOS out-of-the-box adaptation**:
  - `setup.sh`, `install.command`, `doctor.command`, and `uninstall.command` now automatically discover Homebrew/nvm/fnm/Volta Node.js paths in Finder double-click sessions and fall back to `Antigravity.app`'s bundled Electron Node runtime (`ELECTRON_RUN_AS_NODE=1`) when Node.js 22+ is not installed.
  - Added support for both Apple Silicon (`arm64`) and Intel (`x64`) Macs, and both `/Applications/Antigravity.app` and `~/Applications/Antigravity.app`.
  - Removed online `npm ci` requirement and missing `test/` directory failure during release installation.
  - Replaced external `zip` call in `scripts/package-release.mjs` with a built-in pure Node.js ZIP builder that enforces LF line endings and embeds Unix `0755` executable permissions on `.command` and `.sh` scripts.

## 0.4.0

- Added Windows one-click scripts (`install-windows.bat`, `doctor-windows.bat`, `uninstall-windows.bat`) and auto-handoff loopback debugging.
- Expanded dictionary for Antigravity 2.34.0.
