import childProcess from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {
  ANTIGRAVITY_APP_PATH,
  ANTIGRAVITY_DEBUG_DEVTOOLS_ACTIVE_PORT_FILE,
  ANTIGRAVITY_DEBUG_USER_DATA_DIR,
  ANTIGRAVITY_DEVTOOLS_ACTIVE_PORT_FILE,
  ANTIGRAVITY_EXECUTABLE,
  ANTIGRAVITY_INFO_PLIST,
  ANTIGRAVITY_LANGUAGE_PACKS,
  ANTIGRAVITY_MACOS_APP_CANDIDATES,
  ANTIGRAVITY_MACOS_EXE_CANDIDATES,
  ANTIGRAVITY_USER_DATA_DIR,
  ANTIGRAVITY_WINDOWS_EXE_CANDIDATES,
  IS_WINDOWS
} from './paths.mjs';
import { isAntigravityCdpPort } from './cdp-client.mjs';

const PREFERRED_DEBUG_PORTS = [9222, 19222, 19223, 19224, 19225, 19226, 19227, 19228, 19229, 19230];

export function findAntigravityAppPath(options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') {
    const exe = findAntigravityExecutablePath(options);
    return exe ? path.dirname(exe) : ANTIGRAVITY_APP_PATH;
  }
  const running = findRunningAntigravityMainProcess();
  if (running?.executablePath) {
    const match = running.executablePath.match(/^(.+?\/Antigravity\.app)\/Contents\/MacOS\/Antigravity$/);
    if (match && fs.existsSync(match[1])) {
      return match[1];
    }
  }
  for (const candidate of options.appCandidates ?? ANTIGRAVITY_MACOS_APP_CANDIDATES) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return ANTIGRAVITY_APP_PATH;
}

export function findAntigravityExecutablePath(options = {}) {
  const platform = options.platform ?? process.platform;
  const running = findRunningAntigravityMainProcess();
  if (running?.executablePath && fs.existsSync(running.executablePath)) {
    return running.executablePath;
  }

  if (platform === 'win32') {
    for (const candidate of options.candidates ?? ANTIGRAVITY_WINDOWS_EXE_CANDIDATES) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return ANTIGRAVITY_EXECUTABLE;
  }

  for (const candidate of options.candidates ?? ANTIGRAVITY_MACOS_EXE_CANDIDATES) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return ANTIGRAVITY_EXECUTABLE;
}

export async function getAntigravityVersion() {
  if (IS_WINDOWS) {
    return getWindowsAntigravityVersion();
  }
  const appPath = findAntigravityAppPath({ platform: 'darwin' });
  const asarPath = path.join(appPath, 'Contents', 'Resources', 'app.asar');
  const asarVersion = await readVersionFromAsar(asarPath);
  if (asarVersion) {
    return asarVersion;
  }
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  const targetPlist = fs.existsSync(plistPath) ? plistPath : ANTIGRAVITY_INFO_PLIST;
  try {
    const output = childProcess.execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', targetPlist], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return output.trim();
  } catch {
    return null;
  }
}

async function getWindowsAntigravityVersion() {
  const exePath = findAntigravityExecutablePath({ platform: 'win32' });
  if (!exePath || !fs.existsSync(exePath)) {
    return null;
  }

  // Fast pure-Node read of package.json from Electron's resources/app.asar (zero subprocess).
  const asarPath = path.join(path.dirname(exePath), 'resources', 'app.asar');
  const asarVersion = await readVersionFromAsar(asarPath);
  if (asarVersion) {
    return asarVersion;
  }

  try {
    const escaped = exePath.replace(/'/g, "''");
    const output = childProcess.execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${escaped}').VersionInfo.ProductVersion`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
    ).trim();
    return output || null;
  } catch {
    return null;
  }
}

export async function readVersionFromAsar(asarPath) {
  try {
    const handle = await fsp.open(asarPath, 'r');
    try {
      const prefix = Buffer.alloc(16);
      await handle.read(prefix, 0, 16, 0);
      const headerSize = prefix.readUInt32LE(12);
      if (!headerSize || headerSize > 50 * 1024 * 1024) {
        return null;
      }
      const headerBuf = Buffer.alloc(headerSize);
      await handle.read(headerBuf, 0, headerSize, 16);
      const header = JSON.parse(headerBuf.toString('utf8'));
      const pkgNode = header?.files?.['package.json'];
      if (!pkgNode || typeof pkgNode.size !== 'number') {
        return null;
      }
      const dataOffset = 16 + ((headerSize + 3) & ~3);
      const pkgBuf = Buffer.alloc(pkgNode.size);
      await handle.read(pkgBuf, 0, pkgNode.size, dataOffset + Number(pkgNode.offset));
      const pkg = JSON.parse(pkgBuf.toString('utf8'));
      return typeof pkg.version === 'string' ? pkg.version.trim() : null;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

export async function hasZhCnLanguagePack() {
  try {
    const raw = await fsp.readFile(ANTIGRAVITY_LANGUAGE_PACKS, 'utf8');
    const data = JSON.parse(raw);
    return Boolean(data?.['zh-cn'] || data?.['zh-CN']);
  } catch {
    return false;
  }
}

export async function seedDebugUserDataDir() {
  try {
    await fsp.mkdir(ANTIGRAVITY_DEBUG_USER_DATA_DIR, { recursive: true });
    for (const fileName of ['app-storage.json', 'window-state.json', 'languagepacks.json']) {
      const src = path.join(ANTIGRAVITY_USER_DATA_DIR, fileName);
      const dst = path.join(ANTIGRAVITY_DEBUG_USER_DATA_DIR, fileName);
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        await fsp.copyFile(src, dst).catch(() => {});
      }
    }
  } catch {
    // best effort
  }
  return ANTIGRAVITY_DEBUG_USER_DATA_DIR;
}

export async function readDevToolsActivePort() {
  const candidates = [
    process.env.AGY_BROWSER_ACTIVE_PORT_FILE,
    ANTIGRAVITY_DEBUG_DEVTOOLS_ACTIVE_PORT_FILE,
    ANTIGRAVITY_DEVTOOLS_ACTIVE_PORT_FILE
  ].filter(Boolean);

  for (const filePath of candidates) {
    try {
      const raw = await fsp.readFile(filePath, 'utf8');
      const firstLine = raw.split(/\r?\n/)[0]?.trim();
      const port = Number(firstLine);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        return { port, filePath, wsPath: raw.split(/\r?\n/)[1]?.trim() || null };
      }
    } catch {
      // ignore missing/unreadable file
    }
  }
  return null;
}

export function parsePsEtime(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim();
  if (!text) {
    return null;
  }
  // Formats: SS, MM:SS, HH:MM:SS, DD-HH:MM:SS
  let days = 0;
  let rest = text;
  if (rest.includes('-')) {
    const [d, tail] = rest.split('-');
    days = Number(d);
    rest = tail;
    if (!Number.isFinite(days)) {
      return null;
    }
  }
  const parts = rest.split(':').map((part) => Number(part));
  if (parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  if (parts.length === 1) {
    return days * 86400 + parts[0];
  }
  if (parts.length === 2) {
    return days * 86400 + parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function parseWindowsCreationDate(value, now = Date.now()) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.floor((now - value) / 1000));
  }
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  const text = value.trim();
  const msMatch = text.match(/^\/Date\((\d+)(?:[+-]\d+)?\)\/$/);
  if (msMatch) {
    return Math.max(0, Math.floor((now - Number(msMatch[1])) / 1000));
  }
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed)) {
    return Math.max(0, Math.floor((now - parsed) / 1000));
  }
  return null;
}

export function getProcessInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  if (IS_WINDOWS) {
    const list = queryWindowsProcesses(`ProcessId = ${pid}`);
    return list[0] ?? null;
  }
  try {
    const output = childProcess.execFileSync('ps', ['-o', 'pid=,ppid=,etime=,command=', '-p', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (!output) {
      return null;
    }
    const match = output.match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\s\S]+)$/);
    if (!match) {
      return null;
    }
    const command = match[4].trim();
    const exeMatch = command.match(/^(.+?\/Antigravity\.app\/Contents\/MacOS\/Antigravity)(?:\s|$)/);
    return {
      pid: Number(match[1]),
      ppid: Number(match[2]),
      etime: match[3],
      uptimeSec: parsePsEtime(match[3]),
      executablePath: exeMatch ? exeMatch[1] : null,
      command
    };
  } catch {
    return null;
  }
}

export function findRunningAntigravityMainProcess() {
  if (IS_WINDOWS) {
    const list = queryWindowsProcesses("Name = 'Antigravity.exe'");
    return list.find((proc) => isMainAntigravityCommand(proc.command || proc.executablePath || '', 'win32')) ?? null;
  }
  try {
    const output = childProcess.execFileSync('ps', ['-axo', 'pid=,ppid=,etime=,command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of output.split(/\r?\n/)) {
      const trimmed = line.trim();
      const match = trimmed.match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\s\S]+)$/);
      if (!match) {
        continue;
      }
      const command = match[4].trim();
      if (isMainAntigravityCommand(command, 'darwin')) {
        const exeMatch = command.match(/^(.+?\/Antigravity\.app\/Contents\/MacOS\/Antigravity)(?:\s|$)/);
        return {
          pid: Number(match[1]),
          ppid: Number(match[2]),
          etime: match[3],
          uptimeSec: parsePsEtime(match[3]),
          executablePath: exeMatch ? exeMatch[1] : ANTIGRAVITY_EXECUTABLE,
          command
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function isMainAntigravityCommand(command, platform = process.platform) {
  if (typeof command !== 'string' || !command.trim()) {
    return false;
  }
  if (command.includes('--type=')) {
    return false;
  }
  // Never confuse ELECTRON_RUN_AS_NODE sidecar/helper scripts with the main GUI app.
  if (/(?:sidecar|relaunch-helper|install|uninstall|doctor|verify|setup|repair|audit-ui)\.mjs\b/i.test(command)) {
    return false;
  }
  if (platform === 'win32') {
    const exeToken = extractFirstCommandToken(command);
    if (!exeToken) {
      return false;
    }
    const base = exeToken.split(/[\\/]/).pop()?.toLowerCase() ?? '';
    return base === 'antigravity.exe';
  }
  return /^(?:\/[^\s]*?)?\/Antigravity\.app\/Contents\/MacOS\/Antigravity(?:\s|$)/.test(command.trim());
}

export function isLanguageServerCommand(command) {
  if (typeof command !== 'string') {
    return false;
  }
  return /(?:^|[\\/\s"])language_server[^\\/\s"]*(?:\.exe)?(?:"|\s|$)/i.test(command);
}

function extractFirstCommandToken(command) {
  const trimmed = command.trim();
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1);
    return end > 1 ? trimmed.slice(1, end) : trimmed.slice(1);
  }
  const space = trimmed.search(/\s/);
  return space === -1 ? trimmed : trimmed.slice(0, space);
}

export function parseDebugPortFromCommand(command) {
  if (typeof command !== 'string') {
    return null;
  }
  const match = command.match(/--remote-debugging-port(?:=|\s+)(\d+)/);
  if (!match) {
    return null;
  }
  const port = Number(match[1]);
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : null;
}

export function parseUserDataDirFromCommand(command) {
  if (typeof command !== 'string') {
    return null;
  }
  const match = command.match(/--user-data-dir=(?:"([^"]+)"|'([^']+)'|(\S+))/);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

export function extractPreservedLaunchArgs(command) {
  if (typeof command !== 'string') {
    return [];
  }
  const preserved = [];
  const deepLinkMatches = command.match(/antigravity:\/\/[^\s"]+/g) || [];
  for (const link of deepLinkMatches) {
    preserved.push(link);
  }
  const sshHostMatch = command.match(/--ssh-host=[^\s"]+/);
  if (sshHostMatch) {
    preserved.push(sshHostMatch[0]);
  }
  return preserved;
}

export async function getAntigravityContext(startPid = process.pid) {
  let current = getProcessInfo(startPid);
  let lsProc = null;
  let agProc = null;
  const visited = new Set();

  while (current && !visited.has(current.pid)) {
    visited.add(current.pid);
    if (!lsProc && isLanguageServerCommand(current.command || current.executablePath || '')) {
      lsProc = current;
    }
    if (!agProc && isMainAntigravityCommand(current.command || current.executablePath || '')) {
      agProc = current;
      break;
    }
    if (current.ppid <= 1) {
      break;
    }
    current = getProcessInfo(current.ppid);
  }

  if (!agProc) {
    agProc = findRunningAntigravityMainProcess();
  }

  if (!lsProc && agProc) {
    lsProc = findChildLanguageServer(agProc.pid);
  }

  const configuredDebugPort = agProc ? parseDebugPortFromCommand(agProc.command) : null;
  const configuredUserDataDir = agProc ? parseUserDataDirFromCommand(agProc.command) : null;
  const hasCustomUserDataDir = Boolean(
    configuredUserDataDir
    && path.resolve(configuredUserDataDir).toLowerCase() !== path.resolve(ANTIGRAVITY_USER_DATA_DIR).toLowerCase()
  );
  const lsPorts = lsProc ? await listeningPortsForPid(lsProc.pid) : [];
  const antigravityExecutable = agProc?.executablePath || findAntigravityExecutablePath();

  return {
    antigravityPid: agProc?.pid ?? null,
    antigravityExecutable,
    antigravityCommand: agProc?.command ?? null,
    antigravityUptimeSec: agProc?.uptimeSec ?? null,
    hasRemoteDebuggingPort: configuredDebugPort !== null,
    configuredDebugPort,
    configuredUserDataDir,
    hasCustomUserDataDir,
    isHeadless: Boolean(agProc?.command && /(?:^|\s)--headless(?:\s|$)/.test(agProc.command)),
    lsPid: lsProc?.pid ?? null,
    lsPorts
  };
}

function findChildLanguageServer(antigravityPid) {
  if (IS_WINDOWS) {
    const list = queryWindowsProcesses(`ParentProcessId = ${antigravityPid}`);
    return list.find((proc) => isLanguageServerCommand(proc.command || proc.executablePath || '')) ?? null;
  }
  try {
    const output = childProcess.execFileSync('ps', ['-axo', 'pid=,ppid=,etime=,command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of output.split(/\r?\n/)) {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\s\S]+)$/);
      if (!match) {
        continue;
      }
      if (Number(match[2]) === antigravityPid && isLanguageServerCommand(match[4])) {
        return {
          pid: Number(match[1]),
          ppid: Number(match[2]),
          etime: match[3],
          uptimeSec: parsePsEtime(match[3]),
          executablePath: null,
          command: match[4].trim()
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function queryWindowsProcesses(whereFilter) {
  try {
    const script = `Get-CimInstance Win32_Process -Filter "${whereFilter}" | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine,@{Name='CreatedMs';Expression={[DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds()}} | ConvertTo-Json -Compress`;
    const output = childProcess.execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
    ).trim();
    if (!output) {
      return [];
    }
    const parsed = JSON.parse(output);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const now = Date.now();
    return rows
      .filter((row) => row && Number.isInteger(Number(row.ProcessId)))
      .map((row) => ({
        pid: Number(row.ProcessId),
        ppid: Number(row.ParentProcessId) || 0,
        etime: null,
        uptimeSec: parseWindowsCreationDate(row.CreatedMs, now),
        executablePath: typeof row.ExecutablePath === 'string' ? row.ExecutablePath : null,
        command: typeof row.CommandLine === 'string' ? row.CommandLine.trim() : (row.ExecutablePath ?? '')
      }));
  } catch {
    return [];
  }
}

export async function listeningPortsForPid(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return [];
  }
  if (IS_WINDOWS) {
    try {
      const output = childProcess.execFileSync('netstat', ['-ano', '-p', 'TCP'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      });
      return parseListeningPortsFromNetstat(output, [pid]);
    } catch {
      return [];
    }
  }
  try {
    const output = childProcess.execFileSync('lsof', ['-Pan', '-p', String(pid), '-iTCP', '-sTCP:LISTEN'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return parseListeningPortsFromLsof(output);
  } catch {
    return [];
  }
}

export async function portsFromLsof() {
  if (IS_WINDOWS) {
    const proc = findRunningAntigravityMainProcess();
    return proc ? listeningPortsForPid(proc.pid) : [];
  }
  try {
    const output = childProcess.execFileSync('lsof', ['-Pan', '-c', 'Antigravity', '-iTCP', '-sTCP:LISTEN'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return parseListeningPortsFromLsof(output);
  } catch {
    return [];
  }
}

export function parseListeningPortsFromLsof(output) {
  const ports = new Set();
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = line.match(/TCP\s+(?:127\.0\.0\.1|localhost|\*|\[::1\]):(\d+)\s+\(LISTEN\)/i)
      || line.match(/:(\d+)\s+\(LISTEN\)/i);
    if (match) {
      const port = Number(match[1]);
      if (Number.isInteger(port) && port > 0) {
        ports.add(port);
      }
    }
  }
  return Array.from(ports);
}

export function parseListeningPortsFromNetstat(output, targetPids = null) {
  const pidSet = Array.isArray(targetPids) && targetPids.length > 0 ? new Set(targetPids) : null;
  const ports = new Set();
  for (const line of String(output || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('TCP')) {
      continue;
    }
    const cols = trimmed.split(/\s+/);
    if (cols.length < 5) {
      continue;
    }
    const localAddr = cols[1];
    const state = cols[3];
    const pid = Number(cols[4]);
    if (!/LISTENING/i.test(state)) {
      continue;
    }
    if (pidSet && !pidSet.has(pid)) {
      continue;
    }
    const match = localAddr.match(/^(?:127\.0\.0\.1|0\.0\.0\.0|\[::1\]|\[::\]):(\d+)$/);
    if (match) {
      const port = Number(match[1]);
      if (Number.isInteger(port) && port > 0) {
        ports.add(port);
      }
    }
  }
  return Array.from(ports);
}

export async function discoverDebugPorts(options = {}) {
  const context = options.context ?? await getAntigravityContext();
  const candidates = new Set();

  // Only inspect ports actually owned by Antigravity itself — never scan Chrome or other apps.
  const ownedPorts = context.antigravityPid
    ? await listeningPortsForPid(context.antigravityPid)
    : await portsFromLsof();
  const ownedSet = new Set(ownedPorts);

  const activePort = await readDevToolsActivePort();
  if (activePort?.port && (ownedSet.size === 0 || ownedSet.has(activePort.port))) {
    candidates.add(activePort.port);
  }

  if (context.configuredDebugPort && (ownedSet.size === 0 || ownedSet.has(context.configuredDebugPort))) {
    candidates.add(context.configuredDebugPort);
  }

  for (const explicit of options.explicitPorts ?? []) {
    if (Number.isInteger(explicit) && explicit > 0 && (ownedSet.size === 0 || ownedSet.has(explicit))) {
      candidates.add(explicit);
    }
  }

  // Only fall back to scanning remaining owned ports if no configured/active port matched,
  // and skip ports if configuredDebugPort was explicitly set but isn't listening (e.g. Electron 44 HostBridgeServer).
  if (candidates.size === 0 && !context.configuredDebugPort) {
    for (const port of ownedPorts) {
      candidates.add(port);
    }
  }

  const live = [];
  await Promise.all(
    Array.from(candidates).map(async (port) => {
      if (await isAntigravityCdpPort(port, options)) {
        live.push(port);
      }
    })
  );

  return live.sort((a, b) => a - b);
}

export async function isPortAvailable(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

export async function findFreeLoopbackPort(preferred = PREFERRED_DEBUG_PORTS) {
  for (const port of preferred) {
    if (await isPortAvailable(port, '127.0.0.1')) {
      return port;
    }
  }
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.once('listening', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : null;
      server.close(() => {
        if (port) {
          resolve(port);
        } else {
          reject(new Error('Could not allocate loopback port'));
        }
      });
    });
    server.listen(0, '127.0.0.1');
  });
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}
