import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_NAME = 'antigravity-zh-cn-pack';
export const TARGET_ANTIGRAVITY_VERSION = '2.42.0';
export const SUPPORTED_ANTIGRAVITY_VERSIONS = ['2.x'];

export function isSupportedAntigravityVersion(version) {
  return typeof version === 'string' && /^2\.\d+\.\d+(?:[-+].+)?$/.test(version.trim());
}

export const IS_WINDOWS = process.platform === 'win32';
export const IS_MACOS = process.platform === 'darwin';

export const ANTIGRAVITY_MACOS_APP_CANDIDATES = [
  process.env.ANTIGRAVITY_APP,
  '/Applications/Antigravity.app',
  path.join(os.homedir(), 'Applications', 'Antigravity.app')
].filter(Boolean);

export const ANTIGRAVITY_APP_PATH = IS_WINDOWS
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Antigravity')
  : (process.env.ANTIGRAVITY_APP || '/Applications/Antigravity.app');

export const ANTIGRAVITY_EXECUTABLE = IS_WINDOWS
  ? path.join(ANTIGRAVITY_APP_PATH, 'Antigravity.exe')
  : path.join(ANTIGRAVITY_APP_PATH, 'Contents', 'MacOS', 'Antigravity');

export const ANTIGRAVITY_WINDOWS_EXE_CANDIDATES = [
  process.env.ANTIGRAVITY_EXE,
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Antigravity', 'Antigravity.exe'),
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Antigravity', 'Antigravity.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Antigravity', 'Antigravity.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Antigravity', 'Antigravity.exe')
].filter(Boolean);

export const ANTIGRAVITY_MACOS_EXE_CANDIDATES = [
  process.env.ANTIGRAVITY_EXE,
  ...ANTIGRAVITY_MACOS_APP_CANDIDATES.map((appPath) => path.join(appPath, 'Contents', 'MacOS', 'Antigravity'))
].filter(Boolean);

export const ANTIGRAVITY_INFO_PLIST = path.join(ANTIGRAVITY_APP_PATH, 'Contents', 'Info.plist');

export const ANTIGRAVITY_USER_DATA_DIR = IS_WINDOWS
  ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Antigravity')
  : path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity');

// Non-default Electron userData dir required by Chromium 136+ / Electron 44+
// so that --remote-debugging-port is honored without touching ~/.gemini data.
export const ANTIGRAVITY_DEBUG_USER_DATA_DIR = IS_WINDOWS
  ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Antigravity-zh-cn')
  : path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity-zh-cn');

export const ANTIGRAVITY_LANGUAGE_PACKS = path.join(ANTIGRAVITY_USER_DATA_DIR, 'languagepacks.json');
export const ANTIGRAVITY_DEVTOOLS_ACTIVE_PORT_FILE = path.join(ANTIGRAVITY_USER_DATA_DIR, 'DevToolsActivePort');
export const ANTIGRAVITY_DEBUG_DEVTOOLS_ACTIVE_PORT_FILE = path.join(ANTIGRAVITY_DEBUG_USER_DATA_DIR, 'DevToolsActivePort');
export const ANTIGRAVITY_SINGLETON_LOCK = path.join(
  ANTIGRAVITY_USER_DATA_DIR,
  IS_WINDOWS ? 'lockfile' : 'SingletonLock'
);
export const ANTIGRAVITY_DEBUG_SINGLETON_LOCK = path.join(
  ANTIGRAVITY_DEBUG_USER_DATA_DIR,
  IS_WINDOWS ? 'lockfile' : 'SingletonLock'
);

export const GEMINI_CONFIG_DIR = path.join(os.homedir(), '.gemini', 'config');
export const GEMINI_CONFIG_FILE = path.join(GEMINI_CONFIG_DIR, 'config.json');
export const PLUGINS_DIR = path.join(GEMINI_CONFIG_DIR, 'plugins');
export const INSTALL_DIR = path.join(PLUGINS_DIR, PACKAGE_NAME);
export const RUNTIME_DIR = path.join(os.homedir(), '.gemini', 'antigravity', PACKAGE_NAME);
export const STATE_FILE = path.join(RUNTIME_DIR, 'state.json');
export const DISABLED_FILE = path.join(RUNTIME_DIR, 'disabled.json');
export const SIDECAR_LOCK_FILE = path.join(RUNTIME_DIR, 'sidecar.pid.json');
export const HANDOFF_STATE_FILE = path.join(RUNTIME_DIR, 'handoff-state.json');
export const REPORTS_DIR = path.join(RUNTIME_DIR, 'reports');
export const UNTRANSLATED_REPORT = path.join(REPORTS_DIR, 'untranslated.json');
export const OVERTRANSLATED_REPORT = path.join(REPORTS_DIR, 'overtranslated.json');
export const UI_AUDIT_REPORT = path.join(REPORTS_DIR, 'ui-audit.json');

export function rootFromImportMeta(importMetaUrl) {
  return path.resolve(path.dirname(fileURLToPath(importMetaUrl)), '..');
}

export function pathInsideRoot(root, ...segments) {
  return path.join(root, ...segments);
}
