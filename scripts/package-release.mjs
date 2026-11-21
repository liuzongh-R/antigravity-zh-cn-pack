#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { rootFromImportMeta } from '../src/paths.mjs';

const root = rootFromImportMeta(import.meta.url);
const distDir = path.join(root, 'dist');
const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const version = packageJson.version;

const COMMON_ENTRIES = [
  'plugin.json',
  'package.json',
  'package-lock.json',
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'docs',
  'skills',
  'rules',
  'hooks',
  'sidecars',
  'src',
  'translations',
  'scripts'
];

const WINDOWS_ENTRIES = [
  ...COMMON_ENTRIES,
  'README-WINDOWS.md',
  'install-windows.bat',
  'uninstall-windows.bat',
  'doctor-windows.bat'
];

const MACOS_ENTRIES = [
  ...COMMON_ENTRIES,
  'setup.sh',
  'install.command',
  'doctor.command',
  'uninstall.command'
];

const EXECUTABLE_NAMES = new Set([
  'setup.sh',
  'install.command',
  'doctor.command',
  'uninstall.command'
]);

const LF_EXTENSIONS = new Set(['.sh', '.command', '.mjs', '.json', '.md']);

async function main() {
  await fs.rm(distDir, { recursive: true, force: true });
  await fs.mkdir(distDir, { recursive: true });

  const windowsZipPath = path.join(distDir, `antigravity-zh-cn-pack-${version}-windows.zip`);
  const macosZipPath = path.join(distDir, `antigravity-zh-cn-pack-${version}-macos.zip`);

  await buildTargetArchive('windows', WINDOWS_ENTRIES, windowsZipPath, 'win32-x64 || win32-arm64');
  await buildTargetArchive('macos', MACOS_ENTRIES, macosZipPath, 'darwin-arm64 || darwin-x64');

  console.log(`[antigravity-zh-cn-pack] windows archive: ${windowsZipPath}`);
  console.log(`[antigravity-zh-cn-pack] macos archive:   ${macosZipPath}`);
}

async function buildTargetArchive(targetName, entries, outZipPath, platformEngine) {
  const stageDir = path.join(distDir, `stage-${targetName}`);
  await fs.rm(stageDir, { recursive: true, force: true });
  await fs.mkdir(stageDir, { recursive: true });

  for (const entry of entries) {
    const source = path.join(root, entry);
    if (!(await exists(source))) {
      continue;
    }
    await fs.cp(source, path.join(stageDir, entry), { recursive: true, force: true });
  }

  // Tailor plugin.json platform field for the specific OS package
  const pluginJsonPath = path.join(stageDir, 'plugin.json');
  if (await exists(pluginJsonPath)) {
    const pluginManifest = JSON.parse(await fs.readFile(pluginJsonPath, 'utf8'));
    if (pluginManifest.engines) {
      pluginManifest.engines.platform = platformEngine;
    }
    await fs.writeFile(pluginJsonPath, `${JSON.stringify(pluginManifest, null, 2)}\n`, 'utf8');
  }

  await normalizeStageFiles(stageDir);
  await buildUnixCompatibleZip(stageDir, 'antigravity-zh-cn-pack', outZipPath);
  await fs.rm(stageDir, { recursive: true, force: true });
}

async function normalizeStageFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await normalizeStageFiles(fullPath);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (LF_EXTENSIONS.has(ext) || EXECUTABLE_NAMES.has(entry.name)) {
      const content = await fs.readFile(fullPath, 'utf8');
      const normalized = content.replace(/\r\n/g, '\n');
      await fs.writeFile(fullPath, normalized, 'utf8');
    }
    if (EXECUTABLE_NAMES.has(entry.name) || ext === '.mjs') {
      await fs.chmod(fullPath, 0o755).catch(() => {});
    }
  }
}

async function collectFiles(dir, prefix = '') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const list = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      list.push({ rel: `${rel}/`, full, isDir: true });
      list.push(...(await collectFiles(full, rel)));
    } else {
      list.push({ rel, full, isDir: false, name: entry.name });
    }
  }
  return list;
}

// Pure Node.js ZIP builder that sets Unix file permissions (0755 for .command/.sh/.mjs)
// in the Central Directory so macOS Finder / unzip preserves executable bits out of the box.
async function buildUnixCompatibleZip(sourceDir, rootFolderName, outZipPath) {
  const items = [
    { rel: `${rootFolderName}/`, full: sourceDir, isDir: true },
    ...(await collectFiles(sourceDir, rootFolderName))
  ];

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const item of items) {
    const nameBuf = Buffer.from(item.rel, 'utf8');
    const rawData = item.isDir ? Buffer.alloc(0) : await fs.readFile(item.full);
    const crc = item.isDir ? 0 : crc32(rawData);
    const compressed = item.isDir ? Buffer.alloc(0) : zlib.deflateRawSync(rawData, { level: 9 });
    const method = item.isDir ? 0 : 8;

    const isExec = !item.isDir && (
      EXECUTABLE_NAMES.has(item.name)
      || item.name?.endsWith('.sh')
      || item.name?.endsWith('.command')
      || item.name?.endsWith('.mjs')
    );
    const unixMode = item.isDir ? 0o040755 : (isExec ? 0o100755 : 0o100644);
    const externalAttr = (unixMode << 16) >>> 0;

    // Local file header (30 bytes + filename)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0x5776, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(rawData.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(0x031e, 4); // version made by: Unix (3), 3.0
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x5776, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(rawData.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(externalAttr, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(items.length, 8);
  eocd.writeUInt16LE(items.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  await fs.writeFile(outZipPath, Buffer.concat([...localParts, ...centralParts, eocd]));
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function exists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

main().catch((error) => {
  console.error(`[antigravity-zh-cn-pack] ${error.stack || error.message}`);
  process.exitCode = 1;
});
