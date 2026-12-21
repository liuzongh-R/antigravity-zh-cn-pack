#!/usr/bin/env node
import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findAntigravityAppPath,
  findAntigravityExecutablePath,
  findRunningAntigravityMainProcess,
  getProcessInfo,
  isMainAntigravityCommand,
  isPidAlive,
  parseDebugPortFromCommand,
  parseUserDataDirFromCommand,
  seedDebugUserDataDir
} from './antigravity.mjs';
import {
  ANTIGRAVITY_DEBUG_SINGLETON_LOCK,
  ANTIGRAVITY_DEBUG_USER_DATA_DIR,
  ANTIGRAVITY_SINGLETON_LOCK,
  ANTIGRAVITY_USER_DATA_DIR,
  HANDOFF_STATE_FILE,
  IS_WINDOWS,
  RUNTIME_DIR
} from './paths.mjs';

const WATCHDOG_MS = 15_000;
const QUIT_WAIT_MS = 8_000;
const LOCK_WAIT_MS = 1_500;

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (!IS_WINDOWS) {
    process.on('SIGHUP', () => {});
  }
  const watchdog = setTimeout(() => {
    process.exit(0);
  }, WATCHDOG_MS);
  watchdog.unref();

  main().catch(async (error) => {
    await updateHandoffState({ status: 'error', error: error.message, finishedAt: Date.now() }).catch(() => {});
    process.exitCode = 1;
  });
}

async function main(argv = process.argv.slice(2)) {
  const oldPid = Number(readFlag(argv, '--pid'));
  const port = Number(readFlag(argv, '--port'));
  const exeOverride = readFlag(argv, '--exe');
  const preservedArgs = readRepeatableFlag(argv, '--preserve-arg');

  if (!Number.isInteger(oldPid) || oldPid <= 0 || !Number.isInteger(port) || port <= 0) {
    throw new Error('Invalid --pid or --port for relaunch helper');
  }

  // Re-verify the target PID is still the freshly launched non-debug Antigravity process.
  const proc = getProcessInfo(oldPid);
  if (!proc || !isMainAntigravityCommand(proc.command || proc.executablePath || '')) {
    await updateHandoffState({ status: 'skipped-process-changed', finishedAt: Date.now() });
    return;
  }
  const existingPort = parseDebugPortFromCommand(proc.command);
  const existingUserDataDir = parseUserDataDirFromCommand(proc.command);
  const hasCustomUserDataDir = Boolean(
    existingUserDataDir
    && path.resolve(existingUserDataDir).toLowerCase() !== path.resolve(ANTIGRAVITY_USER_DATA_DIR).toLowerCase()
  );
  if (existingPort !== null && hasCustomUserDataDir) {
    await updateHandoffState({ status: 'skipped-already-debug', finishedAt: Date.now() });
    return;
  }

  await seedDebugUserDataDir();
  const exePath = exeOverride || proc.executablePath || findAntigravityExecutablePath();

  // Graceful quit: SIGTERM on macOS; WM_CLOSE (taskkill without /F) on Windows.
  requestGracefulQuit(oldPid);

  const exited = await waitForExit(oldPid, QUIT_WAIT_MS);
  if (!exited) {
    // Never force-kill: user may have cancelled a quit confirmation dialog or had active work.
    await updateHandoffState({
      status: 'aborted-still-running',
      finishedAt: Date.now()
    });
    return;
  }

  await waitForSingletonLockClear(LOCK_WAIT_MS);
  await delay(250);

  // If another Antigravity instance already started while we waited, do not spawn a duplicate.
  const existing = findRunningAntigravityMainProcess();
  if (existing) {
    await updateHandoffState({
      status: 'skipped-already-reopened',
      reopenedPid: existing.pid,
      finishedAt: Date.now()
    });
    return;
  }

  relaunchAntigravity({ exePath, port, preservedArgs });

  await updateHandoffState({
    status: 'relaunched',
    targetPort: port,
    finishedAt: Date.now()
  });
}

function requestGracefulQuit(pid) {
  if (IS_WINDOWS) {
    // Without /F, taskkill sends WM_CLOSE so Electron runs its clean before-quit handler.
    childProcess.spawnSync('taskkill', ['/PID', String(pid)], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 4000
    });
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') {
      throw error;
    }
  }
}

function relaunchAntigravity({ exePath, port, preservedArgs }) {
  const hasUserDataArg = preservedArgs.some((arg) => String(arg).startsWith('--user-data-dir='));
  const debugArgs = [
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${port}`,
    ...(hasUserDataArg ? [] : [`--user-data-dir=${ANTIGRAVITY_DEBUG_USER_DATA_DIR}`]),
    ...preservedArgs
  ];

  // Strip ELECTRON_RUN_AS_NODE so Antigravity starts as the GUI app even if this helper
  // was executed via Antigravity's bundled Electron Node runtime.
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;

  if (IS_WINDOWS) {
    const child = childProcess.spawn(exePath, debugArgs, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      env
    });
    child.unref();
    return;
  }

  const appBundleMatch = exePath ? exePath.match(/^(.+?\/Antigravity\.app)\/Contents\/MacOS\/Antigravity$/) : null;
  const appPath = appBundleMatch ? appBundleMatch[1] : findAntigravityAppPath({ platform: 'darwin' });
  const opened = childProcess.spawnSync('/usr/bin/open', ['-a', appPath, '--args', ...debugArgs], {
    stdio: 'ignore',
    timeout: 5000,
    env
  });
  if (opened.status !== 0) {
    throw new Error(`open exited with code ${opened.status ?? 'unknown'}`);
  }
}

async function waitForExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) {
      return true;
    }
    await delay(150);
  }
  return !isPidAlive(pid);
}

async function waitForSingletonLockClear(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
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

async function updateHandoffState(patch) {
  await fs.mkdir(RUNTIME_DIR, { recursive: true });
  let current = {};
  try {
    current = JSON.parse(await fs.readFile(HANDOFF_STATE_FILE, 'utf8'));
  } catch {
    current = {};
  }
  const next = { ...current, ...patch, helperPid: null };
  await fs.writeFile(HANDOFF_STATE_FILE, `${JSON.stringify(next, null, 2)}\n`);
}

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? null : argv[index + 1] ?? null;
}

function readRepeatableFlag(argv, name) {
  const values = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === name && argv[i + 1]) {
      values.push(argv[i + 1]);
      i += 1;
    }
  }
  return values;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
