/**
 * Multi-backend external subagent providers for AGY Beautify (Zero-Dependency ESM):
 * 1. Official OpenAI Codex CLI (`codex exec --json`)
 * 2. Generic OpenAI-compatible API (`/chat/completions` & `/responses`) with built-in sandboxed tool loop
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { homedir } from 'node:os';
import path, { delimiter, dirname, join, relative, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import tls from 'node:tls';
import { getConfigDir } from './settings.mjs';

export const CODEX_DEFAULT_MODELS = [
  { id: 'default', name: 'Codex CLI 默认模型（跟随 ~/.codex 配置）', isDefault: true },
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  { id: 'gpt-5.4', name: 'GPT-5.4' },
  { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' },
];

export const OPENAI_API_PRESETS = [
  { id: 'deepseek', name: 'DeepSeek 官方 API', baseUrl: 'https://api.deepseek.com/v1', wireApi: 'chat', sampleModel: 'deepseek-chat' },
  { id: 'openai', name: 'OpenAI 官方 API', baseUrl: 'https://api.openai.com/v1', wireApi: 'responses', sampleModel: 'gpt-6.3-astra' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', wireApi: 'chat', sampleModel: 'openai/gpt-6.3-astra' },
  { id: 'siliconflow', name: '硅基流动 SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', wireApi: 'chat', sampleModel: 'deepseek-ai/DeepSeek-V3' },
  { id: 'ollama', name: '本地 Ollama (免 Key)', baseUrl: 'http://127.0.0.1:11434/v1', wireApi: 'chat', sampleModel: 'qwen2.5-coder:14b' },
  { id: 'lmstudio', name: '本地 LM Studio (免 Key)', baseUrl: 'http://127.0.0.1:1234/v1', wireApi: 'chat', sampleModel: 'local-model' },
];

const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

function makeCodedError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

export function resolveBackendForProvider(provider = '', fallbackBackend = 'deepseek-harness') {
  const p = String(provider || '').trim().toLowerCase();
  if (p === 'codex-cli') return 'codex-cli';
  if (p === 'openai-api' || p.startsWith('api-')) return 'openai-api';
  if (p && p !== 'chatgpt-siwc') return 'deepseek-harness';
  if (['deepseek-harness', 'codex-cli', 'openai-api'].includes(fallbackBackend)) {
    return fallbackBackend;
  }
  return 'deepseek-harness';
}

export function isLocalOrPrivateHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.startsWith('127.')) return true;
  if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa') || !h.includes('.')) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^(fc|fd)[0-9a-f]{2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h)) return true;
  return false;
}

export function normalizeOpenAiBaseUrl(raw) {
  const txt = String(raw || '').trim();
  if (!txt) throw new Error('API Base URL 不能为空');
  let url;
  try {
    url = new URL(txt);
  } catch {
    throw new Error('API Base URL 格式无效，请输入完整的 https://... 或本机 http://127.0.0.1:... 地址');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('API Base URL 不能包含内嵌凭据、查询参数或片段');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalOrPrivateHost(url.hostname))) {
    throw new Error('公网 API 地址必须使用 HTTPS；仅本机与局域网地址允许明文 HTTP');
  }
  let p = url.pathname.replace(/\/+$/, '');
  p = p.replace(/\/(chat\/completions|responses|models)$/i, '');
  url.pathname = p || '/';
  return `${url.origin}${p}`;
}

export function sanitizeConnSlug(raw, fallback = 'custom') {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned || fallback;
}

export function sanitizeApiConnections(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const id = sanitizeConnSlug(item.id || item.name, '');
    if (!id || seen.has(id)) continue;
    let baseUrl = '';
    try {
      baseUrl = normalizeOpenAiBaseUrl(item.baseUrl);
    } catch {
      continue;
    }
    seen.add(id);
    const wireApi = ['auto', 'chat', 'responses'].includes(item.wireApi) ? item.wireApi : 'auto';
    const reasoningEffort = REASONING_EFFORTS.includes(item.reasoningEffort) ? item.reasoningEffort : '';
    const models = [];
    const seenModels = new Set();
    if (Array.isArray(item.models)) {
      for (const m of item.models.slice(0, 120)) {
        const mId = typeof m === 'string' ? m.trim() : String(m?.id || '').trim();
        if (!mId || mId.length > 96 || !/^[a-zA-Z0-9._:/-]+$/.test(mId) || seenModels.has(mId)) continue;
        seenModels.add(mId);
        const mName = typeof m === 'object' && typeof m?.name === 'string' && m.name.trim()
          ? m.name.trim().slice(0, 96)
          : mId;
        const ctx = typeof m === 'object' && Number.isInteger(Number(m?.contextTokens)) && Number(m.contextTokens) > 0
          ? Number(m.contextTokens)
          : 0;
        models.push({ id: mId, name: mName, ...(ctx ? { contextTokens: ctx } : {}) });
      }
    }
    out.push({
      id,
      name: String(item.name || id).trim().slice(0, 40) || id,
      baseUrl,
      wireApi,
      reasoningEffort,
      models,
      enabled: item.enabled !== false,
    });
  }
  return out;
}

// ============================================================================
// Secure Local Secrets Store (`ext-provider-secrets.json`, mode 0600)
// ============================================================================

export function getExtProviderSecretsPath(configDir = '') {
  return join(configDir || getConfigDir(), 'ext-provider-secrets.json');
}

export function readExtProviderSecrets(configDir = '') {
  const fp = getExtProviderSecretsPath(configDir);
  try {
    if (!existsSync(fp)) return { version: 1, apiKeys: {} };
    const parsed = JSON.parse(readFileSync(fp, 'utf8'));
    return {
      version: 1,
      apiKeys: parsed?.apiKeys && typeof parsed.apiKeys === 'object' ? { ...parsed.apiKeys } : {},
    };
  } catch {
    return { version: 1, apiKeys: {} };
  }
}

export function writeExtProviderSecrets(next, configDir = '') {
  const fp = getExtProviderSecretsPath(configDir);
  mkdirSync(dirname(fp), { recursive: true });
  const payload = {
    version: 1,
    apiKeys: next?.apiKeys && typeof next.apiKeys === 'object' ? next.apiKeys : {},
  };
  const tmp = `${fp}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  try {
    renameSync(tmp, fp);
  } catch {
    writeFileSync(fp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    try { unlinkSync(tmp); } catch {}
  }
  if (process.platform !== 'win32') {
    try { chmodSync(fp, 0o600); } catch {}
  }
  return payload;
}

export function saveApiConnectionKey(connId, apiKey, configDir = '') {
  const slug = sanitizeConnSlug(connId, '');
  if (!slug) throw new Error('连接 ID 无效');
  const secrets = readExtProviderSecrets(configDir);
  const cleaned = String(apiKey || '').trim();
  if (!cleaned) {
    delete secrets.apiKeys[slug];
  } else {
    secrets.apiKeys[slug] = cleaned;
  }
  writeExtProviderSecrets(secrets, configDir);
  return { ok: true, connId: slug, hasApiKey: Boolean(cleaned) };
}

export function getApiConnectionKey(connId, configDir = '') {
  const slug = sanitizeConnSlug(connId, '');
  if (!slug) return '';
  const secrets = readExtProviderSecrets(configDir);
  return String(secrets.apiKeys?.[slug] || '').trim();
}

export function deleteApiConnectionKey(connId, configDir = '') {
  const slug = sanitizeConnSlug(connId, '');
  if (!slug) return;
  const secrets = readExtProviderSecrets(configDir);
  if (Object.prototype.hasOwnProperty.call(secrets.apiKeys, slug)) {
    delete secrets.apiKeys[slug];
    writeExtProviderSecrets(secrets, configDir);
  }
}

export function collectAllProviderSecrets(configDir = '') {
  const s = readExtProviderSecrets(configDir);
  const list = [];
  for (const val of Object.values(s.apiKeys || {})) {
    if (typeof val === 'string' && val.trim().length >= 6) list.push(val.trim());
  }
  return list;
}

// ============================================================================
// Proxy-Aware Pure-Node HTTP/HTTPS Transport (Supports No-TUN HTTP CONNECT)
// ============================================================================

function shouldBypassProxy(hostname, env = process.env) {
  if (isLocalOrPrivateHost(hostname)) return true;
  const noProxy = String(env.NO_PROXY || env.no_proxy || '').trim();
  if (!noProxy) return false;
  const h = String(hostname || '').toLowerCase();
  for (const raw of noProxy.split(',')) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    if (entry === '*') return true;
    const clean = entry.replace(/^\./, '');
    if (h === clean || h.endsWith('.' + clean)) return true;
  }
  return false;
}

function resolveProxyForUrl(targetUrl, overrideProxyUrl = '', env = process.env) {
  if (shouldBypassProxy(targetUrl.hostname, env)) return null;
  const raw = String(
    overrideProxyUrl
    || (targetUrl.protocol === 'https:' ? (env.HTTPS_PROXY || env.https_proxy) : (env.HTTP_PROXY || env.http_proxy))
    || env.ALL_PROXY
    || env.all_proxy
    || '',
  ).trim();
  if (!raw) return null;
  try {
    const pUrl = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    if (pUrl.protocol !== 'http:' && pUrl.protocol !== 'https:') return null;
    return {
      host: pUrl.hostname,
      port: Number(pUrl.port) || (pUrl.protocol === 'https:' ? 443 : 80),
      auth: (pUrl.username || pUrl.password)
        ? 'Basic ' + Buffer.from(`${decodeURIComponent(pUrl.username)}:${decodeURIComponent(pUrl.password)}`).toString('base64')
        : '',
    };
  } catch {
    return null;
  }
}

function openHttpConnectTunnel(proxy, targetHost, targetPort, signal, timeoutMs = 15_000) {
  return new Promise((resolveSock, rejectSock) => {
    let settled = false;
    const finish = (err, sock) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) rejectSock(err);
      else resolveSock(sock);
    };
    const sock = net.connect({ host: proxy.host, port: proxy.port });
    const onAbort = () => {
      sock.destroy();
      finish(signal?.reason || new Error('Request aborted'));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      sock.destroy();
      finish(new Error(`代理建连超时 (${proxy.host}:${proxy.port})`));
    }, timeoutMs);
    timer.unref?.();

    let buf = '';
    const onData = chunk => {
      buf += chunk.toString('latin1');
      const endIdx = buf.indexOf('\r\n\r\n');
      if (endIdx < 0) {
        if (buf.length > 8192) {
          sock.destroy();
          finish(new Error('代理 CONNECT 响应头过长'));
        }
        return;
      }
      sock.off('data', onData);
      const statusLine = buf.slice(0, buf.indexOf('\r\n'));
      const m = /^HTTP\/\d\.\d\s+(\d{3})/.exec(statusLine);
      const code = m ? Number(m[1]) : 0;
      if (code !== 200) {
        sock.destroy();
        finish(new Error(`代理 CONNECT 隧道失败 (${statusLine || 'HTTP ' + code})`));
        return;
      }
      const leftover = buf.slice(endIdx + 4);
      if (leftover.length > 0) sock.unshift(Buffer.from(leftover, 'latin1'));
      finish(null, sock);
    };

    sock.on('error', err => finish(new Error(`无法连接代理 ${proxy.host}:${proxy.port}: ${err.message}`)));
    sock.on('connect', () => {
      const hdrs = [
        `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
        `Host: ${targetHost}:${targetPort}`,
        'Proxy-Connection: Keep-Alive',
      ];
      if (proxy.auth) hdrs.push(`Proxy-Authorization: ${proxy.auth}`);
      sock.write(hdrs.join('\r\n') + '\r\n\r\n');
      sock.on('data', onData);
    });
  });
}

/**
 * Streaming-capable pure Node.js HTTP/HTTPS request with optional HTTP CONNECT proxy tunnel.
 * Resolves to `{ status, headers, response, sentBytes }` where `response` is an IncomingMessage stream.
 */
export async function providerHttpRequest(urlStr, {
  method = 'GET',
  headers = {},
  body = null,
  signal = undefined,
  timeoutMs = 30_000,
  proxyUrl = '',
} = {}) {
  const target = new URL(urlStr);
  const isHttps = target.protocol === 'https:';
  const targetPort = Number(target.port) || (isHttps ? 443 : 80);
  const proxy = resolveProxyForUrl(target, proxyUrl);
  const bodyBuf = body == null
    ? null
    : Buffer.isBuffer(body)
      ? body
      : Buffer.from(typeof body === 'string' ? body : String(body), 'utf8');

  const reqHeaders = { ...headers };
  if (bodyBuf && !Object.keys(reqHeaders).some(k => k.toLowerCase() === 'content-length')) {
    reqHeaders['content-length'] = String(bodyBuf.length);
  }

  let tunnelSocket = null;
  if (proxy && isHttps) {
    tunnelSocket = await openHttpConnectTunnel(proxy, target.hostname, targetPort, signal, Math.min(timeoutMs, 15_000));
  }

  return await new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let sentBytes = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) rejectPromise(err);
      else resolvePromise(val);
    };

    const reqOpts = isHttps
      ? {
        hostname: target.hostname,
        port: targetPort,
        path: `${target.pathname}${target.search}`,
        method,
        headers: reqHeaders,
        agent: false,
        ...(tunnelSocket
          ? {
            createConnection: () => tls.connect({
              socket: tunnelSocket,
              servername: target.hostname,
            }),
          }
          : {}),
      }
      : proxy
        ? {
          hostname: proxy.host,
          port: proxy.port,
          path: target.href,
          method,
          headers: {
            ...reqHeaders,
            host: target.host,
            ...(proxy.auth ? { 'proxy-authorization': proxy.auth } : {}),
          },
          agent: false,
        }
        : {
          hostname: target.hostname,
          port: targetPort,
          path: `${target.pathname}${target.search}`,
          method,
          headers: reqHeaders,
          agent: false,
        };

    const req = (isHttps ? https : http).request(reqOpts, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400) {
        res.destroy();
        finish(makeCodedError('unexpected_redirect', `请求被服务端重定向 (HTTP ${status})，出于凭据安全策略已拦截`, { status, sentBytes }));
        return;
      }
      // Keep abort & idle-timeout active for the streaming body lifetime so Stop / stalled SSE never hangs
      const onResAbort = () => {
        res.destroy(signal?.reason || new Error('Request aborted'));
      };
      const cleanupRes = () => {
        signal?.removeEventListener('abort', onResAbort);
        res.setTimeout(0);
      };
      if (signal?.aborted) {
        onResAbort();
        finish(signal.reason || new Error('Request aborted'));
        return;
      }
      signal?.addEventListener('abort', onResAbort, { once: true });
      res.setTimeout(timeoutMs, () => {
        res.destroy(new Error(`响应流超时 (${Math.round(timeoutMs / 1000)}s)`));
      });
      res.once('end', cleanupRes);
      res.once('close', cleanupRes);
      res.once('error', cleanupRes);
      finish(null, { status, headers: res.headers, response: res, sentBytes });
    });

    const onAbort = () => {
      req.destroy(signal?.reason || new Error('Request aborted'));
    };
    if (signal?.aborted) {
      req.destroy(signal.reason || new Error('Request aborted'));
      finish(signal.reason || new Error('Request aborted'));
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      req.destroy(new Error(`网络请求超时 (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);
    timer.unref?.();

    req.on('error', err => {
      if (tunnelSocket && !tunnelSocket.destroyed) tunnelSocket.destroy();
      finish(Object.assign(err, { sentBytes }));
    });

    if (bodyBuf) {
      sentBytes = true;
      req.write(bodyBuf);
    } else {
      sentBytes = true;
    }
    req.end();
  });
}

async function readStreamText(stream, maxBytes = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > maxBytes) {
      stream.destroy();
      throw new Error('服务端响应体积超过安全上限');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function providerJsonRequest(urlStr, opts = {}) {
  const { status, headers, response } = await providerHttpRequest(urlStr, opts);
  const rawText = await readStreamText(response);
  let json = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {}
  return { status, ok: status >= 200 && status < 300, headers, json, rawText };
}

// ============================================================================
// Generic OpenAI-Compatible Model Discovery
// ============================================================================

export async function discoverOpenAiModels({ baseUrl, apiKey = '', proxyUrl = '', signal = undefined, requestJsonImpl = null } = {}) {
  const normalized = normalizeOpenAiBaseUrl(baseUrl);
  const headers = { accept: 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const reqFn = requestJsonImpl || providerJsonRequest;
  const res = await reqFn(`${normalized}/models`, {
    method: 'GET',
    headers,
    signal,
    timeoutMs: 20_000,
    proxyUrl,
  });
  if (!res.ok) {
    const detail = res.json?.error?.message || res.rawText?.slice(0, 140) || '';
    throw new Error(`拉取模型列表失败 (HTTP ${res.status}${detail ? ': ' + detail : ''})`);
  }
  const rawList = Array.isArray(res.json?.data)
    ? res.json.data
    : Array.isArray(res.json?.models)
      ? res.json.models
      : null;
  if (!rawList) throw new Error('服务端返回的 /models 格式不受支持（缺少 data 数组）');
  const models = [];
  const seen = new Set();
  for (const item of rawList) {
    const id = String(item?.id || item?.slug || '').trim();
    if (!id || id.length > 96 || !/^[a-zA-Z0-9._:/-]+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const ctx = Number(item?.context_window ?? item?.context_length ?? item?.max_context_length ?? 0);
    models.push({
      id,
      name: (typeof item?.name === 'string' && item.name.trim()) ? item.name.trim().slice(0, 96) : id,
      ...(Number.isInteger(ctx) && ctx > 0 ? { contextTokens: ctx } : {}),
    });
  }
  models.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return models;
}

// ============================================================================
// Official OpenAI Codex CLI Backend (`codex exec --json`)
// ============================================================================

function findBinaryInPath(cmd, envPath = process.env.PATH || '') {
  if (!cmd || !envPath) return '';
  for (const dir of String(envPath).split(delimiter)) {
    const clean = dir.trim().replace(/^"|"$/g, '');
    if (!clean) continue;
    const full = join(clean, cmd);
    try {
      accessSync(full, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
      return full;
    } catch {}
  }
  return '';
}

let cachedWinAppxCodexPath = null;

function discoverCodexDesktopBins({ configText = '', codexHome = '', localApp = '', home = homedir(), platform = process.platform } = {}) {
  const found = [];
  const push = p => {
    const clean = String(p || '').trim();
    if (clean && !found.includes(clean)) found.push(clean);
  };

  if (platform === 'win32') {
    // (a) Fast 0ms extraction from ~/.codex/config.toml (e.g. MSIX notify binary path)
    if (configText) {
      const m = /([A-Za-z]:[\\/]+[^"'\r\n]*?WindowsApps[\\/]+OpenAI\.Codex_[^\\/"'\r\n]+)/i.exec(configText);
      if (m) {
        const pkgDir = m[1].replace(/\\\\/g, '\\');
        push(join(pkgDir, 'app', 'resources', 'codex.exe'));
      }
    }

    // (b) Direct WindowsApps scan (works when ACL allows listing; sorted newest version first)
    const winAppsRoot = join(process.env.ProgramFiles || 'C:\\Program Files', 'WindowsApps');
    try {
      const dirs = readdirSync(winAppsRoot)
        .filter(d => /^OpenAI\.Codex_\d/i.test(d))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const d of dirs.slice(0, 3)) {
        push(join(winAppsRoot, d, 'app', 'resources', 'codex.exe'));
      }
    } catch {}

    // (c) Standard local installer paths
    if (localApp) {
      push(join(localApp, 'Programs', 'Codex', 'resources', 'codex.exe'));
      push(join(localApp, 'Programs', 'OpenAI Codex', 'resources', 'codex.exe'));
    }

    // (d) Cached PowerShell Get-AppxPackage fallback (only for real user home, never synthetic test homes)
    const isRealUserHome = resolve(home) === resolve(homedir());
    if (isRealUserHome && codexHome && existsSync(codexHome) && !found.some(p => existsSync(p))) {
      if (cachedWinAppxCodexPath === null) {
        try {
          const out = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', '(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation'],
            { encoding: 'utf8', timeout: 3000, windowsHide: true },
          );
          const loc = out.status === 0 ? String(out.stdout || '').trim().split(/\r?\n/)[0]?.trim() : '';
          cachedWinAppxCodexPath = loc ? join(loc, 'app', 'resources', 'codex.exe') : '';
        } catch {
          cachedWinAppxCodexPath = '';
        }
      }
      if (cachedWinAppxCodexPath) push(cachedWinAppxCodexPath);
    }
  } else if (platform === 'darwin') {
    push('/Applications/Codex.app/Contents/Resources/codex');
    push(join(home, 'Applications', 'Codex.app', 'Contents', 'Resources', 'codex'));
  }

  return found;
}

function readCodexCachedModels(modelsCacheFile) {
  if (!modelsCacheFile || !existsSync(modelsCacheFile)) return [];
  try {
    const raw = JSON.parse(readFileSync(modelsCacheFile, 'utf8'));
    const list = Array.isArray(raw?.models) ? raw.models : Array.isArray(raw) ? raw : [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      const vis = String(item?.visibility || '').trim().toLowerCase();
      if (vis === 'hide' || vis === 'hidden') continue;
      if (vis && vis !== 'list') continue;
      const id = String(item?.slug || item?.id || '').trim();
      if (!id || !/^[a-zA-Z0-9._:/-]{1,96}$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      const name = (typeof item?.display_name === 'string' && item.display_name.trim())
        ? item.display_name.trim().slice(0, 96)
        : (typeof item?.name === 'string' && item.name.trim())
          ? item.name.trim().slice(0, 96)
          : id;
      out.push({ id, name });
      if (out.length >= 30) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function detectCodexCli({ customPath = '', home = homedir(), env = process.env } = {}) {
  const codexHome = env.CODEX_HOME || join(home, '.codex');
  const authFile = join(codexHome, 'auth.json');
  const configFile = join(codexHome, 'config.toml');
  const modelsCacheFile = join(codexHome, 'models_cache.json');
  const hasAuthFile = existsSync(authFile);
  const hasEnvApiKey = Boolean(String(env.OPENAI_API_KEY || '').trim());

  let configText = '';
  let configuredModel = '';
  if (existsSync(configFile)) {
    try {
      configText = readFileSync(configFile, 'utf8');
      const m = /^\s*model\s*=\s*["']([^"']+)["']/m.exec(configText);
      if (m && /^[a-zA-Z0-9._:/-]{1,96}$/.test(m[1])) configuredModel = m[1].trim();
    } catch {}
  }
  const cachedModels = readCodexCachedModels(modelsCacheFile);

  const candidates = [];
  const push = (p, source) => {
    const clean = String(p || '').trim().replace(/^["']|["']$/g, '');
    if (clean && !candidates.some(c => c.path === clean)) candidates.push({ path: clean, source });
  };
  if (customPath) push(customPath, 'custom');
  for (const name of (process.platform === 'win32' ? ['codex.cmd', 'codex.exe', 'codex'] : ['codex'])) {
    const found = findBinaryInPath(name, env.PATH || '');
    if (found) push(found, 'path');
  }
  const localApp = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  if (process.platform === 'win32') {
    const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
    push(join(appData, 'npm', 'codex.cmd'), 'npm-global');
    push(join(appData, 'npm', 'codex.exe'), 'npm-global');
    push(join(localApp, 'pnpm', 'codex.cmd'), 'pnpm-global');
    push(join(home, '.bun', 'bin', 'codex.exe'), 'bun-global');
  } else {
    push('/opt/homebrew/bin/codex', 'homebrew');
    push('/usr/local/bin/codex', 'usr-local');
    push(join(home, '.npm-global', 'bin', 'codex'), 'npm-global');
    push(join(home, '.local', 'bin', 'codex'), 'local-bin');
    push(join(home, '.bun', 'bin', 'codex'), 'bun-global');
  }
  for (const dp of discoverCodexDesktopBins({ configText, codexHome, localApp, home })) {
    push(dp, 'desktop-app');
  }

  let binPath = '';
  let source = 'none';
  for (const cand of candidates) {
    if (existsSync(cand.path)) {
      binPath = resolve(cand.path);
      source = cand.source;
      break;
    }
  }

  return {
    installed: Boolean(binPath),
    source,
    binPath,
    displayPath: binPath,
    codexHome,
    hasAuthFile,
    hasEnvApiKey,
    configuredModel,
    cachedModels,
    authReadyHint: Boolean(hasAuthFile || hasEnvApiKey),
  };
}

export function buildCodexSpawnSpec({
  detected,
  permissionMode = 'read-only',
  model = '',
  sessionId = '',
  extraDirs = [],
  env = process.env,
} = {}) {
  if (!detected?.installed || !detected.binPath) {
    throw new Error('未检测到官方 OpenAI Codex CLI（codex）。请先执行 `npm i -g @openai/codex` 并运行 `codex login`，或在高级选项中指定路径。');
  }
  const safePerm = ['read-only', 'workspace-write', 'danger-full-access'].includes(permissionMode)
    ? permissionMode
    : 'read-only';
  const cleanModel = String(model || '').trim();
  const useModel = cleanModel && cleanModel !== 'default' && /^[a-zA-Z0-9._:/-]{1,96}$/.test(cleanModel) ? cleanModel : '';
  const cleanSid = String(sessionId || '').trim();
  const isResume = Boolean(cleanSid && /^[a-zA-Z0-9._-]{6,120}$/.test(cleanSid));

  const args = ['-a', 'never', 'exec'];
  if (isResume) {
    args.push('--sandbox', safePerm, 'resume', '--json', '--skip-git-repo-check');
    if (useModel) args.push('-m', useModel);
    args.push(cleanSid, '-');
  } else {
    args.push('--json', '--skip-git-repo-check', '--sandbox', safePerm);
    if (useModel) args.push('-m', useModel);
    if (Array.isArray(extraDirs)) {
      for (const d of extraDirs.slice(0, 6)) {
        if (typeof d === 'string' && d.trim()) args.push('--add-dir', d.trim());
      }
    }
    args.push('-');
  }

  const bin = detected.binPath;
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
  if (isWinCmd) {
    // Prefer direct node invocation of npm-installed @openai/codex JS entry to avoid cmd.exe quoting issues
    const npmEntry = join(dirname(bin), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (existsSync(npmEntry)) {
      return {
        command: process.execPath,
        args: [npmEntry, ...args],
        env,
        shell: false,
        windowsHide: true,
      };
    }
    return {
      command: process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', bin, ...args],
      env,
      shell: false,
      windowsHide: true,
    };
  }
  return {
    command: bin,
    args,
    env,
    shell: false,
    windowsHide: true,
  };
}

export function parseCodexJsonLine(line) {
  const s = String(line || '').trim();
  if (!s || s[0] !== '{') return null;
  try {
    const obj = JSON.parse(s);
    if (!obj || typeof obj !== 'object' || typeof obj.type !== 'string') return null;
    return obj;
  } catch {
    return null;
  }
}

// ============================================================================
// Built-In Sandboxed Workspace Tools & Dual-Protocol OpenAI Agent Loop
// ============================================================================

const TOOL_SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '__pycache__', '.venv', 'target']);

function resolveWorkspacePath(rawPath, workspaceRoot, { allowOutsideRead = false } = {}) {
  const root = resolve(workspaceRoot || process.cwd());
  const rel = String(rawPath || '.').trim();
  const target = path.isAbsolute(rel) ? resolve(rel) : resolve(root, rel);
  const relToRoot = relative(root, target);
  const inside = relToRoot !== '..' && !relToRoot.startsWith('..' + path.sep) && !path.isAbsolute(relToRoot);
  if (!inside && !allowOutsideRead) {
    throw new Error(`路径越界：操作被安全限制在工作区 ${root} 内 (${rel})`);
  }
  return target;
}

export function buildWorkspaceToolDefs(permissionMode = 'read-only') {
  const tools = [
    {
      name: 'read_file',
      description: 'Read a UTF-8 text file with 1-based line numbers (capped at 400 lines per call).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to workspace root (or absolute inside workspace).' },
          start_line: { type: 'integer', description: '1-based start line (default 1).' },
          end_line: { type: 'integer', description: '1-based end line inclusive (default start_line + 250).' },
        },
        required: ['path'],
      },
    },
    {
      name: 'list_dir',
      description: 'List files and subdirectories in a workspace directory (max depth 3, max 150 entries).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path relative to workspace (default ".").' },
          depth: { type: 'integer', description: 'Max recursion depth 1..3 (default 2).' },
        },
      },
    },
    {
      name: 'grep_search',
      description: 'Search text or regex pattern recursively in workspace files (skips node_modules/.git).',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Search string or JavaScript regular expression.' },
          path: { type: 'string', description: 'Optional subdirectory or single file path (default ".").' },
          max_matches: { type: 'integer', description: 'Max matches to return (default 40, max 80).' },
        },
        required: ['pattern'],
      },
    },
    {
      name: 'find_files',
      description: 'Find workspace files whose path contains a substring or matches a simple wildcard (*).',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Filename substring or wildcard like "*.mjs".' },
          path: { type: 'string', description: 'Optional subdirectory (default ".").' },
        },
        required: ['pattern'],
      },
    },
  ];

  if (permissionMode === 'workspace-write' || permissionMode === 'danger-full-access') {
    tools.push(
      {
        name: 'write_file',
        description: 'Create or overwrite a UTF-8 file inside the workspace.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Target file path inside the workspace.' },
            content: { type: 'string', description: 'Complete file content to write.' },
          },
          required: ['path', 'content'],
        },
      },
      {
        name: 'edit_file',
        description: 'Replace an exact unique string occurrence inside a workspace file.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Target file path inside the workspace.' },
            old_text: { type: 'string', description: 'Exact existing text to replace.' },
            new_text: { type: 'string', description: 'Replacement text.' },
          },
          required: ['path', 'old_text', 'new_text'],
        },
      },
    );
  }

  if (permissionMode === 'danger-full-access') {
    tools.push({
      name: 'run_command',
      description: 'Run a verification or build shell command inside the workspace (max 60s timeout).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to execute.' },
          timeout_sec: { type: 'integer', description: 'Timeout in seconds (5..60, default 30).' },
        },
        required: ['command'],
      },
    });
  }
  return tools;
}

function walkWorkspaceFiles(startDir, maxDepth = 6, maxFiles = 2000) {
  const files = [];
  const visit = (dir, depth) => {
    if (depth > maxDepth || files.length >= maxFiles) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (files.length >= maxFiles) break;
      if (ent.isDirectory()) {
        if (TOOL_SKIP_DIRS.has(ent.name)) continue;
        visit(join(dir, ent.name), depth + 1);
      } else if (ent.isFile()) {
        files.push(join(dir, ent.name));
      }
    }
  };
  visit(startDir, 0);
  return files;
}

export async function executeWorkspaceTool(name, args, {
  cwd,
  permissionMode = 'read-only',
  signal = undefined,
  onChangedFile = null,
} = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const root = resolve(cwd || process.cwd());

  if (name === 'read_file') {
    const target = resolveWorkspacePath(a.path, root, { allowOutsideRead: true });
    const st = statSync(target);
    if (!st.isFile()) throw new Error('目标不是普通文件');
    if (st.size > 4 * 1024 * 1024) throw new Error('文件大于 4MB，请使用 grep_search 定位');
    const lines = readFileSync(target, 'utf8').split(/\r?\n/);
    const start = Math.max(1, Number(a.start_line) || 1);
    const end = Math.min(lines.length, Math.max(start, Number(a.end_line) || (start + 249)));
    const cappedEnd = Math.min(end, start + 399);
    const body = lines.slice(start - 1, cappedEnd).map((ln, idx) => `${start + idx}: ${ln}`).join('\n');
    const trimmed = body.length > 28_000 ? body.slice(0, 28_000) + '\n...[truncated]' : body;
    return `File: ${target} (lines ${start}-${cappedEnd} of ${lines.length})\n${trimmed}`;
  }

  if (name === 'list_dir') {
    const target = resolveWorkspacePath(a.path || '.', root, { allowOutsideRead: true });
    const maxDepth = Math.max(1, Math.min(3, Number(a.depth) || 2));
    const out = [];
    const walk = (dir, depth) => {
      if (depth > maxDepth || out.length >= 150) return;
      let ents;
      try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      ents.sort((x, y) => (x.isDirectory() === y.isDirectory() ? x.name.localeCompare(y.name) : x.isDirectory() ? -1 : 1));
      for (const e of ents) {
        if (out.length >= 150) break;
        if (e.isDirectory() && TOOL_SKIP_DIRS.has(e.name)) continue;
        const full = join(dir, e.name);
        const rel = relative(target, full).replace(/\\/g, '/');
        out.push(e.isDirectory() ? `${rel}/` : rel);
        if (e.isDirectory()) walk(full, depth + 1);
      }
    };
    walk(target, 1);
    return out.length ? out.join('\n') : '(empty directory)';
  }

  if (name === 'find_files') {
    const target = resolveWorkspacePath(a.path || '.', root, { allowOutsideRead: true });
    const pat = String(a.pattern || '').trim();
    if (!pat) throw new Error('pattern 不能为空');
    const isWild = pat.includes('*') || pat.includes('?');
    const re = isWild
      ? new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i')
      : null;
    const all = walkWorkspaceFiles(target, 6, 3000);
    const hits = [];
    for (const f of all) {
      const rel = relative(root, f).replace(/\\/g, '/');
      const base = path.basename(f);
      const ok = re ? (re.test(base) || re.test(rel)) : rel.toLowerCase().includes(pat.toLowerCase());
      if (ok) {
        hits.push(rel);
        if (hits.length >= 120) break;
      }
    }
    return hits.length ? hits.join('\n') : '(no matching files)';
  }

  if (name === 'grep_search') {
    const target = resolveWorkspacePath(a.path || '.', root, { allowOutsideRead: true });
    const pat = String(a.pattern || '');
    if (!pat) throw new Error('pattern 不能为空');
    let re;
    try {
      re = new RegExp(pat, 'i');
    } catch {
      re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    const cap = Math.max(1, Math.min(80, Number(a.max_matches) || 40));
    const st = statSync(target);
    const fileList = st.isFile() ? [target] : walkWorkspaceFiles(target, 6, 1500);
    const hits = [];
    for (const f of fileList) {
      if (hits.length >= cap) break;
      let fStat;
      try { fStat = statSync(f); } catch { continue; }
      if (fStat.size > 1024 * 1024) continue;
      let text;
      try { text = readFileSync(f, 'utf8'); } catch { continue; }
      if (text.includes('\0')) continue;
      const lines = text.split(/\r?\n/);
      const rel = relative(root, f).replace(/\\/g, '/');
      for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i])) {
          hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
          if (hits.length >= cap) break;
        }
      }
    }
    return hits.length ? hits.join('\n') : '(no matches)';
  }

  if (name === 'write_file') {
    if (permissionMode === 'read-only') throw new Error('当前为 read-only 只读模式，禁止写文件');
    const target = resolveWorkspacePath(a.path, root, { allowOutsideRead: false });
    const content = String(a.content ?? '');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
    const rel = relative(root, target).replace(/\\/g, '/');
    onChangedFile?.(rel);
    return `Wrote ${Buffer.byteLength(content, 'utf8')} bytes to ${rel}`;
  }

  if (name === 'edit_file') {
    if (permissionMode === 'read-only') throw new Error('当前为 read-only 只读模式，禁止改文件');
    const target = resolveWorkspacePath(a.path, root, { allowOutsideRead: false });
    const oldText = String(a.old_text ?? '');
    const newText = String(a.new_text ?? '');
    if (!oldText) throw new Error('old_text 不能为空');
    const raw = readFileSync(target, 'utf8');
    const idx = raw.indexOf(oldText);
    if (idx < 0) throw new Error('未在目标文件中找到精确匹配的 old_text');
    const second = raw.indexOf(oldText, idx + oldText.length);
    if (second >= 0) throw new Error('old_text 在文件中出现多次，请提供更多上下文行使其唯一');
    const next = raw.slice(0, idx) + newText + raw.slice(idx + oldText.length);
    writeFileSync(target, next, 'utf8');
    const rel = relative(root, target).replace(/\\/g, '/');
    onChangedFile?.(rel);
    return `Updated ${rel} successfully`;
  }

  if (name === 'run_command') {
    if (permissionMode !== 'danger-full-access') throw new Error('当前权限上限不支持执行 shell 命令（需开启全自动放权）');
    const cmdStr = String(a.command || '').trim();
    if (!cmdStr) throw new Error('command 不能为空');
    const sec = Math.max(5, Math.min(60, Number(a.timeout_sec) || 30));
    return await new Promise(resolveCmd => {
      const isWin = process.platform === 'win32';
      const child = spawn(
        isWin ? 'powershell.exe' : 'sh',
        isWin ? ['-NoProfile', '-NonInteractive', '-Command', cmdStr] : ['-c', cmdStr],
        { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let out = '';
      let errOut = '';
      const append = (cur, chunk) => (cur.length < 16_000 ? cur + chunk.toString('utf8') : cur);
      child.stdout?.on('data', c => { out = append(out, c); });
      child.stderr?.on('data', c => { errOut = append(errOut, c); });
      const killChild = () => {
        try {
          if (isWin && child.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 });
          else child.kill('SIGKILL');
        } catch {}
      };
      const timer = setTimeout(() => { killChild(); }, sec * 1000);
      timer.unref?.();
      const onAb = () => killChild();
      signal?.addEventListener('abort', onAb, { once: true });
      child.on('close', code => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAb);
        const combined = [
          `exit_code=${code}`,
          out.trim() ? `stdout:\n${out.trim().slice(0, 12_000)}` : '',
          errOut.trim() ? `stderr:\n${errOut.trim().slice(0, 4_000)}` : '',
        ].filter(Boolean).join('\n');
        resolveCmd(combined);
      });
      child.on('error', err => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAb);
        resolveCmd(`spawn_error: ${err.message}`);
      });
    });
  }

  throw new Error(`未知工具: ${name}`);
}

async function* iterSseEvents(stream, signal) {
  const decoder = new StringDecoder('utf8');
  let buf = '';
  const flushFrames = function* (final = false) {
    buf = buf.replace(/\r\n/g, '\n');
    let sep;
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      const dataLines = [];
      let eventName = '';
      for (const rawLine of frame.split('\n')) {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) {
        yield { event: eventName, data: dataLines.join('\n') };
      }
    }
    if (final && buf.trim()) {
      const dataLines = buf
        .replace(/\r/g, '')
        .split('\n')
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).trimStart());
      if (dataLines.length > 0) yield { event: '', data: dataLines.join('\n') };
      buf = '';
    }
  };
  for await (const chunk of stream) {
    if (signal?.aborted) break;
    buf += Buffer.isBuffer(chunk) ? decoder.write(chunk) : String(chunk);
    yield* flushFrames(false);
  }
  buf += decoder.end();
  yield* flushFrames(true);
}

async function callChatCompletionsTurn({
  baseUrl,
  apiKey = '',
  model,
  messages,
  tools = [],
  reasoningEffort = '',
  signal,
  proxyUrl = '',
  timeoutMs = 90_000,
  httpRequestImpl = null,
}) {
  const url = `${normalizeOpenAiBaseUrl(baseUrl)}/chat/completions`;
  const payload = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (tools.length > 0) {
    payload.tools = tools.map(t => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
    payload.tool_choice = 'auto';
  }
  if (reasoningEffort) payload.reasoning_effort = reasoningEffort;

  const headers = {
    'content-type': 'application/json',
    accept: 'text/event-stream, application/json',
  };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  const reqFn = httpRequestImpl || providerHttpRequest;
  let { status, headers: resHeaders, response } = await reqFn(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
    timeoutMs,
    proxyUrl,
  });

  // Fallback once if an OpenAI-compatible gateway rejects `stream_options`
  if (status === 400 && payload.stream_options) {
    const errText = await readStreamText(response);
    if (/stream_options|unknown|unrecognized/i.test(errText)) {
      delete payload.stream_options;
      ({ status, headers: resHeaders, response } = await reqFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal,
        timeoutMs,
        proxyUrl,
      }));
    } else {
      throw makeCodedError('http_400', `API 返回 HTTP 400: ${errText.slice(0, 260)}`, { status: 400 });
    }
  }

  if (status < 200 || status >= 300) {
    const errText = await readStreamText(response);
    let parsedErr = null;
    try { parsedErr = JSON.parse(errText); } catch {}
    const msg = parsedErr?.error?.message || errText.slice(0, 240) || `HTTP ${status}`;
    throw makeCodedError(`http_${status}`, `API 请求失败 (HTTP ${status}): ${msg}`, { status });
  }

  const ctype = String(resHeaders?.['content-type'] || '');
  if (!/text\/event-stream/i.test(ctype)) {
    const raw = await readStreamText(response);
    const data = JSON.parse(raw);
    const msg = data?.choices?.[0]?.message || {};
    const u = data?.usage || {};
    const cached = Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0) || 0;
    const promptTotal = Number(u.prompt_tokens || 0) || 0;
    const output = Number(u.completion_tokens || 0) || 0;
    return {
      text: String(msg.content || ''),
      reasoningText: String(msg.reasoning_content || ''),
      toolCalls: (msg.tool_calls || []).map(tc => ({
        id: tc.id || `call_${crypto.randomBytes(4).toString('hex')}`,
        name: tc.function?.name || '',
        arguments: tc.function?.arguments || '{}',
      })),
      usage: {
        inputTokens: Math.max(0, promptTotal - cached),
        cacheReadTokens: cached,
        cacheWriteTokens: 0,
        outputTokens: output,
        totalTokens: Number(u.total_tokens) || (promptTotal + output),
      },
      assistantMessage: {
        role: 'assistant',
        content: msg.content || null,
        ...(Array.isArray(msg.tool_calls) && msg.tool_calls.length ? { tool_calls: msg.tool_calls } : {}),
      },
    };
  }

  let text = '';
  let reasoningText = '';
  const tcMap = new Map();
  let usage = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 };

  for await (const ev of iterSseEvents(response, signal)) {
    if (ev.data === '[DONE]') break;
    let obj;
    try { obj = JSON.parse(ev.data); } catch { continue; }
    if (obj.error) {
      throw makeCodedError(obj.error.code || 'stream_error', obj.error.message || JSON.stringify(obj.error));
    }
    const delta = obj.choices?.[0]?.delta;
    if (delta) {
      if (typeof delta.content === 'string') text += delta.content;
      if (typeof delta.reasoning_content === 'string') reasoningText += delta.reasoning_content;
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = Number.isInteger(tc.index) ? tc.index : tcMap.size;
          const prev = tcMap.get(idx) || { id: '', name: '', arguments: '' };
          if (tc.id) prev.id = tc.id;
          if (tc.function?.name) prev.name += tc.function.name;
          if (tc.function?.arguments) prev.arguments += tc.function.arguments;
          tcMap.set(idx, prev);
        }
      }
    }
    if (obj.usage && typeof obj.usage === 'object') {
      const u = obj.usage;
      const cached = Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0) || 0;
      const promptTotal = Number(u.prompt_tokens || 0) || 0;
      const output = Number(u.completion_tokens || 0) || 0;
      usage = {
        inputTokens: Math.max(0, promptTotal - cached),
        cacheReadTokens: cached,
        cacheWriteTokens: 0,
        outputTokens: output,
        totalTokens: Number(u.total_tokens) || (promptTotal + output),
      };
    }
  }

  const toolCalls = [...tcMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, tc]) => ({
      id: tc.id || `call_${crypto.randomBytes(4).toString('hex')}`,
      name: tc.name,
      arguments: tc.arguments || '{}',
    }))
    .filter(tc => tc.name);

  return {
    text,
    reasoningText,
    toolCalls,
    usage,
    assistantMessage: {
      role: 'assistant',
      content: text || null,
      ...(toolCalls.length
        ? {
          tool_calls: toolCalls.map(tc => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments },
          })),
        }
        : {}),
    },
  };
}

async function callResponsesTurn({
  baseUrl,
  apiKey = '',
  model,
  input,
  tools = [],
  reasoningEffort = '',
  promptCacheKey = '',
  signal,
  proxyUrl = '',
  timeoutMs = 120_000,
  httpRequestImpl = null,
}) {
  const url = `${normalizeOpenAiBaseUrl(baseUrl)}/responses`;
  const normalizedInput = input.map((item, idx) =>
    (idx === 0 && item?.role === 'system') ? { ...item, role: 'developer' } : item,
  );
  const payload = {
    model,
    input: normalizedInput,
    store: false,
    stream: true,
  };
  if (reasoningEffort) payload.reasoning = { effort: reasoningEffort };
  if (promptCacheKey) payload.prompt_cache_key = promptCacheKey;
  if (tools.length > 0) {
    payload.tools = tools.map(t => ({
      type: 'function',
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      strict: false,
    }));
    payload.parallel_tool_calls = false;
    payload.include = ['reasoning.encrypted_content'];
  }

  const headers = {
    'content-type': 'application/json',
    accept: 'text/event-stream',
  };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  const reqFn = httpRequestImpl || providerHttpRequest;
  const { status, response } = await reqFn(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
    timeoutMs,
    proxyUrl,
  });

  if (status < 200 || status >= 300) {
    const errText = await readStreamText(response);
    let parsedErr = null;
    try { parsedErr = JSON.parse(errText); } catch {}
    const msg = parsedErr?.error?.message || errText.slice(0, 240) || `HTTP ${status}`;
    throw makeCodedError(`http_${status}`, `Responses API 失败 (HTTP ${status}): ${msg}`, { status });
  }

  let text = '';
  let reasoningText = '';
  const outputItems = [];
  const toolCalls = [];
  let usage = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 };

  for await (const ev of iterSseEvents(response, signal)) {
    if (ev.data === '[DONE]') break;
    let obj;
    try { obj = JSON.parse(ev.data); } catch { continue; }
    const t = obj.type || ev.event;
    if (t === 'error' || t === 'response.failed') {
      const errBody = obj.error || obj.response?.error || obj;
      throw makeCodedError(errBody?.code || 'response_failed', errBody?.message || 'Responses API 执行失败');
    }
    if (t === 'response.output_text.delta' && typeof obj.delta === 'string') {
      text += obj.delta;
    } else if ((t === 'response.reasoning_summary_text.delta' || t === 'response.reasoning_text.delta') && typeof obj.delta === 'string') {
      reasoningText += obj.delta;
    } else if (t === 'response.output_item.done' && obj.item) {
      const it = obj.item;
      if (it.type === 'reasoning' && it.encrypted_content) {
        outputItems.push(it);
      } else if (it.type === 'function_call') {
        outputItems.push(it);
        toolCalls.push({
          id: it.call_id || it.id || `call_${crypto.randomBytes(4).toString('hex')}`,
          name: it.name || '',
          arguments: typeof it.arguments === 'string' ? it.arguments : JSON.stringify(it.arguments || {}),
        });
      } else if (it.type === 'message') {
        outputItems.push(it);
        if (!text && Array.isArray(it.content)) {
          for (const part of it.content) {
            if (part?.type === 'output_text' && typeof part.text === 'string') text += part.text;
          }
        }
      }
    } else if (t === 'response.completed' && obj.response) {
      const u = obj.response.usage || {};
      const cached = Number(u.input_tokens_details?.cached_tokens ?? 0) || 0;
      const inTotal = Number(u.input_tokens || 0) || 0;
      const outTotal = Number(u.output_tokens || 0) || 0;
      usage = {
        inputTokens: Math.max(0, inTotal - cached),
        cacheReadTokens: cached,
        cacheWriteTokens: 0,
        outputTokens: outTotal,
        totalTokens: Number(u.total_tokens) || (inTotal + outTotal),
      };
    }
  }

  return {
    text,
    reasoningText,
    toolCalls: toolCalls.filter(tc => tc.name),
    outputItems,
    usage,
  };
}

export function createHttpSessionStore({ ttlMs = 15 * 60_000, maxSessions = 24 } = {}) {
  const sessions = new Map();
  const prune = () => {
    const now = Date.now();
    for (const [k, v] of sessions.entries()) {
      if (now - v.updatedAt > ttlMs) sessions.delete(k);
    }
    if (sessions.size > maxSessions) {
      const sorted = [...sessions.entries()].sort((a, b) => b[1].updatedAt - a[1].updatedAt);
      for (const [k] of sorted.slice(maxSessions)) sessions.delete(k);
    }
  };
  return {
    get: id => {
      prune();
      const s = sessions.get(id);
      return s ? { ...s, history: [...s.history] } : null;
    },
    set: (id, data) => {
      sessions.set(id, { ...data, updatedAt: Date.now() });
      prune();
    },
    clear: () => sessions.clear(),
  };
}

export async function runOpenAiAgentLoop({
  wireApi = 'chat', // 'chat' | 'responses'
  baseUrl = 'https://api.openai.com/v1',
  apiKey = '',
  model = '',
  reasoningEffort = '',
  prompt = '',
  cwd = process.cwd(),
  permissionMode = 'read-only',
  sessionId = '',
  isPing = false,
  sessionStore = null,
  autoFinalizePrompt = '',
  maxSteps = 12,
  softTimeoutMs = 180_000,
  totalTimeoutMs = 300_000,
  proxyUrl = '',
  signal = undefined,
  httpRequestImpl = null,
  onSession = null,
  onEvent = null,
  onUsage = null,
  onPhase = null,
  onChangedFile = null,
} = {}) {
  const effectiveWire = wireApi === 'responses' ? 'responses' : 'chat';
  const prior = sessionId && sessionStore ? sessionStore.get(sessionId) : null;
  const activeSid = (prior && prior.wireApi === effectiveWire && prior.model === model)
    ? sessionId
    : (sessionId || `api-${crypto.randomUUID().slice(0, 12)}`);
  onSession?.(activeSid);

  const systemText = [
    'You are an external workspace subagent orchestrated by Antigravity (AGY Beautify).',
    `Working directory: ${resolve(cwd || process.cwd())}`,
    `Permission mode: ${permissionMode}.`,
    'Be concise, evidence-based, and token-efficient. Cite exact file paths and line numbers for all claims.',
  ].join('\n');

  const history = (prior && prior.wireApi === effectiveWire && prior.model === model && Array.isArray(prior.history))
    ? [...prior.history]
    : [{ role: effectiveWire === 'responses' ? 'developer' : 'system', content: systemText }];

  history.push({ role: 'user', content: prompt });

  const tools = isPing ? [] : buildWorkspaceToolDefs(permissionMode);
  const startedAt = Date.now();
  const hardDeadline = startedAt + totalTimeoutMs;
  let finalText = '';
  let autoFinalized = false;
  let step = 0;

  const maxTurns = isPing ? 1 : Math.max(2, Math.min(24, Number(maxSteps) || 12));

  for (let turn = 1; turn <= maxTurns + 1; turn++) {
    signal?.throwIfAborted();
    const remainMs = hardDeadline - Date.now();
    if (remainMs <= 2_000) {
      throw new Error(`执行超时（>${Math.round(totalTimeoutMs / 1000)}s）`);
    }

    const needFinalize = !isPing && tools.length > 0 && (
      turn > maxTurns
      || (turn >= 3 && (Date.now() - startedAt) >= softTimeoutMs)
    );
    if (needFinalize) {
      autoFinalized = true;
      history.push({ role: 'user', content: autoFinalizePrompt || 'STOP calling tools immediately and output your final summary now.' });
      onPhase?.('finalizing', step);
      onEvent?.('status', '⏱️ 已达步数/时间软预算，自动收口汇总', `已完成 ${step} 步，禁止继续调工具`);
    } else {
      onPhase?.('thinking', step);
    }

    const turnTools = needFinalize ? [] : tools;
    const perTurnTimeout = Math.max(15_000, Math.min(120_000, remainMs));

    let res;
    if (effectiveWire === 'responses') {
      res = await callResponsesTurn({
        baseUrl,
        apiKey,
        model,
        input: history,
        tools: turnTools,
        reasoningEffort,
        promptCacheKey: activeSid,
        signal,
        proxyUrl,
        timeoutMs: perTurnTimeout,
        httpRequestImpl,
      });
    } else {
      res = await callChatCompletionsTurn({
        baseUrl,
        apiKey,
        model,
        messages: history,
        tools: turnTools,
        reasoningEffort,
        signal,
        proxyUrl,
        timeoutMs: perTurnTimeout,
        httpRequestImpl,
      });
    }

    onUsage?.(res.usage);
    if (res.reasoningText) {
      onEvent?.('thinking', `思考中 (Turn ${turn})`, res.reasoningText.slice(0, 320));
    }

    if (effectiveWire === 'responses') {
      if (res.outputItems.length > 0) {
        for (const item of res.outputItems) history.push(item);
      } else if (res.text) {
        history.push({ role: 'assistant', content: res.text });
      }
    } else {
      history.push(res.assistantMessage);
    }

    if (!res.toolCalls.length || needFinalize) {
      finalText = res.text || '';
      if (finalText) onEvent?.('text', '生成回复', finalText.slice(0, 320));
      break;
    }

    for (const tc of res.toolCalls) {
      signal?.throwIfAborted();
      step += 1;
      onPhase?.(`tool:${tc.name}`, step);
      onEvent?.('tool_call', `调用工具 ${tc.name}`, String(tc.arguments || '').slice(0, 220));
      let parsedArgs = {};
      try { parsedArgs = JSON.parse(tc.arguments || '{}'); } catch {}
      let toolOut = '';
      try {
        toolOut = await executeWorkspaceTool(tc.name, parsedArgs, {
          cwd,
          permissionMode,
          signal,
          onChangedFile,
        });
        onEvent?.('tool_result', '工具返回 (完成)', toolOut.slice(0, 220));
      } catch (err) {
        toolOut = `Tool Error: ${err?.message || String(err)}`;
        onEvent?.('tool_result', '工具返回 (失败)', toolOut.slice(0, 220));
      }
      if (effectiveWire === 'responses') {
        history.push({ type: 'function_call_output', call_id: tc.id, output: toolOut });
      } else {
        history.push({ role: 'tool', tool_call_id: tc.id, content: toolOut });
      }
    }
  }

  if (!isPing && sessionStore) {
    // Keep compact history bounded while ALWAYS slicing on a clean user-turn boundary
    // (never leaving orphan `role: 'tool'` or `function_call_output` items that cause HTTP 400).
    let trimmedHistory = history;
    if (history.length > 60) {
      let cut = history.length - 59;
      while (cut < history.length && history[cut]?.role !== 'user') cut++;
      trimmedHistory = cut < history.length ? [history[0], ...history.slice(cut)] : [history[0]];
    }
    sessionStore.set(activeSid, {
      wireApi: effectiveWire,
      model,
      history: trimmedHistory,
    });
  }

  return {
    sessionId: activeSid,
    finalText: finalText.trim(),
    autoFinalized,
    step,
  };
}
