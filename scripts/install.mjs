#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import childProcess from 'node:child_process';
import { getAntigravityVersion, hasZhCnLanguagePack } from '../src/antigravity.mjs';
import { readDictionary } from '../src/dictionary.mjs';
import {
  GEMINI_CONFIG_DIR,
  GEMINI_CONFIG_FILE,
  INSTALL_DIR,
  IS_WINDOWS,
  PACKAGE_NAME,
  PLUGINS_DIR,
  REPORTS_DIR,
  RUNTIME_DIR,
  STATE_FILE,
  SUPPORTED_ANTIGRAVITY_VERSIONS,
  isSupportedAntigravityVersion,
  rootFromImportMeta
} from '../src/paths.mjs';
import { clearDisabledState, ensureRuntimeDir } from '../src/state.mjs';

const root = rootFromImportMeta(import.meta.url);
const SIDECAR_KEY = `${PACKAGE_NAME}/ui-localizer`;
const COPY_ENTRIES = [
  'plugin.json',
  'package.json',
  'skills',
  'rules',
  'hooks',
  'sidecars',
  'src',
  'translations',
  'scripts',
  'docs',
  'setup.sh',
  'install.command',
  'doctor.command',
  'uninstall.command',
  'README.md',
  'README-WINDOWS.md'
];

async function main(argv = process.argv.slice(2)) {
  const force = argv.includes('--force');
  await preflight(force);
  await installPackage();
}

async function preflight(force) {
  await readDictionary(root);

  const version = await getAntigravityVersion();
  if (version && !isSupportedAntigravityVersion(version) && !force) {
    throw new Error(`Antigravity version ${version} is not supported (${SUPPORTED_ANTIGRAVITY_VERSIONS.join(', ')}). Re-run with --force after review.`);
  }

  // Legacy VS Code languagepacks.json does not exist on standalone Antigravity 2.x Hub builds.
  const isStandaloneHub = Boolean(!version || Number(version.split('.')[0]) >= 2 || IS_WINDOWS);
  if (!isStandaloneHub && !(await hasZhCnLanguagePack()) && !force) {
    throw new Error('Antigravity zh-cn language pack was not found. Install the official language pack first or re-run with --force.');
  }

  await fs.mkdir(PLUGINS_DIR, { recursive: true });
  await fs.access(PLUGINS_DIR, fs.constants.W_OK);
}

async function installPackage() {
  if (!IS_WINDOWS) {
    removeLaunchctlJob();
  }
  await ensureRuntimeDir();
  await fs.mkdir(REPORTS_DIR, { recursive: true });
  await fs.rm(STATE_FILE, { force: true });
  // Preserve INSTALL_DIR inode so Antigravity's sidecar_manager fsnotify watcher stays attached.
  await fs.mkdir(INSTALL_DIR, { recursive: true });

  const sameDir = path.resolve(root).toLowerCase() === path.resolve(INSTALL_DIR).toLowerCase();
  const installedFiles = [];
  for (const entry of COPY_ENTRIES) {
    const source = path.join(root, entry);
    if (!(await safeStat(source))) {
      continue;
    }
    const target = path.join(INSTALL_DIR, entry);
    if (!sameDir) {
      await fs.cp(source, target, { recursive: true, force: true });
    }
    installedFiles.push(entry);
  }

  // Always write resolved absolute paths and Antigravity 2.33+ sidecar schema last
  // so local auto-loading config is never clobbered and sidecar_manager hot-reloads cleanly.
  const sidecarConfig = await writeInstalledSidecarConfig();
  const configUpdate = await ensureSidecarEnabledInConfig();

  const manifest = {
    package: PACKAGE_NAME,
    installedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    sourceRoot: root,
    targetRoot: INSTALL_DIR,
    installedFiles,
    sidecarCommand: sidecarConfig.command,
    usesElectronAsNode: Boolean(sidecarConfig.env?.ELECTRON_RUN_AS_NODE),
    configEnabled: configUpdate,
    stoppedSidecars: [],
    antigravityVersion: await getAntigravityVersion()
  };
  await fs.writeFile(path.join(INSTALL_DIR, '.install-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.writeFile(path.join(RUNTIME_DIR, `install-manifest-${Date.now()}.json`), `${JSON.stringify(manifest, null, 2)}\n`);
  await clearDisabledState();
  console.log(JSON.stringify({ ok: true, installedTo: INSTALL_DIR, manifest }, null, 2));
}

async function writeInstalledSidecarConfig() {
  const sidecarConfigPath = path.join(INSTALL_DIR, 'sidecars', 'ui-localizer', 'sidecar.json');
  const sidecarScriptPath = path.join(INSTALL_DIR, 'src', 'sidecar.mjs');
  const execBase = path.basename(process.execPath).toLowerCase();
  const usesElectronAsNode = execBase.includes('antigravity') || execBase.includes('electron') || process.env.ELECTRON_RUN_AS_NODE === '1';

  const env = {
    ANTIGRAVITY_ZH_CN_LOCALE: 'zh-CN',
    ANTIGRAVITY_ZH_CN_INSTALL_REV: String(Date.now())
  };
  if (usesElectronAsNode) {
    env.ELECTRON_RUN_AS_NODE = '1';
  }

  const config = {
    name: 'ui-localizer',
    display_name: 'Antigravity 简体中文界面',
    description: '仅连接本机 Antigravity 的环回 DevTools 端口，加载本地简体中文词库，并在普通启动时自动切换到本地调试会话。',
    command: process.execPath,
    args: [
      sidecarScriptPath,
      '--watch',
      '--auto-handoff'
    ],
    env,
    restart_policy: 'on-failure',
    restart: 'on-failure',
    capabilities: [
      'local-network',
      'devtools'
    ]
  };
  await fs.mkdir(path.dirname(sidecarConfigPath), { recursive: true });
  await fs.writeFile(sidecarConfigPath, `${JSON.stringify(config, null, 2)}\n`);
  return config;
}

async function ensureSidecarEnabledInConfig() {
  await fs.mkdir(GEMINI_CONFIG_DIR, { recursive: true });
  let data = {};
  let existed = false;
  try {
    const raw = await fs.readFile(GEMINI_CONFIG_FILE, 'utf8');
    existed = true;
    data = JSON.parse(raw);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      return { updated: false, reason: `unreadable-config: ${error.message}` };
    }
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { updated: false, reason: 'invalid-config-shape' };
  }

  const existingEntry = data.sidecars?.[SIDECAR_KEY];
  if (existingEntry?.enabled === true) {
    return { updated: false, alreadyEnabled: true };
  }

  if (existed) {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const backupPath = `${GEMINI_CONFIG_FILE}.before-zh-cn-${stamp}.bak`;
    await fs.copyFile(GEMINI_CONFIG_FILE, backupPath);
  }

  data.sidecars = data.sidecars && typeof data.sidecars === 'object' ? data.sidecars : {};
  data.sidecars[SIDECAR_KEY] = {
    ...(existingEntry && typeof existingEntry === 'object' ? existingEntry : {}),
    schemaVersion: existingEntry?.schemaVersion ?? 1,
    enabled: true
  };

  await fs.writeFile(GEMINI_CONFIG_FILE, `${JSON.stringify(data, null, 2)}\n`);
  return { updated: true, configPath: GEMINI_CONFIG_FILE };
}

function removeLaunchctlJob() {
  try {
    childProcess.execFileSync('launchctl', ['remove', 'local.antigravity.zhcn.sidecar'], {
      stdio: 'ignore'
    });
  } catch {
    // job may not exist
  }
}

async function safeStat(targetPath) {
  try {
    return await fs.stat(targetPath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

main().catch((error) => {
  console.error(`[antigravity-zh-cn-pack] ${error.stack || error.message}`);
  process.exitCode = 1;
});
