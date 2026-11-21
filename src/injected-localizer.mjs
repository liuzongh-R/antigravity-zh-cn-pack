export function buildInjectedScript(dictionary, options = {}) {
  const payload = JSON.stringify(dictionary);
  const hash = JSON.stringify(options.hash ?? `${dictionary.version ?? '0'}`);
  return `(() => {
  const dictionary = ${payload};
  const dictionaryHash = ${hash};
  const current = window.__ANTIGRAVITY_ZH_CN_PACK__;
  if (current && current.version === dictionary.version && current.hash === dictionaryHash && current.active && current.schema === "v9") {
    current.translateNow();
    return { ok: true, status: "already-active", version: dictionary.version, hash: dictionaryHash, schema: "v9" };
  }
  if (current && typeof current.stop === "function") {
    current.stop();
  }

  const CJK_RE = /[\\u3400-\\u9fff]/u;
  const LATIN_RE = /[A-Za-z]/u;
  const defaultAttributes = ["placeholder", "title", "aria-label", "aria-description", "data-tooltip", "data-tooltip-content", "alt"];
  const attributeNames = Array.from(new Set(defaultAttributes.concat(Object.keys(dictionary.attributes || {}))));

  function expandEllipsisVariants(map) {
    const expanded = Object.assign({}, map);
    for (const [key, val] of Object.entries(map || {})) {
      if (key.includes("...")) {
        const u = key.replace(/\\.\\.\\./g, "…");
        if (!Object.prototype.hasOwnProperty.call(expanded, u)) expanded[u] = val;
      }
      if (key.includes("…")) {
        const a = key.replace(/…/g, "...");
        if (!Object.prototype.hasOwnProperty.call(expanded, a)) expanded[a] = val;
      }
    }
    return expanded;
  }

  const exact = expandEllipsisVariants(Object.assign({}, dictionary.phrases || {}, dictionary.exact || {}));
  const attributesMap = {};
  for (const [attrName, map] of Object.entries(dictionary.attributes || {})) {
    attributesMap[attrName] = expandEllipsisVariants(map || {});
  }

  const inlinePhrases = dictionary.inlinePhrases || {};
  const escapeRegex = (value) => value.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
  const inlineEntries = Object.entries(inlinePhrases)
    .filter(([source]) => source.trim().includes(" "))
    .sort((a, b) => b[0].length - a[0].length)
    .map(([source, target]) => ({
      source,
      target,
      regex: new RegExp("(?<![A-Za-z0-9_.-])" + escapeRegex(source) + "(?![A-Za-z0-9_.-])", "gu")
    }));
  const patternEntries = (dictionary.patterns || []).map((pattern) => Object.assign({}, pattern, {
    regex: new RegExp(pattern.source, "gu"),
    translateGroups: Array.isArray(pattern.translateGroups) ? pattern.translateGroups : []
  }));
  const protectedGroups = dictionary.protected || {};
  const preserveRegexes = (dictionary.preservePatterns || []).concat(Object.values(protectedGroups).flat()).map((pattern) => new RegExp(pattern, "gu"));
  const overRegexes = Object.fromEntries(Object.entries(protectedGroups).map(([group, patterns]) => [group, patterns.map((pattern) => new RegExp(pattern, "gu"))]));
  const skipSelector = (dictionary.selectors && dictionary.selectors.skip || []).join(",");
  const skipTags = new Set(["PRE", "CODE", "KBD", "SAMP", "SCRIPT", "STYLE", "TEXTAREA"]);
  const contentSkipSelector = [
    "[data-ag-zh-skip]",
    ".monaco-editor",
    ".cm-editor",
    ".xterm",
    ".terminal",
    "[data-language]",
    "[data-testid=\\"user-message-content\\"]",
    "[data-testid=\\"user-message-bubble\\"]",
    "[data-testid=\\"pending-user-messages\\"]",
    "[data-testid=\\"markdown-code-block-preview\\"]",
    "[data-testid=\\"bottom-terminal-panel-active-shell\\"]",
    "[data-testid=\\"csv-file-viewer\\"]",
    "[data-testid=\\"artifact-view\\"]",
    "[data-testid=\\"conversation-row-sidebar\\"] a",
    "[data-testid=\\"file-title-name\\"]",
    "[data-quotable=\\"true\\"] .prose",
    "[data-quotable=\\"true\\"] .markdown",
    "[data-quotable=\\"true\\"] p",
    "[data-quotable=\\"true\\"] li",
    "[data-quotable=\\"true\\"] blockquote",
    "[data-quotable=\\"true\\"] td",
    "[data-quotable=\\"true\\"] th",
    "[data-quotable=\\"true\\"] h1",
    "[data-quotable=\\"true\\"] h2",
    "[data-quotable=\\"true\\"] h3",
    "[data-quotable=\\"true\\"] h4"
  ].join(",");
  const observers = [];
  const overtranslated = [];

  function isProtectedLiteral(text) {
    return /^https?:\\/\\//i.test(text)
      || /^(?:~|\\/|\\.\\.?\\/)[^\\s]+$/.test(text)
      || /^[A-Za-z0-9_.-]+\\.(?:mjs|cjs|js|json|md|ts|tsx|jsx|css|html|asar|plist|png|jpg|jpeg|svg|log)$/i.test(text)
      || /^(?:npm|pnpm|yarn|node|git|curl|open|lsof|plutil|rg|osascript|launchctl)(?:\\s+|$)/.test(text)
      || /^(?:Command|Cmd|Ctrl|Control|Shift|Option|Alt|Enter|Escape)\\s*\\+/i.test(text);
  }

  function shouldPreserveWhole(text) {
    if (isProtectedLiteral(text)) {
      return true;
    }
    for (const regex of preserveRegexes) {
      regex.lastIndex = 0;
      const match = regex.exec(text);
      if (match && match[0] === text) {
        return true;
      }
    }
    return false;
  }

  const lowerExact = {};
  for (const [key, val] of Object.entries(exact)) {
    const norm = key.replace(/[\\u00a0\\s]+/g, " ").trim();
    if (norm.length >= 3 && LATIN_RE.test(norm) && !shouldPreserveWhole(norm)) {
      const low = norm.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(lowerExact, low)) {
        lowerExact[low] = val;
      }
    }
  }

  function lookupGroupTranslation(groupTrimmed) {
    if (!groupTrimmed || shouldPreserveWhole(groupTrimmed)) {
      return null;
    }
    if (Object.prototype.hasOwnProperty.call(exact, groupTrimmed)) {
      return exact[groupTrimmed];
    }
    const norm = groupTrimmed.replace(/[\\u00a0\\s]+/g, " ");
    if (Object.prototype.hasOwnProperty.call(exact, norm)) {
      return exact[norm];
    }
    const low = norm.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(lowerExact, low)) {
      return lowerExact[low];
    }
    return null;
  }

  function replaceTrimmed(original, trimmed, replacement) {
    const start = original.indexOf(trimmed);
    if (start === -1) {
      return replacement;
    }
    return original.slice(0, start) + replacement + original.slice(start + trimmed.length);
  }

  function collectRanges(value, regexes) {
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
      const previous = merged[merged.length - 1];
      if (!previous || range.start > previous.end) {
        merged.push({ start: range.start, end: range.end });
      } else if (range.end > previous.end) {
        previous.end = range.end;
      }
    }
    return merged;
  }

  function preserveSegments(value, transform) {
    const ranges = collectRanges(value, preserveRegexes);
    if (ranges.length === 0) {
      return transform(value);
    }
    let cursor = 0;
    let output = "";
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

  const PARTIAL_VERB_RESTORE = {
    "配置": ["Configure"],
    "打开": ["Open"],
    "启用": ["Enable"],
    "禁用": ["Disable"],
    "切换": ["Toggle"],
    "添加": ["Add"],
    "编辑": ["Edit"],
    "关闭": ["Close"],
    "删除": ["Delete"],
    "移除": ["Remove"],
    "复制": ["Copy"],
    "重启": ["Restart"],
    "停止": ["Stop"],
    "恢复": ["Resume"],
    "暂停": ["Pause"],
    "选择": ["Select", "Choose"],
    "正在加载": ["Loading"]
  };

  function recoverPartialTranslation(normalized) {
    const m = /^([\\u4e00-\\u9fff]+)\\s+([A-Za-z].+)$/.exec(normalized);
    if (!m) {
      return null;
    }
    const candidates = PARTIAL_VERB_RESTORE[m[1]];
    if (!candidates) {
      return null;
    }
    const rest = m[2];
    for (const verb of candidates) {
      const restored = verb + " " + rest;
      if (Object.prototype.hasOwnProperty.call(exact, restored)) {
        return exact[restored];
      }
      const lower = restored.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(lowerExact, lower)) {
        return lowerExact[lower];
      }
    }
    return null;
  }

  function isUntranslatedProseGroup(groupTrimmed) {
    if (!groupTrimmed || shouldPreserveWhole(groupTrimmed)) {
      return false;
    }
    if (/[.,;!?()]/.test(groupTrimmed) && /[a-z]{2,}/i.test(groupTrimmed)) {
      return true;
    }
    const words = groupTrimmed.split(/\\s+/).filter(Boolean);
    if (words.length >= 2 && words.some((w) => /^[a-z]{2,}$/.test(w))) {
      return true;
    }
    return false;
  }

  function applyPatterns(text) {
    let output = text;
    for (const pattern of patternEntries) {
      pattern.regex.lastIndex = 0;
      let aborted = false;
      const next = output.replace(pattern.regex, (...args) => {
        const groups = args.slice(1, args.length - 2);
        return pattern.target.replace(/\\$(\\d+)/g, (_, numStr) => {
          const index = Number(numStr) - 1;
          const rawGroup = groups[index];
          if (rawGroup === undefined) {
            return "$" + numStr;
          }
          if (pattern.translateGroups.includes(index + 1)) {
            const groupTrimmed = rawGroup.trim();
            const translatedGroup = lookupGroupTranslation(groupTrimmed);
            if (translatedGroup) {
              return rawGroup.replace(groupTrimmed, translatedGroup);
            }
            if (isUntranslatedProseGroup(groupTrimmed)) {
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

  function translateUnprotectedSegment(segment) {
    const trimmed = segment.trim();
    if (!trimmed) {
      return segment;
    }
    const normalized = trimmed.replace(/[\\u00a0\\s]+/g, " ");
    if (Object.prototype.hasOwnProperty.call(exact, trimmed)) {
      return replaceTrimmed(segment, trimmed, exact[trimmed]);
    }
    if (normalized !== trimmed && Object.prototype.hasOwnProperty.call(exact, normalized)) {
      return replaceTrimmed(segment, trimmed, exact[normalized]);
    }
    const lowerKey = normalized.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(lowerExact, lowerKey) && !shouldPreserveWhole(normalized)) {
      return replaceTrimmed(segment, trimmed, lowerExact[lowerKey]);
    }
    let output = segment;
    for (const entry of inlineEntries) {
      entry.regex.lastIndex = 0;
      output = output.replace(entry.regex, entry.target);
    }
    return output;
  }

  function translateText(value) {
    if (typeof value !== "string" || value.trim().length === 0) {
      return value;
    }
    const trimmed = value.trim();
    const normalized = trimmed.replace(/[\\u00a0\\s]+/g, " ");
    if (Object.prototype.hasOwnProperty.call(exact, trimmed)) {
      return replaceTrimmed(value, trimmed, exact[trimmed]);
    }
    if (normalized !== trimmed && Object.prototype.hasOwnProperty.call(exact, normalized)) {
      return replaceTrimmed(value, trimmed, exact[normalized]);
    }
    if (shouldPreserveWhole(trimmed) || (normalized !== trimmed && shouldPreserveWhole(normalized))) {
      return value;
    }
    const lowerKey = normalized.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(lowerExact, lowerKey)) {
      return replaceTrimmed(value, trimmed, lowerExact[lowerKey]);
    }
    const recovered = recoverPartialTranslation(normalized);
    if (recovered) {
      return replaceTrimmed(value, trimmed, recovered);
    }
    const patterned = applyPatterns(normalized);
    if (patterned !== normalized) {
      return replaceTrimmed(value, trimmed, patterned);
    }
    return preserveSegments(value, translateUnprotectedSegment);
  }

  function recordOvertranslation(value, next, element, source) {
    if (value === next || !CJK_RE.test(next)) {
      return;
    }
    for (const [group, regexes] of Object.entries(overRegexes)) {
      if (group === "brands" || group === "models") {
        continue;
      }
      for (const regex of regexes) {
        regex.lastIndex = 0;
        let match;
        while ((match = regex.exec(value)) !== null) {
          const token = match[0];
          if (!next.includes(token)) {
            overtranslated.push({
              at: new Date().toISOString(),
              source,
              group,
              before: value,
              after: next,
              tag: element && element.tagName ? element.tagName : null
            });
            return;
          }
        }
      }
    }
  }

  function isEditableControl(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }
    if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") {
      return true;
    }
    return element.getAttribute && element.getAttribute("contenteditable") === "true";
  }

  function shouldSkipText(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }
    if (skipTags.has(element.tagName)) {
      return true;
    }
    if (element.closest) {
      if (element.closest(contentSkipSelector)) {
        return true;
      }
      if (element.closest("[contenteditable=\\"true\\"]")) {
        return true;
      }
      if (skipSelector && element.closest(skipSelector)) {
        return true;
      }
    }
    return false;
  }

  function shouldSkipAttributes(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }
    if (element.tagName === "SCRIPT" || element.tagName === "STYLE" || element.tagName === "PRE" || element.tagName === "CODE") {
      return true;
    }
    // Allow translating placeholder / aria-label / title on inputs & editable boxes themselves
    // (never their text content or value), unless nested inside code/terminal/editor/chat body.
    if (isEditableControl(element)) {
      return Boolean(element.closest && element.closest(".monaco-editor, .cm-editor, .xterm, .terminal, [data-ag-zh-skip]"));
    }
    if (element.getAttribute && element.getAttribute("data-testid") === "user-message-content") {
      return false;
    }
    if (element.closest && element.closest(contentSkipSelector)) {
      return true;
    }
    return false;
  }

  function translateAttributes(element) {
    if (shouldSkipAttributes(element)) {
      return;
    }
    const isTextInput = element.tagName === "TEXTAREA"
      || (element.tagName === "INPUT" && !["button", "submit", "reset"].includes(String(element.type || "text").toLowerCase()));
    for (const attributeName of attributeNames) {
      if (attributeName === "value" && isTextInput) {
        continue;
      }
      if (!element.hasAttribute(attributeName)) {
        continue;
      }
      const value = element.getAttribute(attributeName);
      if (!value || !value.trim()) {
        continue;
      }
      const trimmed = value.trim();
      const normalized = trimmed.replace(/[\\u00a0\\s]+/g, " ");
      const attrMap = attributesMap[attributeName];
      const direct = attrMap && (Object.prototype.hasOwnProperty.call(attrMap, trimmed)
        ? attrMap[trimmed]
        : (Object.prototype.hasOwnProperty.call(attrMap, normalized) ? attrMap[normalized] : attrMap[value]));
      const next = direct ? replaceTrimmed(value, trimmed, direct) : translateText(value);
      if (next !== value) {
        recordOvertranslation(value, next, element, "attribute:" + attributeName);
        element.setAttribute(attributeName, next);
      }
    }
  }

  function translateTitle() {
    if (typeof document.title === "string" && document.title.trim()) {
      const next = translateText(document.title);
      if (next !== document.title) {
        document.title = next;
      }
    }
  }

  function translateNode(root) {
    if (!root) {
      return;
    }
    if (root.nodeType === Node.TEXT_NODE) {
      const parent = root.parentElement;
      if (parent && parent.tagName === "TITLE") {
        translateTitle();
        return;
      }
      if (!shouldSkipText(parent)) {
        const value = root.nodeValue;
        const next = translateText(value);
        if (next !== value) {
          recordOvertranslation(value, next, parent, "text");
          root.nodeValue = next;
        }
      }
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
      return;
    }
    if (root.nodeType === Node.ELEMENT_NODE) {
      translateAttributes(root);
      if (shouldSkipText(root)) {
        return;
      }
      if (root.shadowRoot) {
        observeRoot(root.shadowRoot);
        translateNode(root.shadowRoot);
      }
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let node = walker.currentNode;
    while (node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        translateAttributes(node);
        if (node.shadowRoot && !shouldSkipText(node)) {
          observeRoot(node.shadowRoot);
          translateNode(node.shadowRoot);
        }
      } else if (node.nodeType === Node.TEXT_NODE && !shouldSkipText(node.parentElement)) {
        const value = node.nodeValue;
        const next = translateText(value);
        if (next !== value) {
          recordOvertranslation(value, next, node.parentElement, "text");
          node.nodeValue = next;
        }
      }
      node = walker.nextNode();
    }
  }

  function observeRoot(root) {
    if (!root || root.__ANTIGRAVITY_ZH_CN_OBSERVED__) {
      return;
    }
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "characterData") {
          translateNode(record.target);
        } else if (record.type === "attributes") {
          translateAttributes(record.target);
        } else {
          for (const node of record.addedNodes) {
            translateNode(node);
          }
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: attributeNames
    });
    root.__ANTIGRAVITY_ZH_CN_OBSERVED__ = true;
    observers.push(observer);
  }

  let patchedFeatureProto = null;
  let origFeatureProtoGet = null;
  let lastCmRefreshDispatch = null;

  function enableWebContextMenus() {
    try {
      const rootEl = document.querySelector("#root") || (document.body && document.body.firstElementChild);
      if (!rootEl) {
        return false;
      }
      const fk = Object.keys(rootEl).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactContainer$"));
      if (!fk) {
        return false;
      }
      const queue = [rootEl[fk]];
      const seen = new WeakSet();
      let steps = 0;
      let changed = false;
      while (queue.length > 0 && steps < 5000) {
        const fiber = queue.shift();
        if (!fiber || seen.has(fiber)) {
          continue;
        }
        seen.add(fiber);
        steps++;
        const v = fiber.memoizedProps && fiber.memoizedProps.value;
        if (v && typeof v.get === "function" && v.getCache instanceof Map) {
          let resolvedCm = null;
          try {
            resolvedCm = v.get("contextMenuSystem");
          } catch {}
          if (resolvedCm && typeof resolvedCm.useNativeMenu === "boolean") {
            const proto = Object.getPrototypeOf(v);
            if (proto && !proto.__ANTIGRAVITY_ZH_CN_CM_PATCHED__ && typeof proto.get === "function") {
              origFeatureProtoGet = proto.get;
              patchedFeatureProto = proto;
              proto.get = function(name, ...rest) {
                const res = origFeatureProtoGet.call(this, name, ...rest);
                if (name === "contextMenuSystem" && res && typeof res === "object" && res.useNativeMenu === true) {
                  return Object.assign({}, res, { useNativeMenu: false });
                }
                return res;
              };
              proto.__ANTIGRAVITY_ZH_CN_CM_PATCHED__ = true;
              changed = true;
            }
            if (resolvedCm.useNativeMenu === true) {
              v.getCache.delete("contextMenuSystem");
              changed = true;
            }
            if (changed) {
              let parent = fiber.return;
              let pSteps = 0;
              while (parent && pSteps < 5) {
                let hook = parent.memoizedState;
                let hSteps = 0;
                while (hook && hSteps < 60) {
                  if (typeof hook.memoizedState === "number" && hook.queue && typeof hook.queue.dispatch === "function") {
                    lastCmRefreshDispatch = hook.queue.dispatch;
                    try {
                      hook.queue.dispatch((n) => (typeof n === "number" ? n + 1 : 1));
                    } catch {}
                    break;
                  }
                  hook = hook.next;
                  hSteps++;
                }
                if (lastCmRefreshDispatch) {
                  break;
                }
                parent = parent.return;
                pSteps++;
              }
            }
            break;
          }
        }
        if (fiber.child) {
          queue.push(fiber.child);
        }
        if (fiber.sibling) {
          queue.push(fiber.sibling);
        }
      }
      return changed;
    } catch {
      return false;
    }
  }

  function translateNow() {
    enableWebContextMenus();
    translateTitle();
    translateNode(document.documentElement || document.body);
  }

  observeRoot(document.documentElement || document.body);
  translateNow();

  window.__ANTIGRAVITY_ZH_CN_PACK__ = {
    active: true,
    version: dictionary.version,
    hash: dictionaryHash,
    schema: "v9",
    translateNow,
    getOvertranslated() {
      return overtranslated.slice(-200);
    },
    stop() {
      for (const observer of observers) {
        observer.disconnect();
      }
      if (patchedFeatureProto && origFeatureProtoGet) {
        try {
          patchedFeatureProto.get = origFeatureProtoGet;
          delete patchedFeatureProto.__ANTIGRAVITY_ZH_CN_CM_PATCHED__;
          if (typeof lastCmRefreshDispatch === "function") {
            lastCmRefreshDispatch((n) => (typeof n === "number" ? n + 1 : 1));
          }
        } catch {}
      }
      if (document.documentElement) {
        delete document.documentElement.__ANTIGRAVITY_ZH_CN_OBSERVED__;
      }
      if (document.body) {
        delete document.body.__ANTIGRAVITY_ZH_CN_OBSERVED__;
      }
      this.active = false;
    }
  };

  return { ok: true, status: "installed", version: dictionary.version, hash: dictionaryHash, schema: "v9" };
})()`;
}
