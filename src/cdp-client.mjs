const DEFAULT_TIMEOUT_MS = 1200;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function isTargetAllowed(target, options = {}) {
  if (!target || typeof target !== 'object' || !target.webSocketDebuggerUrl) {
    return false;
  }

  let wsUrl;
  try {
    wsUrl = new URL(target.webSocketDebuggerUrl);
  } catch {
    return false;
  }
  if (!LOOPBACK_HOSTS.has(wsUrl.hostname)) {
    return false;
  }

  if (options.allowAnyBrand) {
    return ['page', 'webview', 'background_page', 'other'].includes(target.type)
      || /antigravity/i.test(`${target.title ?? ''} ${target.url ?? ''}`);
  }

  // Strict production guard: only inject into Antigravity's own Hub page or built-in plugin:// iframe panels,
  // never guest webviews, third-party external iframes, data: curtains, or external browser tabs.
  if (target.type === 'iframe') {
    return typeof target.url === 'string' && target.url.startsWith('plugin://');
  }

  if (target.type !== 'page') {
    return false;
  }

  let pageUrl;
  try {
    pageUrl = new URL(target.url);
  } catch {
    return false;
  }

  if (pageUrl.protocol !== 'https:' && pageUrl.protocol !== 'http:') {
    return false;
  }

  if (!LOOPBACK_HOSTS.has(pageUrl.hostname)) {
    return false;
  }

  if (Array.isArray(options.allowedPorts) && options.allowedPorts.length > 0) {
    const port = Number(pageUrl.port || (pageUrl.protocol === 'https:' ? 443 : 80));
    if (!options.allowedPorts.includes(port)) {
      return false;
    }
  }

  return true;
}

export async function listInspectableTargets(port, options = {}) {
  const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`, options);
  if (!Array.isArray(targets)) {
    return [];
  }
  return targets.filter((target) => isTargetAllowed(target, options));
}

export async function isAntigravityCdpPort(port, options = {}) {
  try {
    const version = await fetchJson(`http://127.0.0.1:${port}/json/version`, options);
    if (!version || (!version.Browser && !version.webSocketDebuggerUrl)) {
      return false;
    }
    if (options.allowAnyBrand) {
      return true;
    }
    const ua = String(version['User-Agent'] ?? '');
    const browser = String(version.Browser ?? '');
    return /Antigravity\//i.test(ua) || /Antigravity\//i.test(browser);
  } catch {
    return false;
  }
}

export async function isCdpPort(port, options = {}) {
  return isAntigravityCdpPort(port, options);
}

export async function injectIntoPort(port, expression, options = {}) {
  const targets = await listInspectableTargets(port, options);
  const results = [];
  for (const target of targets) {
    try {
      const result = await evaluateOnWebSocket(target.webSocketDebuggerUrl, expression, options);
      results.push({ ok: true, port, targetId: target.id, title: target.title, url: target.url, result });
    } catch (error) {
      results.push({ ok: false, port, targetId: target.id, title: target.title, url: target.url, error: error.message });
    }
  }
  return results;
}

export async function evaluateExpressionOnPort(port, expression, options = {}) {
  const targets = await listInspectableTargets(port, options);
  const results = [];
  for (const target of targets) {
    try {
      const result = await evaluateOnWebSocket(target.webSocketDebuggerUrl, expression, options);
      results.push({ ok: true, port, targetId: target.id, title: target.title, url: target.url, result });
    } catch (error) {
      results.push({ ok: false, port, targetId: target.id, title: target.title, url: target.url, error: error.message });
    }
  }
  return results;
}

export async function evaluateOnWebSocket(webSocketUrl, expression, options = {}) {
  const connection = await openCdp(webSocketUrl, options);
  try {
    await connection.send('Runtime.enable');
    const response = await connection.send('Runtime.evaluate', {
      expression,
      awaitPromise: false,
      returnByValue: true
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.text || 'Runtime.evaluate failed');
    }
    return response.result?.value ?? response.result?.description ?? null;
  } finally {
    connection.close();
  }
}

export async function openCdp(webSocketUrl, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const socket = new WebSocket(webSocketUrl);
  const pending = new Map();
  let nextId = 1;

  await waitForOpen(socket, timeoutMs);

  socket.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!payload.id || !pending.has(payload.id)) {
      return;
    }
    const { resolve, reject, timer } = pending.get(payload.id);
    clearTimeout(timer);
    pending.delete(payload.id);
    if (payload.error) {
      reject(new Error(payload.error.message || 'CDP command failed'));
    } else {
      resolve(payload.result ?? {});
    }
  });

  socket.addEventListener('close', () => {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('CDP socket closed'));
    }
    pending.clear();
  });

  return {
    send(method, params = {}) {
      const id = nextId++;
      const message = JSON.stringify({ id, method, params });
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP command timed out: ${method}`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        socket.send(message);
      });
    },
    close() {
      try {
        socket.close();
      } catch {
        // best effort
      }
    }
  };
}

export async function fetchJson(url, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function waitForOpen(socket, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('CDP socket open timed out'));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('error', onError);
    };
    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('CDP socket error'));
    };
    socket.addEventListener('open', onOpen);
    socket.addEventListener('error', onError);
  });
}
