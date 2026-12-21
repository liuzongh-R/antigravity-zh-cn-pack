#!/usr/bin/env node
import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  findAntigravityAppPath,
  findRunningAntigravityMainProcess,
  parseDebugPortFromCommand,
  parseUserDataDirFromCommand,
  seedDebugUserDataDir
} from '../src/antigravity.mjs';
import {
  ANTIGRAVITY_DEBUG_SINGLETON_LOCK,
  ANTIGRAVITY_DEBUG_USER_DATA_DIR,
  ANTIGRAVITY_SINGLETON_LOCK,
  ANTIGRAVITY_USER_DATA_DIR,
  INSTALL_DIR,
  rootFromImportMeta
} from '../src/paths.mjs';

const root = rootFromImportMeta(import.meta.url);
const FIXED_DEBUG_PORT = 9222;

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  printHeader(options);
  checkPlatform(options);
  checkNodeVersion();
  await ensureDependencies(options);
  await run(process.execPath, ['scripts/install.mjs', ...(options.force ? ['--force'] : [])]);
  await prepareAntigravity(options);
  await run(process.execPath, [path.join(INSTALL_DIR, 'src', 'sidecar.mjs')]);
  if (!options.skipCheck) {
    await runSyntaxChecks();
  }
  if (!options.skipTest) {
    await runUnitTestsIfPresent();
  }
  await run(process.execPath, ['scripts/doctor.mjs', ...(options.strict ? ['--strict'] : [])]);
  printNextSteps();
}

function printHeader(options) {
  console.log(`[antigravity-zh-cn-pack] ${options.firstRun ? 'first-run' : 'setup'} started`);
  console.log(`- root: ${root}`);
  console.log(`- runtime: ${process.execPath} (node ${process.version})`);
  console.log(`- platform: ${process.platform}/${process.arch}`);
}

function checkPlatform(options) {
  if (options.skipPlatformCheck) {
    console.log('- platform check skipped');
    return;
  }
  if (process.platform !== 'darwin' && process.platform !== 'win32') {
    throw new Error(`Unsupported platform ${process.platform}/${process.arch}. Re-run with --skip-platform-check only for repository checks.`);
  }
  if (process.platform === 'darwin' && os.release()) {
    console.log(`- macOS kernel: ${os.release()} (${process.arch})`);
  }
}

function checkNodeVersion() {
  const major = Number(process.versions.node.split('.')[0]);
  if (!Number.isInteger(major) || major < 22) {
    throw new Error(`Node.js 22+ is required. Current version: ${process.version}`);
  }
}

async function ensureDependencies(options) {
  // Runtime is 100% zero-dependency (uses built-in Node 22+ / Electron WebSocket & fetch).
  if (!options.fresh || options.skipNpmInstall) {
    console.log('- zero external runtime dependencies required (ready offline)');
    return;
  }
  const hasLockfile = await exists(path.join(root, 'package-lock.json'));
  await run('npm', [hasLockfile ? 'ci' : 'install']);
}

async function runSyntaxChecks() {
  const dirs = ['src', 'scripts', 'hooks', 'test'];
  const files = [];
  for (const dir of dirs) {
    const fullDir = path.join(root, dir);
    if (!(await exists(fullDir))) {
      continue;
    }
    const entries = await fs.readdir(fullDir);
    for (const entry of entries) {
      if (entry.endsWith('.mjs')) {
        files.push(path.join(dir, entry));
      }
    }
  }
  if (files.length > 0) {
    await run(process.execPath, ['--check', ...files]);
  }
}

async function runUnitTestsIfPresent() {
  const testDir = path.join(root, 'test');
  if (!(await exists(testDir))) {
    return;
  }
  const entries = (await fs.readdir(testDir)).filter((name) => name.endsWith('.test.mjs'));
  if (entries.length === 0) {
    return;
  }
  await run(process.execPath, ['--test', ...entries.map((name) => path.join('test', name))]);
}

async function prepareAntigravity(options) {
  if (options.skipLaunch) {
    console.log('- Antigravity launch skipped');
    return;
  }
  if (process.platform !== 'darwin') {
    console.log('- Antigravity launch skipped outside macOS');
    return;
  }
  const appPath = findAntigravityAppPath({ platform: 'darwin' });
  if (!(await exists(appPath))) {
    console.log(`- Antigravity app not found at ${appPath}; launch skipped`);
    return;
  }

  const runningProc = findRunningAntigravityMainProcess();
  const runningUserDataDir = runningProc ? parseUserDataDirFromCommand(runningProc.command) : null;
  const hasCustomUserDataDir = Boolean(
    runningUserDataDir
    && path.resolve(runningUserDataDir).toLowerCase() !== path.resolve(ANTIGRAVITY_USER_DATA_DIR).toLowerCase()
  );
  if (runningProc && parseDebugPortFromCommand(runningProc.command) !== null && hasCustomUserDataDir) {
    console.log('- Antigravity is already running with remote debugging enabled; injecting live without restart');
    return;
  }
  if (runningProc && options.noRestart) {
    console.log('- Antigravity already running; restart skipped (--no-restart)');
    return;
  }
  if (runningProc && !options.noRestart) {
    console.log(`\n[antigravity-zh-cn-pack] restarting Antigravity with loopback DevTools port ${FIXED_DEBUG_PORT}`);
    quitAntigravity();
    const exited = await waitForAntigravityExit(8000);
    if (!exited) {
      console.log('- existing Antigravity process did not exit yet; skipping duplicate launch (auto-handoff will take over on next launch)');
      return;
    }
    await waitForSingletonLockClear(1500);
  } else {
    console.log(`\n[antigravity-zh-cn-pack] opening Antigravity with loopback DevTools port ${FIXED_DEBUG_PORT}`);
  }

  await seedDebugUserDataDir();
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const result = childProcess.spawnSync(
    '/usr/bin/open',
    [
      '-a',
      appPath,
      '--args',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${FIXED_DEBUG_PORT}`,
      `--user-data-dir=${ANTIGRAVITY_DEBUG_USER_DATA_DIR}`
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: cleanEnv
    }
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed: open -a ${appPath} --args --remote-debugging-address=127.0.0.1 --remote-debugging-port=${FIXED_DEBUG_PORT}`);
  }
  await delay(2000);
}

async function run(command, args) {
  console.log(`\n$ ${[command, ...args].join(' ')}`);
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: process.env
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed: ${[command, ...args].join(' ')}`);
  }
}

function isAntigravityRunning() {
  return Boolean(findRunningAntigravityMainProcess());
}

function quitAntigravity() {
  const result = childProcess.spawnSync('osascript', ['-e', 'tell application "Antigravity" to quit'], {
    stdio: 'ignore'
  });
  if (result.error || result.status !== 0) {
    const proc = findRunningAntigravityMainProcess();
    if (proc?.pid) {
      try {
        process.kill(proc.pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
  }
}

async function waitForAntigravityExit(timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (!isAntigravityRunning()) {
      return true;
    }
    await delay(250);
  }
  return !isAntigravityRunning();
}

async function waitForSingletonLockClear(timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    let stillLocked = false;
    for (const lockFile of [ANTIGRAVITY_SINGLETON_LOCK, ANTIGRAVITY_DEBUG_SINGLETON_LOCK]) {
      try {
        await fs.lstat(lockFile);
        stillLocked = true;
      } catch (error) {
        if (error.code !== 'ENOENT') {
          stillLocked = true;
        }
      }
    }
    if (!stillLocked) {
      return true;
    }
    await delay(100);
  }
  return false;
}

function printNextSteps() {
  console.log('\n[antigravity-zh-cn-pack] setup completed');
  console.log('1. Antigravity 简体中文汉化包已安装并启用自动加载。');
  console.log('2. 以后直接从 Dock / 启动台正常打开 Antigravity 即可自动切换并注入中文界面。');
  console.log('3. 如需诊断请双击 doctor.command（或运行 npm run doctor:strict）；如需卸载请双击 uninstall.command。');
}

function parseArgs(argv) {
  return {
    force: argv.includes('--force'),
    fresh: argv.includes('--fresh'),
    firstRun: argv.includes('--first-run'),
    noRestart: argv.includes('--no-restart'),
    strict: argv.includes('--strict'),
    skipCheck: argv.includes('--skip-check'),
    skipLaunch: argv.includes('--skip-launch'),
    skipTest: argv.includes('--skip-test'),
    skipNpmInstall: argv.includes('--skip-npm-install'),
    skipPlatformCheck: argv.includes('--skip-platform-check')
  };
}

async function exists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((error) => {
  console.error(`[antigravity-zh-cn-pack] ${error.stack || error.message}`);
  process.exitCode = 1;
});
