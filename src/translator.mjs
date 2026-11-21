const DEFAULT_ATTRIBUTE_NAMES = [
  'placeholder',
  'title',
  'aria-label',
  'aria-description',
  'data-tooltip',
  'data-tooltip-content',
  'alt'
];
const SKIP_TAGS = new Set(['PRE', 'CODE', 'KBD', 'SAMP', 'SCRIPT', 'STYLE', 'TEXTAREA']);
const CJK_RE = /[\u3400-\u9fff]/u;
const LATIN_RE = /[A-Za-z]/u;

function expandEllipsisVariants(map) {
  const expanded = { ...map };
  for (const [key, value] of Object.entries(map)) {
    if (key.includes('...')) {
      const unicodeVariant = key.replace(/\.\.\./g, '…');
      if (!Object.hasOwn(expanded, unicodeVariant)) {
        expanded[unicodeVariant] = value;
      }
    }
    if (key.includes('…')) {
      const asciiVariant = key.replace(/…/g, '...');
      if (!Object.hasOwn(expanded, asciiVariant)) {
        expanded[asciiVariant] = value;
      }
    }
  }
  return expanded;
}

export function compileDictionary(dictionary) {
  const rawExact = { ...(dictionary.phrases ?? {}), ...(dictionary.exact ?? {}) };
  const exact = expandEllipsisVariants(rawExact);
  const exactEntries = Object.entries(exact).sort(sortBySourceLength);
  const inlinePhrases = dictionary.inlinePhrases ?? {};
  const inlineEntries = Object.entries(inlinePhrases)
    .filter(([source]) => source.trim().includes(' '))
    .sort(sortBySourceLength)
    .map(([source, target]) => ({
      source,
      target,
      regex: new RegExp(`(?<![A-Za-z0-9_.-])${escapeRegex(source)}(?![A-Za-z0-9_.-])`, 'gu')
    }));
  const patternEntries = (dictionary.patterns ?? []).map((pattern) => ({
    ...pattern,
    regex: new RegExp(pattern.source, 'gu'),
    translateGroups: Array.isArray(pattern.translateGroups) ? pattern.translateGroups : []
  }));
  const protectedPatterns = {
    preserve: [
      ...(dictionary.preservePatterns ?? []),
      ...Object.values(dictionary.protected ?? {}).flat()
    ].map((pattern) => new RegExp(pattern, 'gu')),
    commands: (dictionary.protected?.commands ?? []).map((pattern) => new RegExp(pattern, 'gu')),
    paths: (dictionary.protected?.paths ?? []).map((pattern) => new RegExp(pattern, 'gu')),
    urls: (dictionary.protected?.urls ?? []).map((pattern) => new RegExp(pattern, 'gu')),
    brands: (dictionary.protected?.brands ?? []).map((pattern) => new RegExp(pattern, 'gu')),
    models: (dictionary.protected?.models ?? []).map((pattern) => new RegExp(pattern, 'gu'))
  };

  const rawAttributes = dictionary.attributes ?? {};
  const attributes = {};
  for (const [attrName, attrMap] of Object.entries(rawAttributes)) {
    attributes[attrName] = attrMap && typeof attrMap === 'object' ? expandEllipsisVariants(attrMap) : {};
  }

  const attributeNames = Array.from(
    new Set([...DEFAULT_ATTRIBUTE_NAMES, ...Object.keys(attributes)])
  );

  const compiled = {
    dictionary,
    exact,
    lowerExact: {},
    exactEntries,
    inlineEntries,
    patternEntries,
    protectedPatterns,
    attributes,
    attributeNames,
    skipSelectors: dictionary.selectors?.skip ?? []
  };

  const lowerExact = {};
  for (const [key, value] of Object.entries(exact)) {
    const normalizedKey = key.replace(/[\u00a0\s]+/g, ' ').trim();
    if (normalizedKey.length >= 3 && LATIN_RE.test(normalizedKey) && !shouldPreserveWhole(normalizedKey, compiled)) {
      const lowerKey = normalizedKey.toLowerCase();
      if (!Object.hasOwn(lowerExact, lowerKey)) {
        lowerExact[lowerKey] = value;
      }
    }
  }
  compiled.lowerExact = lowerExact;

  return compiled;
}

export function translateText(value, compiled) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return value;
  }

  const trimmed = value.trim();
  const normalized = trimmed.replace(/[\u00a0\s]+/g, ' ');

  // 1. Exact whole-string match takes priority over segment splitting so curated phrases
  //    that legitimately mention a protected brand/path (e.g. "Attach Antigravity server logs")
  //    always translate cleanly as a complete sentence.
  if (Object.hasOwn(compiled.exact, trimmed)) {
    return replaceTrimmed(value, trimmed, compiled.exact[trimmed]);
  }
  if (normalized !== trimmed && Object.hasOwn(compiled.exact, normalized)) {
    return replaceTrimmed(value, trimmed, compiled.exact[normalized]);
  }

  // 2. Preserve pure protected literals (URLs, paths, commands, shortcuts, brand/model names).
  if (shouldPreserveWhole(trimmed, compiled) || (normalized !== trimmed && shouldPreserveWhole(normalized, compiled))) {
    return value;
  }

  // 3. Case-insensitive whole-string match for UI menu items (e.g. "Mark all as read" vs "Mark All as Read").
  const lowerKey = normalized.toLowerCase();
  if (compiled.lowerExact && Object.hasOwn(compiled.lowerExact, lowerKey)) {
    return replaceTrimmed(value, trimmed, compiled.lowerExact[lowerKey]);
  }

  const recovered = recoverPartialTranslation(normalized, compiled);
  if (recovered) {
    return replaceTrimmed(value, trimmed, recovered);
  }

  // 4. Apply whole-string structured patterns (anchored regexes with optional exact-only group translation).
  const patterned = applyPatterns(normalized, compiled);
  if (patterned !== normalized) {
    return replaceTrimmed(value, trimmed, patterned);
  }

  // 5. For mixed strings containing protected spans (e.g. "`Agent` New Conversation /tmp/Agent/file"),
  //    protect sensitive spans first and only match whole segments or explicitly curated multi-word
  //    inlinePhrases with strict ASCII word boundaries — NEVER blind single-word substring replacement.
  return preserveSegments(value, compiled.protectedPatterns.preserve, (segment) => translateUnprotectedSegment(segment, compiled));
}

export function translateAttribute(attributeName, value, compiled) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return value;
  }
  const trimmed = value.trim();
  const normalized = trimmed.replace(/[\u00a0\s]+/g, ' ');
  const attrMap = compiled.attributes?.[attributeName];
  const direct = attrMap?.[trimmed] ?? attrMap?.[normalized] ?? attrMap?.[value];
  if (direct) {
    return replaceTrimmed(value, trimmed, direct);
  }
  return translateText(value, compiled);
}

export function translateAttributes(attributes, compiled, options = {}) {
  const output = { ...attributes };
  const isTextInput = options.tagName === 'TEXTAREA'
    || (options.tagName === 'INPUT' && !['button', 'submit', 'reset'].includes(String(output.type ?? 'text').toLowerCase()));
  for (const attributeName of compiled.attributeNames) {
    if (attributeName === 'value' && isTextInput) {
      continue;
    }
    if (Object.hasOwn(output, attributeName)) {
      output[attributeName] = translateAttribute(attributeName, output[attributeName], compiled);
    }
  }
  return output;
}

export function translateDomSnapshot(node, compiled, inheritedSkip = false) {
  const tagName = typeof node.tag === 'string' ? node.tag.toUpperCase() : '';
  const skipAll = inheritedSkip || SKIP_TAGS.has(tagName) || node.skip === true || node.terminal === true || node.editor === true;
  const isInputLike = tagName === 'INPUT' || tagName === 'TEXTAREA';
  const output = { ...node };

  if (!skipAll && typeof output.text === 'string') {
    output.text = translateText(output.text, compiled);
  }

  if ((!skipAll || (!inheritedSkip && isInputLike)) && output.attrs && typeof output.attrs === 'object') {
    output.attrs = translateAttributes(output.attrs, compiled, { tagName });
  }

  if (Array.isArray(output.children)) {
    output.children = output.children.map((child) => translateDomSnapshot(child, compiled, skipAll));
  }

  return output;
}

export function scanUntranslated(text, compiled) {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }
  const trimmed = text.trim();
  const normalized = trimmed.replace(/[\u00a0\s]+/g, ' ');
  const hits = [];
  if (Object.hasOwn(compiled.exact, trimmed) || Object.hasOwn(compiled.exact, normalized)) {
    hits.push(trimmed);
  } else if (compiled.lowerExact && Object.hasOwn(compiled.lowerExact, normalized.toLowerCase()) && !shouldPreserveWhole(normalized, compiled)) {
    hits.push(trimmed);
  }
  for (const pattern of compiled.patternEntries) {
    pattern.regex.lastIndex = 0;
    if (pattern.regex.test(normalized)) {
      hits.push(pattern.label ?? pattern.source);
    }
  }
  return Array.from(new Set(hits));
}

export function detectOvertranslations(text, compiled) {
  if (typeof text !== 'string' || !CJK_RE.test(text)) {
    return [];
  }
  const hits = [];
  for (const [group, regexes] of Object.entries(compiled.protectedPatterns)) {
    if (group === 'preserve') {
      continue;
    }
    for (const regex of regexes) {
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(text)) !== null) {
        const value = match[0];
        const beforeChar = match.index > 0 ? text[match.index - 1] : '';
        const afterChar = match.index + value.length < text.length ? text[match.index + value.length] : '';
        const cleanlySeparated = (/^\s/.test(value) || !beforeChar || /[\s([{'":：，。、/\\-]/.test(beforeChar))
          && (/\s$/.test(value) || !afterChar || /[\s)\]}'",.，。、:：;；!?！？/\\-]/.test(afterChar));
        if (cleanlySeparated && !CJK_RE.test(value)) {
          continue;
        }
        const start = Math.max(0, match.index - 12);
        const end = Math.min(text.length, match.index + value.length + 12);
        const context = text.slice(start, end);
        if (CJK_RE.test(context)) {
          hits.push({ group, value, context });
        }
      }
    }
  }
  return hits;
}

export function isLikelyUiEnglish(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const text = value.trim();
  return text.length > 1 && LATIN_RE.test(text) && !CJK_RE.test(text) && !isLikelyProtectedLiteral(text);
}

function lookupGroupTranslation(groupTrimmed, compiled) {
  if (!groupTrimmed || shouldPreserveWhole(groupTrimmed, compiled)) {
    return null;
  }
  if (Object.hasOwn(compiled.exact, groupTrimmed)) {
    return compiled.exact[groupTrimmed];
  }
  const normalized = groupTrimmed.replace(/[\u00a0\s]+/g, ' ');
  if (Object.hasOwn(compiled.exact, normalized)) {
    return compiled.exact[normalized];
  }
  const lower = normalized.toLowerCase();
  if (compiled.lowerExact && Object.hasOwn(compiled.lowerExact, lower)) {
    return compiled.lowerExact[lower];
  }
  return null;
}

const PARTIAL_VERB_RESTORE = {
  '配置': ['Configure'],
  '打开': ['Open'],
  '启用': ['Enable'],
  '禁用': ['Disable'],
  '切换': ['Toggle'],
  '添加': ['Add'],
  '编辑': ['Edit'],
  '关闭': ['Close'],
  '删除': ['Delete'],
  '移除': ['Remove'],
  '复制': ['Copy'],
  '重启': ['Restart'],
  '停止': ['Stop'],
  '恢复': ['Resume'],
  '暂停': ['Pause'],
  '选择': ['Select', 'Choose'],
  '正在加载': ['Loading']
};

function recoverPartialTranslation(normalized, compiled) {
  const m = /^([\u4e00-\u9fff]+)\s+([A-Za-z].+)$/.exec(normalized);
  if (!m) {
    return null;
  }
  const candidates = PARTIAL_VERB_RESTORE[m[1]];
  if (!candidates) {
    return null;
  }
  const rest = m[2];
  for (const verb of candidates) {
    const restored = `${verb} ${rest}`;
    if (Object.hasOwn(compiled.exact, restored)) {
      return compiled.exact[restored];
    }
    const lower = restored.toLowerCase();
    if (compiled.lowerExact && Object.hasOwn(compiled.lowerExact, lower)) {
      return compiled.lowerExact[lower];
    }
  }
  return null;
}

function isUntranslatedProseGroup(groupTrimmed, compiled) {
  if (!groupTrimmed || shouldPreserveWhole(groupTrimmed, compiled)) {
    return false;
  }
  if (/[.,;!?()]/.test(groupTrimmed) && /[a-z]{2,}/i.test(groupTrimmed)) {
    return true;
  }
  const words = groupTrimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.some((w) => /^[a-z]{2,}$/.test(w))) {
    return true;
  }
  return false;
}

function applyPatterns(text, compiled) {
  let output = text;
  for (const pattern of compiled.patternEntries) {
    pattern.regex.lastIndex = 0;
    let aborted = false;
    const next = output.replace(pattern.regex, (...args) => {
      const groups = args.slice(1, args.length - 2);
      return pattern.target.replace(/\$(\d+)/g, (_, numStr) => {
        const index = Number(numStr) - 1;
        const rawGroup = groups[index];
        if (rawGroup === undefined) {
          return `$${numStr}`;
        }
        if (pattern.translateGroups.includes(index + 1)) {
          const groupTrimmed = rawGroup.trim();
          const translatedGroup = lookupGroupTranslation(groupTrimmed, compiled);
          if (translatedGroup) {
            return rawGroup.replace(groupTrimmed, translatedGroup);
          }
          if (isUntranslatedProseGroup(groupTrimmed, compiled)) {
            aborted = true;
          }
        }
        return rawGroup;
      });
    });
    if (!aborted && next !== output) {
      output = next;
      break;
    }
  }
  return output;
}

function translateUnprotectedSegment(segment, compiled) {
  const trimmed = segment.trim();
  if (!trimmed) {
    return segment;
  }
  const normalized = trimmed.replace(/[\u00a0\s]+/g, ' ');
  if (Object.hasOwn(compiled.exact, trimmed)) {
    return replaceTrimmed(segment, trimmed, compiled.exact[trimmed]);
  }
  if (normalized !== trimmed && Object.hasOwn(compiled.exact, normalized)) {
    return replaceTrimmed(segment, trimmed, compiled.exact[normalized]);
  }
  if (compiled.lowerExact && Object.hasOwn(compiled.lowerExact, normalized.toLowerCase()) && !shouldPreserveWhole(normalized, compiled)) {
    return replaceTrimmed(segment, trimmed, compiled.lowerExact[normalized.toLowerCase()]);
  }
  let output = segment;
  for (const entry of compiled.inlineEntries) {
    entry.regex.lastIndex = 0;
    output = output.replace(entry.regex, entry.target);
  }
  return output;
}

function shouldPreserveWhole(text, compiled) {
  if (isLikelyProtectedLiteral(text)) {
    return true;
  }
  for (const regex of compiled.protectedPatterns.preserve) {
    regex.lastIndex = 0;
    const match = regex.exec(text);
    if (match?.[0] === text) {
      return true;
    }
  }
  return false;
}

function isLikelyProtectedLiteral(text) {
  return /^https?:\/\//i.test(text)
    || /^(?:~|\/|\.\.?\/)[^\s]+$/.test(text)
    || /^[A-Za-z0-9_.-]+\.(?:mjs|cjs|js|json|md|ts|tsx|jsx|css|html|asar|plist|png|jpg|jpeg|svg|log)$/i.test(text)
    || /^(?:npm|pnpm|yarn|node|git|curl|open|lsof|plutil|rg|osascript|launchctl)(?:\s+|$)/.test(text)
    || /^(?:Command|Cmd|Ctrl|Control|Shift|Option|Alt|Enter|Escape)\s*\+/i.test(text);
}

function preserveSegments(value, regexes, transform) {
  const ranges = collectPreservedRanges(value, regexes);
  if (ranges.length === 0) {
    return transform(value);
  }

  let cursor = 0;
  let output = '';
  for (const range of ranges) {
    if (range.start > cursor) {
      output += transform(value.slice(cursor, range.start));
    }
    output += value.slice(range.start, range.end);
    cursor = range.end;
  }
  if (cursor < value.length) {
    output += transform(value.slice(cursor));
  }
  return output;
}

function collectPreservedRanges(value, regexes) {
  const ranges = [];
  for (const regex of regexes) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(value)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }

  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (!previous || range.start > previous.end) {
      merged.push({ ...range });
    } else if (range.end > previous.end) {
      previous.end = range.end;
    }
  }
  return merged;
}

function replaceTrimmed(original, trimmed, replacement) {
  const start = original.indexOf(trimmed);
  if (start === -1) {
    return replacement;
  }
  return `${original.slice(0, start)}${replacement}${original.slice(start + trimmed.length)}`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortBySourceLength([left], [right]) {
  return right.length - left.length;
}
