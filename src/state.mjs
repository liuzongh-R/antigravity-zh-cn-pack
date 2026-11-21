import fs from 'node:fs/promises';
import {
  DISABLED_FILE,
  HANDOFF_STATE_FILE,
  RUNTIME_DIR,
  SIDECAR_LOCK_FILE,
  STATE_FILE
} from './paths.mjs';

export async function ensureRuntimeDir() {
  await fs.mkdir(RUNTIME_DIR, { recursive: true });
}

export async function readDisabledState() {
  try {
    return JSON.parse(await fs.readFile(DISABLED_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export async function writeDisabledState(reason, detail = {}) {
  await ensureRuntimeDir();
  await fs.writeFile(
    DISABLED_FILE,
    `${JSON.stringify({ disabledAt: new Date().toISOString(), reason, ...detail }, null, 2)}\n`
  );
}

export async function clearDisabledState() {
  try {
    await fs.rm(DISABLED_FILE);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
}

export async function readState() {
  try {
    return JSON.parse(await fs.readFile(STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export async function writeState(state) {
  await ensureRuntimeDir();
  await fs.writeFile(STATE_FILE, `${JSON.stringify({ updatedAt: new Date().toISOString(), ...state }, null, 2)}\n`);
}

export async function readHandoffState() {
  try {
    return JSON.parse(await fs.readFile(HANDOFF_STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export async function writeHandoffState(state) {
  await ensureRuntimeDir();
  await fs.writeFile(HANDOFF_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

export async function readSidecarLock() {
  try {
    return JSON.parse(await fs.readFile(SIDECAR_LOCK_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export async function writeSidecarLock(lock) {
  await ensureRuntimeDir();
  await fs.writeFile(SIDECAR_LOCK_FILE, `${JSON.stringify(lock, null, 2)}\n`);
}

export async function removeSidecarLock(expectedPid) {
  try {
    const current = await readSidecarLock();
    if (current && expectedPid && current.pid !== expectedPid) {
      return;
    }
    await fs.rm(SIDECAR_LOCK_FILE, { force: true });
  } catch {
    // best effort
  }
}
