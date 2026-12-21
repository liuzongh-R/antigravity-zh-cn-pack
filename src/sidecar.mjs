#!/usr/bin/env node
import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverDebugPorts,
  extractPreservedLaunchArgs,
  findFreeLoopbackPort,
  getAntigravityContext,
  getProcessInfo,
  isPidAlive
} from './antigravity.mjs';
import { evaluateOnWebSocket, listInspectableTargets } from './cdp-client.mjs';
import { readDictionary } from './dictionary.mjs';
import { buildInjectedScript } from './injected-localizer.mjs';
import { rootFromImportMeta } from './paths.mjs';
import {
  readDisabledState,
  readHandoffState,
  readSidecarLock,
  removeSidecarLock,
  writeHandoffState,
  writeSidecarLock,
  writeState
} from './state.mjs';

const root = rootFromImportMeta(import.meta.url);
const MAX_FRESH_UPTIME_SEC = 30;
const HANDOFF_COOLDOWN_MS = 15_000;
const HANDOFF_CIRCUIT_WINDOW_MS = 120_000;
const STARTUP_FAST_POLL_MS = 400;
const STARTUP_FAST_WINDOW_MS = 12_000;
const HEARTBEAT_VERIFY_MS = 2_000;
const IDLE_NO_PORT_INTERVAL_MS = 15_000;

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`[antigravity-zh-cn-pack] ${error.stack || error.message}`);
    process.exitCode = 1;
  });
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.health) {
    const disabled = await readDisabledState();
    const context = await getAntigravityContext();
    console.log(JSON.stringify({ ok: !disabled, disabled, context }, null, 2));
    return;
  }

  if (options.watch) {
    await loop(options);
    return;
  }

  const result = await runOnce(options);
  console.log(JSON.stringify(result, null, 2));
}

export function evaluateAutoHandoff(context, handoffState, options = {}) {
  const now = options.now ?? Date.now();
  const maxFreshUptimeSec = options.maxFreshUptimeSec ?? MAX_FRESH_UPTIME_SEC;
  const cooldownMs = options.cooldownMs ?? HANDOFF_COOLDOWN_MS;
  const circuitWindowMs = options.circuitWindowMs ?? HANDOFF_CIRCUIT_WINDOW_MS;
  const isHelperAlive = options.isHelperAlive ?? isPidAlive;

  if (!options.autoHandoff) {
    return { shouldHandoff: false, reason: 'auto-handoff-disabled' };
  }
  if (!context?.antigravityPid) {
    return { shouldHandoff: false, reason: 'antigravity-not-found' };
  }
  if (context.isHeadless) {
    return { shouldHandoff: false, reason: 'headless-mode' };
  }
  if (context.hasRemoteDebuggingPort && context.hasCustomUserDataDir) {
    return { shouldHandoff: false, reason: 'already-has-debug-port' };
  }
  if (typeof context.antigravityUptimeSec !== 'number' || context.antigravityUptimeSec > maxFreshUptimeSec) {
    return { shouldHandoff: false, reason: 'session-not-fresh' };
  }

  if (handoffState) {
    if (handoffState.helperPid && isHelperAlive(handoffState.helperPid)) {
      return { shouldHandoff: false, reason: 'helper-already-running' };
    }
    if (handoffState.pid === context.antigravityPid) {
      return { shouldHandoff: false, reason: 'already-attempted-for-pid' };
    }
    const elapsed = now - (handoffState.attemptedAt ?? 0);
    if (elapsed >= 0 && elapsed < cooldownMs) {
      return { shouldHandoff: false, reason: 'cooldown-active' };
    }
    // Circuit breaker: if a recent relaunch attempt is still in-flight or came back without a debug port, do not loop.
    if (
      elapsed >= 0
      && elapsed < circuitWindowMs
      && ['launching', 'relaunched', 'aborted-still-running', 'error'].includes(handoffState.status)
    ) {
      return { shouldHandoff: false, reason: 'circuit-breaker-open' };
    }
  }

  return { shouldHandoff: true, reason: 'fresh-normal-launch' };
}

export async function runOnce(options = {}, runtime = {}) {
  const disabled = await readDisabledState();
  if (disabled) {
    const state = { active: false, reason: 'disabled', disabled };
    await writeState(state);
    return state;
  }

  const context = await getAntigravityContext();
  if (options.autoHandoff && (!context.hasRemoteDebuggingPort || !context.hasCustomUserDataDir)) {
    const handoffState = await readHandoffState();
    const decision = evaluateAutoHandoff(context, handoffState, { autoHandoff: true });
    if (decision.shouldHandoff) {
      const handoff = await triggerAutoHandoff(context);
      const state = {
        active: false,
        reason: 'auto-handoff-triggered',
        handoff,
        antigravityPid: context.antigravityPid,
        ports: [],
        injectedTargets: 0,
        injections: [],
        errors: []
      };
      await writeState(state);
      return state;
    }
  }

  const { dictionary, raw } = await readDictionary(root);
  const dictionaryHash = computeDictionaryHash(dictionary, raw);
  const expression = buildInjectedScript(dictionary, { hash: dictionaryHash });
  const ports = await discoverDebugPorts({
    timeoutMs: options.timeoutMs,
    context,
    explicitPorts: options.ports
  });

  if (ports.length === 0) {
    const state = {
      active: false,
      reason: context.hasRemoteDebuggingPort ? 'waiting-for-cdp' : 'no-debug-port',
      antigravityPid: context.antigravityPid,
      ports: [],
      injectedTargets: 0,
      injections: [],
      errors: []
    };
    await writeState(state);
    return state;
  }

  // Clear any old circuit breaker once debug mode is confirmed active.
  const handoffState = await readHandoffState();
  if (handoffState && handoffState.status === 'relaunched' && handoffState.confirmedPid !== context.antigravityPid) {
    await writeHandoffState({
      ...handoffState,
      status: 'confirmed-debug',
      confirmedPid: context.antigravityPid,
      confirmedAt: Date.now()
    });
  }

  const injectedCache = runtime.injectedCache ?? new Map();
  const now = Date.now();
  const injections = [];
  const errors = [];
  const activeTargetIds = new Set();

  for (const port of ports) {
    let targets;
    try {
      targets = await listInspectableTargets(port, {
        timeoutMs: options.timeoutMs,
        allowedPorts: context.lsPorts
      });
    } catch (error) {
      errors.push({ port, error: error.message });
      continue;
    }

    for (const target of targets) {
      activeTargetIds.add(target.id);
      const cached = injectedCache.get(target.id);
      const sameVersionAndUrl = cached && cached.hash === dictionaryHash && cached.url === target.url;

      if (sameVersionAndUrl && (now - cached.lastVerifiedAt) < HEARTBEAT_VERIFY_MS) {
        injections.push({
          ok: true,
          port,
          targetId: target.id,
          title: target.title,
          url: target.url,
          result: { ok: true, status: 'cached-active', version: dictionary.version, hash: dictionaryHash }
        });
        continue;
      }

      try {
        if (sameVersionAndUrl) {
          // Lightweight heartbeat check to avoid resending the full dictionary payload.
          const heartbeat = await evaluateOnWebSocket(
            target.webSocketDebuggerUrl,
            `Boolean(window.__ANTIGRAVITY_ZH_CN_PACK__ && window.__ANTIGRAVITY_ZH_CN_PACK__.active && window.__ANTIGRAVITY_ZH_CN_PACK__.hash === ${JSON.stringify(dictionaryHash)})`,
            { timeoutMs: options.timeoutMs }
          );
          if (heartbeat === true) {
            cached.lastVerifiedAt = now;
            injections.push({
              ok: true,
              port,
              targetId: target.id,
              title: target.title,
              url: target.url,
              result: { ok: true, status: 'already-active', version: dictionary.version, hash: dictionaryHash }
            });
            continue;
          }
        }

        const result = await evaluateOnWebSocket(target.webSocketDebuggerUrl, expression, {
          timeoutMs: options.timeoutMs
        });
        injectedCache.set(target.id, { url: target.url, hash: dictionaryHash, lastVerifiedAt: now });
        injections.push({ ok: true, port, targetId: target.id, title: target.title, url: target.url, result });
      } catch (error) {
        injectedCache.delete(target.id);
        errors.push({ port, targetId: target.id, error: error.message });
        injections.push({ ok: false, port, targetId: target.id, title: target.title, url: target.url, error: error.message });
      }
    }
  }

  for (const targetId of Array.from(injectedCache.keys())) {
    if (!activeTargetIds.has(targetId)) {
      injectedCache.delete(targetId);
    }
  }

  const injectedTargets = injections.filter((item) => item.ok).length;
  const state = {
    active: injectedTargets > 0,
    reason: injectedTargets > 0 ? 'injected' : 'waiting-for-window',
    antigravityPid: context.antigravityPid,
    lsPorts: context.lsPorts,
    dictionaryVersion: dictionary.version,
    dictionaryHash,
    ports,
    injectedTargets,
    injections,
    errors
  };
  await writeState(state);
  return state;
}

function quoteWinArg(arg) {
  const s = String(arg);
  if (!/[\s"]/.test(s)) {
    return s;
  }
  return `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

function spawnDetachedHelper(helperArgs) {
  if (process.platform === 'win32') {
    // On Windows, language_server spawns sidecars inside a Job Object with KILL_ON_JOB_CLOSE.
    // A regular child_process.spawn({ detached: true }) stays inside that Job Object and dies
    // immediately when relaunch-helper closes Antigravity.exe, leaving Antigravity un-relaunched.
    // Spawning via WMI Win32_Process.Create starts the helper under WmiPrvSE outside the Job Object.
    const innerCmd = [process.execPath, ...helperArgs].map(quoteWinArg).join(' ');
    const cmdLine = process.env.ELECTRON_RUN_AS_NODE === '1'
      ? `cmd.exe /d /c "set ELECTRON_RUN_AS_NODE=1 && ${innerCmd}"`
      : innerCmd;
    const psScript = [
      `$cmd = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${Buffer.from(cmdLine, 'utf8').toString('base64')}'))`,
      '$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }',
      'if ($res.ReturnValue -eq 0) { Write-Output $res.ProcessId } else { exit 1 }'
    ].join('; ');
    const wmi = childProcess.spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
      { encoding: 'utf8', windowsHide: true, timeout: 6000 }
    );
    if (wmi.status === 0) {
      const pid = Number((wmi.stdout || '').trim());
      if (Number.isInteger(pid) && pid > 0) {
        return pid;
      }
    }
    return null;
  }

  const child = childProcess.spawn(process.execPath, helperArgs, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env
  });
  child.unref();
  return child.pid ?? null;
}

async function triggerAutoHandoff(context) {
  const targetPort = await findFreeLoopbackPort();
  const preservedArgs = extractPreservedLaunchArgs(context.antigravityCommand);
  const helperPath = path.join(root, 'src', 'relaunch-helper.mjs');
  const helperArgs = [helperPath, '--pid', String(context.antigravityPid), '--port', String(targetPort)];
  if (context.antigravityExecutable) {
    helperArgs.push('--exe', context.antigravityExecutable);
  }
  for (const arg of preservedArgs) {
    helperArgs.push('--preserve-arg', arg);
  }

  const helperPid = spawnDetachedHelper(helperArgs);
  const record = {
    pid: context.antigravityPid,
    attemptedAt: Date.now(),
    targetPort,
    preservedArgs,
    helperPid,
    status: helperPid ? 'launching' : 'error'
  };
  await writeHandoffState(record);
  return record;
}

async function acquireSingletonLock(antigravityPid) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const existing = await readSidecarLock();
    if (!existing || !existing.pid || existing.pid === process.pid || !isPidAlive(existing.pid)) {
      break;
    }
    const info = getProcessInfo(existing.pid);
    const isSameSidecar = Boolean(info?.command && info.command.includes('sidecar.mjs'));
    if (!isSameSidecar || (antigravityPid && existing.antigravityPid && existing.antigravityPid !== antigravityPid)) {
      break;
    }
    if (attempt === 9) {
      return false;
    }
    await delay(150);
  }
  await writeSidecarLock({
    pid: process.pid,
    ppid: process.ppid,
    antigravityPid: antigravityPid ?? null,
    startedAt: new Date().toISOString()
  });
  return true;
}

async function loop(options) {
  const initialContext = await getAntigravityContext();
  const acquired = await acquireSingletonLock(initialContext.antigravityPid);
  if (!acquired) {
    return;
  }

  let stopped = false;
  let sleepAbort = new AbortController();
  const stop = () => {
    stopped = true;
    sleepAbort.abort();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  const startedAt = Date.now();
  const runtime = { injectedCache: new Map() };
  const parentLsPid = initialContext.lsPid;

  try {
    while (!stopped) {
      // Orphan guard: if the parent language_server or Antigravity exited, exit cleanly.
      if (parentLsPid && !isPidAlive(parentLsPid)) {
        break;
      }

      let state;
      try {
        state = await runOnce(options, runtime);
      } catch {
        // Avoid noisy retry logs during app startup/shutdown transitions.
        state = { active: false, reason: 'transient-error' };
      }

      if (stopped) {
        break;
      }

      if (state?.reason === 'auto-handoff-triggered') {
        // The detached helper is gracefully restarting Antigravity with loopback debug enabled.
        sleepAbort = new AbortController();
        await delay(5000, sleepAbort.signal);
        continue;
      }

      let nextDelay = options.intervalMs;
      if (!state?.active) {
        if (state?.reason === 'no-debug-port' || state?.reason === 'disabled') {
          nextDelay = Math.max(options.intervalMs, IDLE_NO_PORT_INTERVAL_MS);
        } else if ((Date.now() - startedAt) < STARTUP_FAST_WINDOW_MS) {
          nextDelay = STARTUP_FAST_POLL_MS;
        }
      }
      sleepAbort = new AbortController();
      await delay(nextDelay, sleepAbort.signal);
    }
  } finally {
    await removeSidecarLock(process.pid);
  }
}

export function computeDictionaryHash(dictionary, raw) {
  return crypto
    .createHash('sha256')
    .update(String(dictionary?.version ?? ''))
    .update('\0')
    .update(String(raw ?? JSON.stringify(dictionary)))
    .digest('hex')
    .slice(0, 12);
}

export function parseArgs(argv) {
  const options = {
    watch: argv.includes('--watch'),
    health: argv.includes('--health'),
    autoHandoff: argv.includes('--auto-handoff') || !argv.includes('--no-auto-handoff'),
    intervalMs: Number(readFlag(argv, '--interval-ms') ?? 3000),
    timeoutMs: Number(readFlag(argv, '--timeout-ms') ?? 1200),
    ports: []
  };
  // Default auto-handoff only in --watch mode unless explicitly requested.
  if (!options.watch && !argv.includes('--auto-handoff')) {
    options.autoHandoff = false;
  }
  const ports = readFlag(argv, '--ports');
  if (ports) {
    options.ports = ports
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isInteger(value) && value > 0);
  }
  return options;
}

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) {
    return null;
  }
  return argv[index + 1] ?? null;
}

function delay(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
