#!/usr/bin/env node
import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GEMINI_CONFIG_FILE, INSTALL_DIR, IS_WINDOWS, PACKAGE_NAME, RUNTIME_DIR } from '../src/paths.mjs';
import { writeDisabledState } from '../src/state.mjs';

const SIDECAR_KEY = `${PACKAGE_NAME}/ui-localizer`;

async function main() {
  await writeDisabledState('uninstall-requested');
  if (!IS_WINDOWS) {
    removeLaunchctlJob();
  }
  const configDisabled = await disableSidecarInConfig();
  const stopped = stopSidecars();
  await safeRemoveInstallDir();
  await fs.rm(RUNTIME_DIR, { recursive: true, force: true });
  console.log(JSON.stringify({ ok: true, removed: INSTALL_DIR, configDisabled, stopped }, null, 2));
}

async function disableSidecarInConfig() {
  try {
    const raw = await fs.readFile(GEMINI_CONFIG_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (data?.sidecars?.[SIDECAR_KEY]) {
      data.sidecars[SIDECAR_KEY].enabled = false;
      await fs.writeFile(GEMINI_CONFIG_FILE, `${JSON.stringify(data, null, 2)}\n`);
      return true;
    }
  } catch {
    // config may not exist
  }
  return false;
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

function stopSidecars() {
  let stopped = [];
  try {
    if (IS_WINDOWS) {
      const output = childProcess.execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*antigravity-zh-cn-pack*sidecar.mjs*' } | Select-Object -ExpandProperty ProcessId"
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
      );
      for (const line of output.split(/\r?\n/)) {
        const pid = Number(line.trim());
        if (pid && pid !== process.pid) {
          try {
            process.kill(pid);
            stopped.push(pid);
          } catch {
            // already exited
          }
        }
      }
      return stopped;
    }

    const output = childProcess.execFileSync('ps', ['-axo', 'pid=,command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of output.split(/\r?\n/)) {
      if (!line.includes(PACKAGE_NAME) || !line.includes('sidecar.mjs')) {
        continue;
      }
      const match = line.trim().match(/^(\d+)\s+/);
      if (!match) {
        continue;
      }
      const pid = Number(match[1]);
      if (pid && pid !== process.pid) {
        process.kill(pid, 'SIGTERM');
        stopped.push(pid);
      }
    }
  } catch {
    stopped = [];
  }
  return stopped;
}

async function safeRemoveInstallDir() {
  if (path.basename(INSTALL_DIR) !== PACKAGE_NAME) {
    throw new Error(`Refusing to remove unexpected path: ${INSTALL_DIR}`);
  }
  await fs.rm(INSTALL_DIR, { recursive: true, force: true });
}

main().catch((error) => {
  console.error(`[antigravity-zh-cn-pack] ${error.stack || error.message}`);
  process.exitCode = 1;
});
