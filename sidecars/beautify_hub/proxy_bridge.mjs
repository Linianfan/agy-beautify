import { execFile, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { homedir, networkInterfaces } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function toLf(text) {
  return String(text ?? '').replace(/\r\n/g, '\n');
}

function resolvePosixBash() {
  for (const cand of ['/bin/bash', '/usr/bin/bash', '/run/current-system/sw/bin/bash']) {
    if (existsSync(cand)) return cand;
  }
  return 'bash';
}

function safeChmodExec(filePath) {
  if (process.platform === 'win32') return;
  try { chmodSync(filePath, 0o755); } catch {}
}

function readSelfPluginVersion() {
  try {
    const manifestPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'plugin.json');
    const pkg = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (pkg?.version) return String(pkg.version).trim();
  } catch {}
  return '2.1.0';
}

export const DEFAULT_NO_PROXY = 'localhost,127.0.0.1,[::1],::1,0.0.0.0,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,.local';
export const COMMON_PROXY_PORTS = [
  { port: 7897, label: 'Clash Verge / Mihomo' },
  { port: 7890, label: 'Clash / ClashX' },
  { port: 6152, label: 'Surge (macOS)' },
  { port: 10809, label: 'v2rayN (HTTP)' },
  { port: 7891, label: 'Clash Mixed' },
  { port: 20171, label: 'v2rayA' },
  { port: 1087, label: 'Shadowsocks / ClashX' },
  { port: 10808, label: 'v2rayN / V2Box' },
  { port: 8080, label: 'Local HTTP Proxy' },
];
export const REQUIRED_CDP_ARGS = ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'];

export function ensureCdpArgs(args = []) {
  const list = Array.isArray(args) ? args.map(a => String(a || '').trim()).filter(Boolean) : [];
  const hasPort = list.some(a => /^--remote-debugging-port(?:=|$)/i.test(a));
  const hasAddr = list.some(a => /^--remote-debugging-address(?:=|$)/i.test(a));
  if (!hasPort) list.unshift('--remote-debugging-port=0');
  if (!hasAddr) list.push('--remote-debugging-address=127.0.0.1');
  return list;
}

export function getProxyLauncherDir(configDir = join(homedir(), '.gemini', 'config', 'agy-beautify')) {
  return join(configDir, 'proxy-launcher');
}

/**
 * Normalizes user input or Windows WinINet ProxyServer strings into a safe proxy URL.
 * Rejects shell metacharacters to guarantee safe propagation to scripts and arguments.
 */
export function normalizeProxyUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  // Reject control chars / shell metacharacters
  if (/[\r\n\0"'`$<>|&]/.test(s)) return '';

  // Handle Windows WinINet per-protocol string: "http=127.0.0.1:7897;https=127.0.0.1:7897"
  if (s.includes('=') && s.includes(';')) {
    const parts = s.split(';').map(p => p.trim()).filter(Boolean);
    const httpsPart = parts.find(p => /^https=/i.test(p));
    const httpPart = parts.find(p => /^http=/i.test(p));
    const socksPart = parts.find(p => /^socks=/i.test(p));
    if (httpsPart) s = 'http://' + httpsPart.slice(6).replace(/^https?:\/\//i, '');
    else if (httpPart) s = 'http://' + httpPart.slice(5).replace(/^https?:\/\//i, '');
    else if (socksPart) s = 'socks5://' + socksPart.slice(6).replace(/^socks5?:\/\//i, '');
    else s = parts[0].replace(/^[a-z0-9]+=/i, '');
  } else if (/^(https?|socks5?)=/i.test(s)) {
    const idx = s.indexOf('=');
    const proto = s.slice(0, idx).toLowerCase();
    const rest = s.slice(idx + 1).replace(/^[a-z0-9]+:\/\//i, '');
    s = (proto.startsWith('socks') ? 'socks5://' : 'http://') + rest;
  }

  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    s = 'http://' + s;
  }
  try {
    const u = new URL(s);
    if (!['http:', 'https:', 'socks5:', 'socks5h:', 'socks:'].includes(u.protocol)) return '';
    if (!u.hostname || !u.port) return '';
    const portNum = Number(u.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return '';
    const auth = u.username ? `${u.username}${u.password ? ':' + u.password : ''}@` : '';
    const proto = u.protocol === 'socks:' ? 'socks5:' : u.protocol;
    return `${proto}//${auth}${u.hostname}:${portNum}`;
  } catch {
    return '';
  }
}

export function parseProxyHostPort(proxyUrl) {
  const norm = normalizeProxyUrl(proxyUrl);
  if (!norm) return null;
  try {
    const u = new URL(norm);
    return {
      url: norm,
      protocol: u.protocol.replace(':', ''),
      host: u.hostname,
      port: Number(u.port),
    };
  } catch {
    return null;
  }
}

export function probeLocalPort(host, port, timeoutMs = 140) {
  return new Promise(resolve => {
    let settled = false;
    const done = ok => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch {}
      resolve(ok);
    };
    const sock = netConnect({ host, port });
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
  });
}

export async function readOsSystemProxy() {
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'reg',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
        { timeout: 3000, windowsHide: true },
      );
      const enableMatch = /ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/i.exec(stdout);
      const serverMatch = /ProxyServer\s+REG_SZ\s+([^\r\n]+)/i.exec(stdout);
      const enabled = enableMatch ? parseInt(enableMatch[1], 16) === 1 : false;
      const rawServer = serverMatch ? serverMatch[1].trim() : '';
      const url = normalizeProxyUrl(rawServer);
      return { enabled, rawServer, url: enabled ? url : '', configuredUrl: url };
    } catch {
      return { enabled: false, rawServer: '', url: '', configuredUrl: '' };
    }
  }
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('scutil', ['--proxy'], { timeout: 3000 });
      const getVal = key => {
        const m = new RegExp(`\\b${key}\\s*:\\s*([^\\r\\n]+)`).exec(stdout);
        return m ? m[1].trim() : '';
      };
      const httpsOn = getVal('HTTPSEnable') === '1';
      const httpOn = getVal('HTTPEnable') === '1';
      const socksOn = getVal('SOCKSEnable') === '1';
      let url = '';
      let rawServer = '';
      if (httpsOn && getVal('HTTPSProxy') && getVal('HTTPSPort')) {
        rawServer = `${getVal('HTTPSProxy')}:${getVal('HTTPSPort')}`;
        url = normalizeProxyUrl(`http://${rawServer}`);
      } else if (httpOn && getVal('HTTPProxy') && getVal('HTTPPort')) {
        rawServer = `${getVal('HTTPProxy')}:${getVal('HTTPPort')}`;
        url = normalizeProxyUrl(`http://${rawServer}`);
      } else if (socksOn && getVal('SOCKSProxy') && getVal('SOCKSPort')) {
        rawServer = `${getVal('SOCKSProxy')}:${getVal('SOCKSPort')}`;
        url = normalizeProxyUrl(`socks5://${rawServer}`);
      }
      return { enabled: Boolean(url), rawServer, url, configuredUrl: url };
    } catch {
      return { enabled: false, rawServer: '', url: '', configuredUrl: '' };
    }
  }
  if (process.platform === 'linux') {
    // 1. Check GNOME gsettings system proxy
    try {
      const { stdout: modeRaw } = await execFileAsync('gsettings', ['get', 'org.gnome.system.proxy', 'mode'], { timeout: 2000 });
      const mode = modeRaw.trim().replace(/^['"]|['"]$/g, '');
      if (mode === 'manual') {
        const readG = async (schema, key) => {
          try {
            const { stdout } = await execFileAsync('gsettings', ['get', schema, key], { timeout: 1500 });
            return stdout.trim().replace(/^['"]|['"]$/g, '');
          } catch { return ''; }
        };
        const [httpsH, httpsP, httpH, httpP, socksH, socksP] = await Promise.all([
          readG('org.gnome.system.proxy.https', 'host'),
          readG('org.gnome.system.proxy.https', 'port'),
          readG('org.gnome.system.proxy.http', 'host'),
          readG('org.gnome.system.proxy.http', 'port'),
          readG('org.gnome.system.proxy.socks', 'host'),
          readG('org.gnome.system.proxy.socks', 'port'),
        ]);
        let url = '';
        let rawServer = '';
        if (httpsH && Number(httpsP) > 0) {
          rawServer = `${httpsH}:${httpsP}`;
          url = normalizeProxyUrl(`http://${rawServer}`);
        } else if (httpH && Number(httpP) > 0) {
          rawServer = `${httpH}:${httpP}`;
          url = normalizeProxyUrl(`http://${rawServer}`);
        } else if (socksH && Number(socksP) > 0) {
          rawServer = `${socksH}:${socksP}`;
          url = normalizeProxyUrl(`socks5://${rawServer}`);
        }
        if (url) return { enabled: true, rawServer, url, configuredUrl: url };
      }
    } catch {}
    // 2. Check KDE Plasma kioslaverc proxy (kreadconfig6 / kreadconfig5)
    for (const kcmd of ['kreadconfig6', 'kreadconfig5']) {
      try {
        const { stdout: pt } = await execFileAsync(kcmd, ['--file', 'kioslaverc', '--group', 'Proxy Settings', '--key', 'ProxyType'], { timeout: 1500 });
        if (pt.trim() === '1') {
          const readK = async (k, defaultScheme = 'http') => {
            try {
              const { stdout } = await execFileAsync(kcmd, ['--file', 'kioslaverc', '--group', 'Proxy Settings', '--key', k], { timeout: 1500 });
              const cleaned = stdout.trim().replace(/\s+/g, ':').replace(/:+$/, '');
              if (!cleaned) return '';
              if (/^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)) return cleaned;
              return `${defaultScheme}://${cleaned}`;
            } catch { return ''; }
          };
          const [httpsK, httpK, socksK] = await Promise.all([
            readK('httpsProxy', 'http'),
            readK('httpProxy', 'http'),
            readK('socksProxy', 'socks5'),
          ]);
          const rawServer = httpsK || httpK || socksK;
          const url = normalizeProxyUrl(rawServer);
          if (url) return { enabled: true, rawServer, url, configuredUrl: url };
        }
        break;
      } catch {}
    }
  }
  const envUrl = normalizeProxyUrl(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy || '');
  return { enabled: Boolean(envUrl), rawServer: envUrl, url: envUrl, configuredUrl: envUrl };
}

export async function scanListeningProxies(osProxy = null) {
  const seen = new Set();
  const candidates = [];
  const addCand = (host, port, label, source) => {
    const key = `${host}:${port}`;
    if (!port || seen.has(key)) return;
    seen.add(key);
    candidates.push({ host, port, label, source, url: `http://${host}:${port}` });
  };
  if (osProxy?.url) {
    const parsed = parseProxyHostPort(osProxy.url);
    if (parsed) addCand(parsed.host, parsed.port, '系统代理', 'system');
  } else if (osProxy?.configuredUrl) {
    const parsed = parseProxyHostPort(osProxy.configuredUrl);
    if (parsed) addCand(parsed.host, parsed.port, '已配置的系统代理端口', 'system-saved');
  }
  for (const item of COMMON_PROXY_PORTS) {
    addCand('127.0.0.1', item.port, item.label, 'scan');
  }
  const results = await Promise.all(
    candidates.map(async c => ({ ...c, alive: await probeLocalPort(c.host, c.port, 140) })),
  );
  return results.filter(r => r.alive);
}

export function detectActiveTunAdapter(ifaces = networkInterfaces()) {
  const matched = [];
  for (const [name, addrs] of Object.entries(ifaces || {})) {
    const list = Array.isArray(addrs) ? addrs : [];
    const hasFakeIp = list.some(a => a && !a.internal && typeof a.address === 'string' && a.address.startsWith('198.18.'));
    const hasTunName = /\b(mihomo|clash|wintun|sing-?tun|meta|tun\d*|utun\d+|flclash|nekobox)\b/i.test(name);
    if (hasFakeIp || hasTunName) {
      const ipv4 = list.find(a => a?.family === 'IPv4')?.address || '';
      matched.push({ name, address: ipv4 });
    }
  }
  return { active: matched.length > 0, adapters: matched };
}

export function detectRunningProcessProxy(env = process.env) {
  const httpsProxy = normalizeProxyUrl(env.HTTPS_PROXY || env.https_proxy || '');
  const httpProxy = normalizeProxyUrl(env.HTTP_PROXY || env.http_proxy || '');
  const activeUrl = httpsProxy || httpProxy;
  const noProxy = String(env.NO_PROXY || env.no_proxy || '');
  return {
    injected: Boolean(activeUrl),
    proxyUrl: activeUrl,
    noProxy,
    nodeUseEnvProxy: String(env.NODE_USE_ENV_PROXY || '') === '1',
  };
}

export function isAntigravityExeName(filePath) {
  return /^antigravity(?:[-_.].*)?(?:\.exe|\.appimage)?$/i.test(basename(String(filePath || '')));
}

export function resolveAntigravityExecutable(execPath = process.execPath, { platform = process.platform, env = process.env, home = homedir(), existsImpl = existsSync, ppid = process.ppid, readlinkImpl = readlinkSync } = {}) {
  if (platform === 'linux') {
    const appImage = String(env?.APPIMAGE || '').trim();
    if (appImage && existsImpl(appImage)) return appImage;
  }
  if (execPath && isAntigravityExeName(execPath) && existsImpl(execPath)) {
    return execPath;
  }
  if (platform === 'win32') {
    const localApp = env?.LOCALAPPDATA || join(home, 'AppData', 'Local');
    const cands = [
      join(localApp, 'Programs', 'antigravity', 'Antigravity.exe'),
      join(localApp, 'Programs', 'Antigravity', 'Antigravity.exe'),
    ];
    for (const c of cands) {
      if (existsImpl(c)) return c;
    }
  }
  if (platform === 'darwin') {
    const macCands = [
      '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
      join(home, 'Applications', 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity'),
    ];
    for (const c of macCands) {
      if (existsImpl(c)) return c;
    }
  }
  if (platform === 'linux') {
    // Walk parent process exe via /proc when sidecar was launched via external node binary
    if (typeof ppid === 'number' && ppid > 1) {
      try {
        const parentExe = readlinkImpl(`/proc/${ppid}/exe`);
        if (parentExe && isAntigravityExeName(parentExe) && existsImpl(parentExe)) {
          return parentExe;
        }
      } catch {}
    }
    const linuxCands = [
      '/usr/bin/antigravity',
      '/usr/bin/antigravity-bin',
      '/usr/share/antigravity/antigravity',
      '/opt/google/antigravity/antigravity',
      '/opt/Antigravity/antigravity',
      '/opt/antigravity/antigravity',
      '/usr/lib/antigravity/antigravity',
      '/usr/lib64/antigravity/antigravity',
      '/snap/bin/antigravity',
      '/var/lib/flatpak/exports/bin/com.google.antigravity',
      join(home, '.local', 'share', 'flatpak', 'exports', 'bin', 'com.google.antigravity'),
      '/usr/local/bin/antigravity',
      join(home, '.local', 'bin', 'antigravity'),
      join(home, '.local', 'share', 'antigravity', 'antigravity'),
    ];
    for (const c of linuxCands) {
      if (existsImpl(c)) return c;
    }
    // Scan PATH for antigravity binary
    for (const dir of String(env?.PATH || '').split(':').filter(Boolean)) {
      for (const bin of ['antigravity', 'antigravity-bin']) {
        const cand = join(dir, bin);
        if (existsImpl(cand)) return cand;
      }
    }
  }
  return '';
}

/**
 * Tests real TLS reachability to Google Antigravity's API host strictly over the
 * specified local HTTP CONNECT proxy (bypasses TUN by dialing localhost proxy directly).
 */
export function testProxyConnectivity(proxyUrl, targetHost = 'daily-cloudcode-pa.googleapis.com', timeoutMs = 10000) {
  const parsed = parseProxyHostPort(proxyUrl);
  if (!parsed) {
    return Promise.resolve({ ok: false, error: '代理地址格式无效，请填写如 http://127.0.0.1:7897' });
  }
  if (parsed.protocol.startsWith('socks')) {
    // Quick TCP liveness check for SOCKS5 (direct CONNECT test only applies to HTTP proxies)
    const t0 = Date.now();
    return probeLocalPort(parsed.host, parsed.port, 800).then(alive => (
      alive
        ? { ok: true, latencyMs: Date.now() - t0, proxyUrl: parsed.url, targetHost, note: 'SOCKS5 端口在线（推荐使用混合 HTTP 端口以兼容全部子进程）' }
        : { ok: false, error: `无法连接到 ${parsed.host}:${parsed.port}，请先启动代理软件` }
    ));
  }

  return new Promise(resolve => {
    const t0 = Date.now();
    let settled = false;
    let rawSock = null;
    let tlsSock = null;
    const finish = res => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { tlsSock?.destroy(); } catch {}
      try { rawSock?.destroy(); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, error: `通过 ${parsed.host}:${parsed.port} 连接超时（>${timeoutMs}ms）` }), timeoutMs);

    rawSock = netConnect({ host: parsed.host, port: parsed.port });
    rawSock.once('error', err => {
      finish({ ok: false, error: `本地代理 ${parsed.host}:${parsed.port} 未启动或拒绝连接 (${err.code || err.message})` });
    });

    rawSock.once('connect', () => {
      rawSock.write(`CONNECT ${targetHost}:443 HTTP/1.1\r\nHost: ${targetHost}:443\r\nProxy-Connection: Keep-Alive\r\n\r\n`);
      let hdrBuf = '';
      const onData = chunk => {
        hdrBuf += chunk.toString('latin1');
        const idx = hdrBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        rawSock.off('data', onData);
        rawSock.pause();
        const statusLine = hdrBuf.slice(0, hdrBuf.indexOf('\r\n'));
        const codeMatch = /HTTP\/\d\.\d\s+(\d{3})/.exec(statusLine);
        const code = codeMatch ? Number(codeMatch[1]) : 0;
        if (code !== 200) {
          finish({ ok: false, error: `代理隧道握手失败：${statusLine || '未知响应'}` });
          return;
        }
        tlsSock = tlsConnect({ socket: rawSock, servername: targetHost });
        tlsSock.once('error', err => finish({ ok: false, error: `TLS 握手失败：${err.message}` }));
        tlsSock.once('secureConnect', () => {
          const tReq = Date.now();
          tlsSock.write(`HEAD / HTTP/1.1\r\nHost: ${targetHost}\r\nConnection: close\r\n\r\n`);
          let respBuf = '';
          tlsSock.on('data', d => {
            respBuf += d.toString('latin1');
            const nl = respBuf.indexOf('\r\n');
            if (nl !== -1) {
              const firstLine = respBuf.slice(0, nl);
              const httpCode = Number((/HTTP\/\d\.\d\s+(\d{3})/.exec(firstLine) || [])[1]) || 0;
              const nowTs = Date.now();
              finish({
                ok: httpCode > 0,
                httpStatus: httpCode,
                latencyMs: nowTs - t0,
                rttMs: Math.max(1, nowTs - tReq),
                proxyUrl: parsed.url,
                targetHost,
              });
            }
          });
        });
      };
      rawSock.on('data', onData);
    });
  });
}

export function buildWindowsLauncherPs1() {
  return `# AGY Beautify No-TUN Proxy Launcher (pure PowerShell, ZERO VBScript, zero app.asar modification)
$ErrorActionPreference = "SilentlyContinue"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfgPath = Join-Path $scriptDir "launcher_config.json"
if (-not (Test-Path $cfgPath)) { exit 1 }
$cfg = Get-Content -Raw -Encoding UTF8 $cfgPath | ConvertFrom-Json

function Normalize-Proxy([string]$raw) {
  if (-not $raw) { return "" }
  $s = $raw.Trim()
  if (-not $s) { return "" }
  if ($s -match "=" -and $s -match ";") {
    $parts = $s -split ";" | ForEach-Object { $_.Trim() } | Where-Object { $_ }
    $httpsP = $parts | Where-Object { $_ -match "^https=" } | Select-Object -First 1
    $httpP = $parts | Where-Object { $_ -match "^http=" } | Select-Object -First 1
    if ($httpsP) { $s = "http://" + ($httpsP.Substring(6) -replace "^https?://", "") }
    elseif ($httpP) { $s = "http://" + ($httpP.Substring(5) -replace "^https?://", "") }
    else { $s = ($parts[0] -replace "^[a-zA-Z0-9]+=", "") }
  } elseif ($s -match "^(https?|socks5?)=") {
    $idx = $s.IndexOf("=")
    $proto = $s.Substring(0, $idx).ToLower()
    $rest = $s.Substring($idx + 1) -replace "^[a-zA-Z0-9]+://", ""
    if ($proto.StartsWith("socks")) { $s = "socks5://" + $rest } else { $s = "http://" + $rest }
  }
  if ($s -notmatch "^[a-zA-Z][a-zA-Z0-9+.-]*://") { $s = "http://" + $s }
  return $s
}

function Test-PortAlive([string]$proxyUrl) {
  try {
    $u = [Uri]$proxyUrl
    if (-not $u.Host -or $u.Port -le 0) { return $false }
    $c = New-Object System.Net.Sockets.TcpClient
    $ar = $c.BeginConnect($u.Host, $u.Port, $null, $null)
    $ok = $ar.AsyncWaitHandle.WaitOne(180, $false)
    if ($ok -and $c.Connected) { $c.EndConnect($ar); $c.Close(); return $true }
    $c.Close()
    return $false
  } catch { return $false }
}

function Resolve-LiveProxy($cfg) {
  $sysEnabled = $false
  $sysUrl = ""
  try {
    $reg = Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"
    if ($reg.ProxyEnable -eq 1 -and $reg.ProxyServer) {
      $candSys = Normalize-Proxy $reg.ProxyServer
      if ($candSys -and (Test-PortAlive $candSys)) {
        $sysEnabled = $true
        $sysUrl = $candSys
      }
    }
  } catch {}

  if ($cfg.source -eq "manual" -and $cfg.proxyUrl) {
    $m = Normalize-Proxy $cfg.proxyUrl
    if ($m -and (Test-PortAlive $m)) { return @{ url = $m; fromSystem = ($sysEnabled -and $m -eq $sysUrl) } }
  }
  # 1. Live Windows System Proxy (WinINet)
  if ($sysEnabled -and $sysUrl) {
    return @{ url = $sysUrl; fromSystem = $true }
  }
  # 2. Fallback to configured manual proxy
  if ($cfg.proxyUrl) {
    $fb = Normalize-Proxy $cfg.proxyUrl
    if ($fb -and (Test-PortAlive $fb)) { return @{ url = $fb; fromSystem = $false } }
  }
  # 3. Auto-probe common local HTTP/Mixed proxy ports (prioritize HTTP 10809 before SOCKS-legacy 10808)
  foreach ($p in @(7897, 7890, 10809, 7891, 20171, 1087, 10808)) {
    $cand = "http://127.0.0.1:$p"
    if (Test-PortAlive $cand) { return @{ url = $cand; fromSystem = $false } }
  }
  return @{ url = ""; fromSystem = $false }
}

$exe = $cfg.antigravityExe
if (-not $exe -or -not (Test-Path $exe)) {
  $exe = Join-Path $env:LOCALAPPDATA "Programs\\antigravity\\Antigravity.exe"
}
if (-not (Test-Path $exe)) { exit 2 }

$forceNoTun = $false
$argList = New-Object System.Collections.Generic.List[string]
if ($cfg.extraArgs) {
  foreach ($a in $cfg.extraArgs) {
    if ($a) { $argList.Add([string]$a) }
  }
}
foreach ($a in $args) {
  if ([string]$a -eq "--agy-force-notun") {
    $forceNoTun = $true
  } elseif ($a) {
    $argList.Add([string]$a)
  }
}

# Always guarantee CDP debugging flags so AGY Beautify UI/i18n/dashboard never silently detach
$hasCdpPort = $false
$hasCdpAddr = $false
foreach ($x in $argList) {
  if ($x -like "--remote-debugging-port*") { $hasCdpPort = $true }
  if ($x -like "--remote-debugging-address*") { $hasCdpAddr = $true }
}
if (-not $hasCdpPort) { $argList.Insert(0, "--remote-debugging-port=0") }
if (-not $hasCdpAddr) { $argList.Add("--remote-debugging-address=127.0.0.1") }

if ($forceNoTun -or $cfg.enabled -ne $false) {
  $resolved = Resolve-LiveProxy $cfg
  $liveProxy = [string]$resolved.url
  $fromSys = [bool]$resolved.fromSystem
  if ($liveProxy) {
    $noProxy = if ($cfg.noProxy) { [string]$cfg.noProxy } else { "${DEFAULT_NO_PROXY}" }
    if ($noProxy -notlike "*[::1]*") { $noProxy = "[::1]," + $noProxy }
    if ($noProxy -notlike "*127.0.0.1*") { $noProxy = "127.0.0.1,localhost," + $noProxy }
    $env:HTTP_PROXY = $liveProxy
    $env:http_proxy = $liveProxy
    $env:HTTPS_PROXY = $liveProxy
    $env:https_proxy = $liveProxy
    $env:NO_PROXY = $noProxy
    $env:no_proxy = $noProxy
    $env:NODE_USE_ENV_PROXY = "1"
    # Only pass Chromium --proxy-server when Windows System Proxy is OFF;
    # when System Proxy is ON, let Electron use native WinINet so Cloud Conversations & WebSockets stay 100% compatible!
    if (-not $fromSys) {
      $hasProxyFlag = $false
      foreach ($x in $argList) { if ($x -like "--proxy-server=*") { $hasProxyFlag = $true } }
      if (-not $hasProxyFlag) {
        $argList.Add("--proxy-server=$liveProxy")
        $argList.Add("--proxy-bypass-list=localhost;127.0.0.1;[::1];<local>")
      }
    }
  }
}

$quotedArgs = @()
foreach ($a in $argList) {
  $s = [string]$a
  if ($s -match '[\\s;<>]' -and -not ($s.StartsWith('"') -and $s.EndsWith('"'))) {
    $quotedArgs += ('"' + ($s -replace '"', '\\"') + '"')
  } else {
    $quotedArgs += $s
  }
}

if ($quotedArgs.Count -gt 0) {
  Start-Process -FilePath $exe -ArgumentList $quotedArgs
} else {
  Start-Process -FilePath $exe
}
`;
}

export function buildWindowsCliProxyCmd() {
  return `@echo off
setlocal
REM AGY Beautify standalone CLI proxy wrapper (zero global env pollution)
set "SCRIPT_DIR=%~dp0"
set "CFG=%SCRIPT_DIR%launcher_config.json"
for /f "usebackq delims=" %%P in (\`powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$c = if (Test-Path '%CFG%') { Get-Content -Raw -Encoding UTF8 '%CFG%' | ConvertFrom-Json } else { $null }; $r = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -ErrorAction SilentlyContinue; $u = ''; if ($c -and $c.source -eq 'manual' -and $c.proxyUrl) { $u = $c.proxyUrl } elseif ($r -and $r.ProxyEnable -eq 1 -and $r.ProxyServer) { $u = $r.ProxyServer } elseif ($c -and $c.proxyUrl) { $u = $c.proxyUrl }; if ($u -and $u -notmatch '://') { $u = 'http://' + ($u -replace '^.*=','') }; Write-Output $u"\`) do set "AGY_LIVE_PROXY=%%P"
if "%AGY_LIVE_PROXY%"=="" set "AGY_LIVE_PROXY=http://127.0.0.1:7897"
set "HTTP_PROXY=%AGY_LIVE_PROXY%"
set "http_proxy=%AGY_LIVE_PROXY%"
set "HTTPS_PROXY=%AGY_LIVE_PROXY%"
set "https_proxy=%AGY_LIVE_PROXY%"
set "NO_PROXY=${DEFAULT_NO_PROXY}"
set "no_proxy=${DEFAULT_NO_PROXY}"
set "NODE_USE_ENV_PROXY=1"
if "%~1"=="" (
  echo [AGY Beautify CLI Proxy] Active proxy: %AGY_LIVE_PROXY%
  echo Usage: agy-proxy ^<command^> [args...]   e.g. agy-proxy agy --help
  exit /b 0
)
%*
`;
}

function buildPosixProxyHelpersSnippet() {
  return `json_str() {
  local key="$1"
  [ -f "$CFG" ] || return 0
  sed -n "s/^[[:space:]]*\\"$key\\"[[:space:]]*:[[:space:]]*\\"\\([^\\"]*\\)\\".*/\\1/p" "$CFG" | head -n 1
}

normalize_proxy_url() {
  local raw="$1"
  raw="$(printf '%s' "$raw" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  [ -n "$raw" ] || return 0
  case "$raw" in
    *://*) printf '%s\\n' "$raw" ;;
    *) printf 'http://%s\\n' "$raw" ;;
  esac
}

port_alive() {
  local host="$1"
  local port="$2"
  [ -n "$host" ] && [ -n "$port" ] || return 1
  case "$port" in
    *[!0-9]*|"") return 1 ;;
  esac
  if command -v timeout >/dev/null 2>&1; then
    if timeout 1 bash -c "exec 3<>\\"/dev/tcp/$host/$port\\"" >/dev/null 2>&1; then
      return 0
    fi
  fi
  if command -v nc >/dev/null 2>&1; then
    if nc -z -w 1 "$host" "$port" >/dev/null 2>&1; then
      return 0
    fi
  fi
  if command -v python3 >/dev/null 2>&1; then
    if python3 -c "import socket,sys; s=socket.create_connection((sys.argv[1], int(sys.argv[2])), 0.35); s.close()" "$host" "$port" >/dev/null 2>&1; then
      return 0
    fi
  fi
  if command -v node >/dev/null 2>&1; then
    if node -e "const n=require('net');const s=n.connect({host:process.argv[1],port:+process.argv[2]});s.setTimeout(350);s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1));s.on('timeout',()=>process.exit(1));" "$host" "$port" >/dev/null 2>&1; then
      return 0
    fi
  fi
  return 1
}

url_alive() {
  local u="$1"
  [ -n "$u" ] || return 1
  local hp="\${u#*://}"
  hp="\${hp##*@}"
  hp="\${hp%%/*}"
  local h="\${hp%:*}"
  local p="\${hp##*:}"
  h="\${h#[}"
  h="\${h%]}"
  port_alive "$h" "$p"
}

read_macos_proxy() {
  command -v scutil >/dev/null 2>&1 || return 0
  local out
  out="$(scutil --proxy 2>/dev/null || true)"
  local https_en http_en socks_en host port
  https_en="$(printf '%s\\n' "$out" | awk '$1 == "HTTPSEnable" {print $3; exit}')"
  if [ "$https_en" = "1" ]; then
    host="$(printf '%s\\n' "$out" | awk '$1 == "HTTPSProxy" {print $3; exit}')"
    port="$(printf '%s\\n' "$out" | awk '$1 == "HTTPSPort" {print $3; exit}')"
    [ -n "$host" ] && [ -n "$port" ] && { echo "http://$host:$port"; return 0; }
  fi
  http_en="$(printf '%s\\n' "$out" | awk '$1 == "HTTPEnable" {print $3; exit}')"
  if [ "$http_en" = "1" ]; then
    host="$(printf '%s\\n' "$out" | awk '$1 == "HTTPProxy" {print $3; exit}')"
    port="$(printf '%s\\n' "$out" | awk '$1 == "HTTPPort" {print $3; exit}')"
    [ -n "$host" ] && [ -n "$port" ] && { echo "http://$host:$port"; return 0; }
  fi
  socks_en="$(printf '%s\\n' "$out" | awk '$1 == "SOCKSEnable" {print $3; exit}')"
  if [ "$socks_en" = "1" ]; then
    host="$(printf '%s\\n' "$out" | awk '$1 == "SOCKSProxy" {print $3; exit}')"
    port="$(printf '%s\\n' "$out" | awk '$1 == "SOCKSPort" {print $3; exit}')"
    [ -n "$host" ] && [ -n "$port" ] && { echo "socks5://$host:$port"; return 0; }
  fi
}

read_linux_os_proxy() {
  if command -v gsettings >/dev/null 2>&1; then
    local mode host port
    mode="$(gsettings get org.gnome.system.proxy mode 2>/dev/null | tr -d "'\\"" || true)"
    if [ "$mode" = "manual" ]; then
      host="$(gsettings get org.gnome.system.proxy.https host 2>/dev/null | tr -d "'\\"" || true)"
      port="$(gsettings get org.gnome.system.proxy.https port 2>/dev/null | tr -d "'\\"" || true)"
      if [ -n "$host" ] && [ -n "$port" ] && [ "$port" != "0" ]; then echo "http://$host:$port"; return 0; fi
      host="$(gsettings get org.gnome.system.proxy.http host 2>/dev/null | tr -d "'\\"" || true)"
      port="$(gsettings get org.gnome.system.proxy.http port 2>/dev/null | tr -d "'\\"" || true)"
      if [ -n "$host" ] && [ -n "$port" ] && [ "$port" != "0" ]; then echo "http://$host:$port"; return 0; fi
      host="$(gsettings get org.gnome.system.proxy.socks host 2>/dev/null | tr -d "'\\"" || true)"
      port="$(gsettings get org.gnome.system.proxy.socks port 2>/dev/null | tr -d "'\\"" || true)"
      if [ -n "$host" ] && [ -n "$port" ] && [ "$port" != "0" ]; then echo "socks5://$host:$port"; return 0; fi
    fi
  fi
  for kcmd in kreadconfig6 kreadconfig5; do
    if command -v "$kcmd" >/dev/null 2>&1; then
      local pt val
      pt="$("$kcmd" --file kioslaverc --group "Proxy Settings" --key ProxyType 2>/dev/null || true)"
      if [ "$pt" = "1" ]; then
        for kkey in httpsProxy httpProxy socksProxy; do
          val="$("$kcmd" --file kioslaverc --group "Proxy Settings" --key "$kkey" 2>/dev/null | sed 's/^[[:space:]]*//; s/[[:space:]]*$//; s/[[:space:]][[:space:]]*/:/g' || true)"
          if [ -n "$val" ]; then
            case "$val" in
              *://*) echo "$val"; return 0 ;;
              *)
                if [ "$kkey" = "socksProxy" ]; then echo "socks5://$val"; else echo "http://$val"; fi
                return 0
                ;;
            esac
          fi
        done
      fi
      break
    fi
  done
}

ensure_safe_no_proxy() {
  local np="$1"
  [ -n "$np" ] || np="${DEFAULT_NO_PROXY}"
  case ",$np," in
    *",[::1],"*) ;;
    *) np="[::1],$np" ;;
  esac
  case ",$np," in
    *",localhost,"*) ;;
    *) np="localhost,$np" ;;
  esac
  case ",$np," in
    *",127.0.0.1,"*) ;;
    *) np="127.0.0.1,$np" ;;
  esac
  printf '%s\\n' "$np"
}`;
}

export function buildPosixCliProxySh() {
  return toLf(`#!/usr/bin/env bash
# AGY Beautify standalone CLI proxy wrapper (macOS / Linux, zero global env pollution)
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
DIR="$(cd "$(dirname "$0")" && pwd)"
CFG="$DIR/launcher_config.json"

${buildPosixProxyHelpersSnippet()}

CFG_SRC="$(json_str source)"
CFG_URL="$(normalize_proxy_url "$(json_str proxyUrl)")"
CFG_NOPROXY="$(ensure_safe_no_proxy "$(json_str noProxy)")"

SYS_P=""
if [ "$(uname -s)" = "Darwin" ]; then
  SYS_P="$(read_macos_proxy)"
elif [ "$(uname -s)" = "Linux" ]; then
  SYS_P="$(read_linux_os_proxy)"
fi

LIVE_PROXY=""
if [ "$CFG_SRC" = "manual" ] && [ -n "$CFG_URL" ] && url_alive "$CFG_URL"; then
  LIVE_PROXY="$CFG_URL"
fi
if [ -z "$LIVE_PROXY" ] && [ -n "$SYS_P" ] && url_alive "$SYS_P"; then
  LIVE_PROXY="$SYS_P"
fi
if [ -z "$LIVE_PROXY" ] && [ -n "$CFG_URL" ] && url_alive "$CFG_URL"; then
  LIVE_PROXY="$CFG_URL"
fi
if [ -z "$LIVE_PROXY" ]; then
  for p in 7897 7890 6152 10809 7891 20171 1087 10808; do
    if port_alive 127.0.0.1 "$p"; then
      LIVE_PROXY="http://127.0.0.1:$p"
      break
    fi
  done
fi
if [ -z "$LIVE_PROXY" ]; then
  LIVE_PROXY="\${CFG_URL:-\${SYS_P:-http://127.0.0.1:7897}}"
fi

export HTTP_PROXY="$LIVE_PROXY"
export http_proxy="$LIVE_PROXY"
export HTTPS_PROXY="$LIVE_PROXY"
export https_proxy="$LIVE_PROXY"
export NO_PROXY="$CFG_NOPROXY"
export no_proxy="$CFG_NOPROXY"
export NODE_USE_ENV_PROXY="1"

if [ "$#" -eq 0 ]; then
  echo "[AGY Beautify CLI Proxy] Active proxy: $LIVE_PROXY"
  echo "Usage: $0 <command> [args...]   e.g. $0 agy --help"
  exit 0
fi
exec "$@"
`);
}

export function buildPosixLauncherSh() {
  return toLf(`#!/usr/bin/env bash
# AGY Beautify No-TUN Proxy Launcher (macOS / Linux — pure POSIX shell, zero PATH dependency, zero app.asar modification)
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
DIR="$(cd "$(dirname "$0")" && pwd)"
CFG="$DIR/launcher_config.json"

FORCE_NOTUN=0
PASS_ARGS=()
for a in "$@"; do
  if [ "$a" = "--agy-force-notun" ]; then
    FORCE_NOTUN=1
  else
    PASS_ARGS+=("$a")
  fi
done

${buildPosixProxyHelpersSnippet()}

json_enabled() {
  [ -f "$CFG" ] || { echo "1"; return 0; }
  if grep -q '"enabled"[[:space:]]*:[[:space:]]*false' "$CFG" 2>/dev/null; then
    echo "0"
  else
    echo "1"
  fi
}

CFG_EXE="$(json_str antigravityExe)"
if [ -z "$CFG_EXE" ] || [ ! -x "$CFG_EXE" ]; then
  if [ "$(uname -s)" = "Darwin" ]; then
    if [ -x "/Applications/Antigravity.app/Contents/MacOS/Antigravity" ]; then
      CFG_EXE="/Applications/Antigravity.app/Contents/MacOS/Antigravity"
    elif [ -x "$HOME/Applications/Antigravity.app/Contents/MacOS/Antigravity" ]; then
      CFG_EXE="$HOME/Applications/Antigravity.app/Contents/MacOS/Antigravity"
    fi
  else
    for cand in /usr/bin/antigravity /usr/bin/antigravity-bin /usr/share/antigravity/antigravity /opt/google/antigravity/antigravity /opt/Antigravity/antigravity /opt/antigravity/antigravity /usr/lib/antigravity/antigravity /usr/lib64/antigravity/antigravity /snap/bin/antigravity /var/lib/flatpak/exports/bin/com.google.antigravity "$HOME/.local/share/flatpak/exports/bin/com.google.antigravity" /usr/local/bin/antigravity "$HOME/.local/bin/antigravity" "$HOME/.local/share/antigravity/antigravity"; do
      if [ -x "$cand" ]; then CFG_EXE="$cand"; break; fi
    done
    if [ -z "$CFG_EXE" ] && command -v antigravity >/dev/null 2>&1; then
      CFG_EXE="$(command -v antigravity)"
    elif [ -z "$CFG_EXE" ] && command -v antigravity-bin >/dev/null 2>&1; then
      CFG_EXE="$(command -v antigravity-bin)"
    fi
  fi
fi
if [ -z "$CFG_EXE" ] || [ ! -x "$CFG_EXE" ]; then
  exit 2
fi

CFG_ENABLED="$(json_enabled)"
CFG_SRC="$(json_str source)"
CFG_URL="$(normalize_proxy_url "$(json_str proxyUrl)")"
CFG_NOPROXY="$(ensure_safe_no_proxy "$(json_str noProxy)")"

LIVE_PROXY=""
FROM_SYS=0
if [ "$FORCE_NOTUN" = "1" ] || [ "$CFG_ENABLED" = "1" ]; then
  SYS_P=""
  if [ "$(uname -s)" = "Darwin" ]; then
    SYS_P="$(read_macos_proxy)"
  elif [ "$(uname -s)" = "Linux" ]; then
    SYS_P="$(read_linux_os_proxy)"
  fi
  if [ "$CFG_SRC" = "manual" ] && [ -n "$CFG_URL" ] && url_alive "$CFG_URL"; then
    LIVE_PROXY="$CFG_URL"
    if [ -n "$SYS_P" ] && [ "$CFG_URL" = "$SYS_P" ]; then
      FROM_SYS=1
    fi
  fi
  if [ -z "$LIVE_PROXY" ] && [ -n "$SYS_P" ] && url_alive "$SYS_P"; then
    LIVE_PROXY="$SYS_P"
    FROM_SYS=1
  fi
  if [ -z "$LIVE_PROXY" ] && [ -n "$CFG_URL" ] && url_alive "$CFG_URL"; then
    LIVE_PROXY="$CFG_URL"
  fi
  if [ -z "$LIVE_PROXY" ]; then
    ENV_P="$(normalize_proxy_url "\${HTTPS_PROXY:-\${https_proxy:-\${HTTP_PROXY:-\${http_proxy:-}}}}")"
    if [ -n "$ENV_P" ] && url_alive "$ENV_P"; then
      LIVE_PROXY="$ENV_P"
    fi
  fi
  if [ -z "$LIVE_PROXY" ]; then
    for p in 7897 7890 6152 10809 7891 20171 1087 10808; do
      if port_alive 127.0.0.1 "$p"; then
        LIVE_PROXY="http://127.0.0.1:$p"
        break
      fi
    done
  fi
fi

LAUNCH_ARGS=()
if [ -f "$CFG" ]; then
  while IFS= read -r ea; do
    [ -n "$ea" ] && LAUNCH_ARGS+=("$ea")
  done < <(awk '
    /"extraArgs"[[:space:]]*:[[:space:]]*\\[/ { in_arr=1; next }
    in_arr && /\\]/ { in_arr=0; exit }
    in_arr {
      if (match($0, /"[^"]*"/)) {
        s = substr($0, RSTART + 1, RLENGTH - 2)
        if (length(s) > 0) print s
      }
    }
  ' "$CFG" 2>/dev/null || true)
fi

if [ "\${#PASS_ARGS[@]}" -gt 0 ]; then
  LAUNCH_ARGS+=("\${PASS_ARGS[@]}")
fi

HAS_CDP_PORT=0
HAS_CDP_ADDR=0
HAS_PROXY_FLAG=0
for x in "\${LAUNCH_ARGS[@]}"; do
  case "$x" in
    --remote-debugging-port*) HAS_CDP_PORT=1 ;;
    --remote-debugging-address*) HAS_CDP_ADDR=1 ;;
    --proxy-server=*) HAS_PROXY_FLAG=1 ;;
  esac
done
if [ "$HAS_CDP_PORT" = "0" ]; then
  LAUNCH_ARGS=("--remote-debugging-port=0" "\${LAUNCH_ARGS[@]}")
fi
if [ "$HAS_CDP_ADDR" = "0" ]; then
  LAUNCH_ARGS+=("--remote-debugging-address=127.0.0.1")
fi

if [ -n "$LIVE_PROXY" ]; then
  export HTTP_PROXY="$LIVE_PROXY"
  export http_proxy="$LIVE_PROXY"
  export HTTPS_PROXY="$LIVE_PROXY"
  export https_proxy="$LIVE_PROXY"
  export NO_PROXY="$CFG_NOPROXY"
  export no_proxy="$CFG_NOPROXY"
  export NODE_USE_ENV_PROXY="1"
  # Only pass Chromium --proxy-server when OS System Proxy is OFF;
  # when OS System Proxy is ON, let Electron use native CFNetwork/GNOME/KDE proxy so Cloud Conversations stay 100% compatible!
  if [ "$FROM_SYS" != "1" ] && [ "$HAS_PROXY_FLAG" = "0" ]; then
    LAUNCH_ARGS+=("--proxy-server=$LIVE_PROXY" "--proxy-bypass-list=localhost;127.0.0.1;[::1];<local>")
  fi
fi

nohup "$CFG_EXE" "\${LAUNCH_ARGS[@]}" </dev/null >/dev/null 2>&1 &
`);
}

export function writeLauncherFiles({ configDir, settings, antigravityExe, extraArgs = [], resolveExeImpl = resolveAntigravityExecutable, existsImpl = existsSync }) {
  const launcherDir = getProxyLauncherDir(configDir);
  mkdirSync(launcherDir, { recursive: true });
  const cfgPath = join(launcherDir, 'launcher_config.json');
  const prevCfg = (() => {
    try { return JSON.parse(readFileSync(cfgPath, 'utf8')); } catch { return {}; }
  })();
  const resolvedExe = antigravityExe || resolveExeImpl() || (prevCfg.antigravityExe && existsImpl(prevCfg.antigravityExe) ? prevCfg.antigravityExe : '');
  const baseArgs = extraArgs.length
    ? extraArgs
    : (Array.isArray(prevCfg.extraArgs) && prevCfg.extraArgs.length ? prevCfg.extraArgs : []);
  const mergedArgs = ensureCdpArgs(baseArgs);

  const configObj = {
    enabled: Boolean(settings?.noTunEnabled),
    source: settings?.noTunSource === 'manual' ? 'manual' : 'auto',
    proxyUrl: normalizeProxyUrl(settings?.noTunProxyUrl || ''),
    noProxy: String(settings?.noTunNoProxy || DEFAULT_NO_PROXY).trim() || DEFAULT_NO_PROXY,
    antigravityExe: resolvedExe,
    extraArgs: mergedArgs,
    updatedAt: new Date().toISOString(),
  };
  writeFileSync(cfgPath, JSON.stringify(configObj, null, 2) + '\n', 'utf8');

  if (process.platform === 'win32') {
    const ps1Path = join(launcherDir, 'launch_antigravity_notun.ps1');
    const cliWrapperPath = join(launcherDir, 'agy-proxy.cmd');
    const legacyVbs = join(launcherDir, 'launch_antigravity_notun.vbs');
    writeFileSync(ps1Path, buildWindowsLauncherPs1(), 'utf8');
    writeFileSync(cliWrapperPath, buildWindowsCliProxyCmd(), 'utf8');
    // Remove legacy .vbs wrapper so Windows 11 24H2+ (no VBScript) never hits a missing script engine error
    if (existsSync(legacyVbs)) {
      try { unlinkSync(legacyVbs); } catch {}
    }
    return { launcherDir, cfgPath, entryPath: ps1Path, ps1Path, cliWrapperPath, config: configObj };
  }
  const shPath = join(launcherDir, 'launch_antigravity_notun.sh');
  const cliWrapperPath = join(launcherDir, 'agy-proxy.sh');
  writeFileSync(shPath, buildPosixLauncherSh(), { encoding: 'utf8', mode: 0o755 });
  writeFileSync(cliWrapperPath, buildPosixCliProxySh(), { encoding: 'utf8', mode: 0o755 });
  safeChmodExec(shPath);
  safeChmodExec(cliWrapperPath);
  return { launcherDir, cfgPath, entryPath: shPath, cliWrapperPath, config: configObj };
}

async function runPowerShellJson(script, envVars = {}) {
  const fullScript = '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n' + script;
  const encoded = Buffer.from(fullScript, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    {
      env: { ...process.env, ...envVars },
      timeout: 12_000,
      windowsHide: true,
    },
  );
  const text = String(stdout || '').trim();
  if (!text) return {};
  return JSON.parse(text);
}

export async function syncWindowsShortcuts({
  enable,
  configDir,
  antigravityExe,
  ps1Path = '',
  vbsPath = '', // legacy alias accepted gracefully
  shortcutTargets = null,
  desktopDir = '',
  includeStartMenu = false,
  startMenuDir = '',
  keepDebugPort = true,
}) {
  if (process.platform !== 'win32') {
    return { ok: true, managed: [], desktopShortcut: '', startMenuShortcut: '' };
  }
  const launcherDir = getProxyLauncherDir(configDir);
  mkdirSync(launcherDir, { recursive: true });
  const backupPath = join(launcherDir, 'shortcut_backup.json');
  const desktopShortcut = desktopDir ? join(desktopDir, 'Antigravity (免 TUN).lnk') : '';
  const startMenuShortcut = startMenuDir ? join(startMenuDir, 'Antigravity (免 TUN).lnk') : '';
  const resolvedPs1 = ps1Path || (vbsPath && vbsPath.endsWith('.ps1') ? vbsPath : join(launcherDir, 'launch_antigravity_notun.ps1'));

  if (!enable) {
    // Restore backed-up official shortcuts & remove dedicated desktop + Start Menu shortcuts.
    // When keepDebugPort is true, keep --remote-debugging-port=0 on official shortcuts so AGY Beautify i18n/dashboard keep working!
    const script = `
$ErrorActionPreference = "Stop"
$ws = New-Object -ComObject WScript.Shell
$backupPath = $env:AGY_BACKUP
$keepCdp = ($env:AGY_KEEP_CDP -eq '1')
$desk = if ($env:AGY_DESK_LNK) { $env:AGY_DESK_LNK } else { Join-Path ([Environment]::GetFolderPath('Desktop')) 'Antigravity (免 TUN).lnk' }
$sm = if ($env:AGY_SM_LNK) { $env:AGY_SM_LNK } else { Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\Antigravity (免 TUN).lnk' }
$restored = @()
if (Test-Path $backupPath) {
  $items = Get-Content -Raw -Encoding UTF8 $backupPath | ConvertFrom-Json
  if ($items -and -not ($items -is [System.Array])) { $items = @($items) }
  foreach ($it in $items) {
    if ($it.path -and (Test-Path $it.path)) {
      $sc = $ws.CreateShortcut($it.path)
      $sc.TargetPath = [string]$it.targetPath
      $origArgs = [string]$it.arguments
      if ($keepCdp) {
        if ($origArgs -notmatch '--remote-debugging-port') {
          $origArgs = ('--remote-debugging-port=0 --remote-debugging-address=127.0.0.1 ' + $origArgs).Trim()
        }
      }
      $sc.Arguments = $origArgs
      $sc.WorkingDirectory = [string]$it.workingDirectory
      $sc.WindowStyle = 1
      if ($it.iconLocation) { $sc.IconLocation = [string]$it.iconLocation }
      if ($it.description) { $sc.Description = [string]$it.description }
      $sc.Save()
      $restored += $it.path
    }
  }
  if (-not $keepCdp) {
    Remove-Item -Force -ErrorAction SilentlyContinue $backupPath
  }
}
if ($desk -and (Test-Path $desk)) {
  Remove-Item -Force -ErrorAction SilentlyContinue $desk
}
if ($sm -and (Test-Path $sm)) {
  Remove-Item -Force -ErrorAction SilentlyContinue $sm
}
@{ ok = $true; restored = $restored; keepDebugPort = $keepCdp } | ConvertTo-Json -Compress
`;
    return await runPowerShellJson(script, {
      AGY_BACKUP: backupPath,
      AGY_DESK_LNK: desktopShortcut,
      AGY_SM_LNK: startMenuShortcut,
      AGY_KEEP_CDP: keepDebugPort ? '1' : '0',
    });
  }

  const exe = antigravityExe || resolveAntigravityExecutable();
  if (!exe) {
    return { ok: false, error: '未找到 Antigravity.exe 安装路径' };
  }

  const targetsJson = Array.isArray(shortcutTargets) ? JSON.stringify(shortcutTargets) : '';
  const script = `
$ErrorActionPreference = "Stop"
$ws = New-Object -ComObject WScript.Shell
$backupPath = $env:AGY_BACKUP
$exe = $env:AGY_EXE
$ps1 = $env:AGY_PS1
$deskDir = if ($env:AGY_DESK_DIR) { $env:AGY_DESK_DIR } else { [Environment]::GetFolderPath('Desktop') }
$desk = Join-Path $deskDir 'Antigravity (免 TUN).lnk'
$smDir = if ($env:AGY_SM_DIR) { $env:AGY_SM_DIR } else { Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs' }
$sm = Join-Path $smDir 'Antigravity (免 TUN).lnk'
$wantSm = ($env:AGY_INCLUDE_SM -eq '1')
$psExe = Join-Path $env:SystemRoot "System32\\WindowsPowerShell\\v1.0\\powershell.exe"
$psArg = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ps1 + '"'

$existingBackups = @{}
if (Test-Path $backupPath) {
  try {
    $prev = Get-Content -Raw -Encoding UTF8 $backupPath | ConvertFrom-Json
    if ($prev -and -not ($prev -is [System.Array])) { $prev = @($prev) }
    foreach ($b in $prev) { if ($b.path) { $existingBackups[$b.path] = $b } }
  } catch {}
}

if ($env:AGY_TARGETS_JSON) {
  $parsedTargets = ConvertFrom-Json $env:AGY_TARGETS_JSON
  $targets = if ($parsedTargets -is [System.Array]) { $parsedTargets } else { @($parsedTargets) }
} else {
  $targets = @(
    (Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\Antigravity.lnk"),
    (Join-Path $deskDir "Antigravity.lnk")
  )
}
$managed = @()
$preservedArgs = ""

foreach ($rawP in $targets) {
  $p = [string]$rawP
  if (-not $p -or -not (Test-Path $p)) { continue }
  $sc = $ws.CreateShortcut($p)
  $tPath = [string]$sc.TargetPath
  $tArgs = [string]$sc.Arguments
  $isOfficial = ($tPath -and ($tPath -ieq $exe -or $tPath -match "Antigravity\\.exe$"))
  $isAlreadyOurs = ($tArgs -and ($tArgs -like "*launch_antigravity_notun.ps1*" -or $tArgs -like "*launch_antigravity_notun.vbs*"))
  if (-not $isOfficial -and -not $isAlreadyOurs) { continue }

  if ($isOfficial -and -not $existingBackups.ContainsKey($p)) {
    $existingBackups[$p] = @{
      path = $p
      targetPath = $tPath
      arguments = $tArgs
      workingDirectory = [string]$sc.WorkingDirectory
      iconLocation = [string]$sc.IconLocation
      description = [string]$sc.Description
    }
  }
  $bkEntry = $existingBackups[$p]
  $bkArgs = if ($bkEntry -is [hashtable]) { [string]$bkEntry["arguments"] } elseif ($bkEntry) { [string]$bkEntry.arguments } else { "" }
  if (-not $preservedArgs -and $bkArgs) {
    $preservedArgs = $bkArgs
  }

  $sc.TargetPath = $psExe
  $sc.Arguments = $psArg
  $sc.WorkingDirectory = Split-Path -Parent $exe
  $sc.WindowStyle = 7
  $sc.IconLocation = "$exe,0"
  $sc.Description = "Antigravity (AGY Beautify 免 TUN 代理启动)"
  $sc.Save()
  $managed += $p
}

if ($existingBackups.Count -gt 0) {
  $arr = @($existingBackups.Values)
  $json = ConvertTo-Json -InputObject $arr -Depth 4
  [System.IO.File]::WriteAllText($backupPath, $json, [System.Text.UTF8Encoding]::new($false))
}

# Create dedicated Desktop shortcut "Antigravity (免 TUN).lnk" (pure PowerShell WindowStyle=7, zero VBS!)
if ($deskDir -and (Test-Path $deskDir)) {
  $dsc = $ws.CreateShortcut($desk)
  $dsc.TargetPath = $psExe
  $dsc.Arguments = $psArg + " --agy-force-notun"
  $dsc.WorkingDirectory = Split-Path -Parent $exe
  $dsc.WindowStyle = 7
  $dsc.IconLocation = "$exe,0"
  $dsc.Description = "Antigravity 免 TUN 代理启动 (AGY Beautify)"
  $dsc.Save()
}

$smOut = ""
if ($wantSm) {
  if ($smDir -and -not (Test-Path $smDir)) { New-Item -ItemType Directory -Path $smDir -Force | Out-Null }
  if ($smDir -and (Test-Path $smDir)) {
    $ssc = $ws.CreateShortcut($sm)
    $ssc.TargetPath = $psExe
    $ssc.Arguments = $psArg + " --agy-force-notun"
    $ssc.WorkingDirectory = Split-Path -Parent $exe
    $ssc.WindowStyle = 7
    $ssc.IconLocation = "$exe,0"
    $ssc.Description = "Antigravity 免 TUN 代理启动 (AGY Beautify)"
    $ssc.Save()
    $smOut = $sm
  }
} else {
  if ($sm -and (Test-Path $sm)) {
    Remove-Item -Force -ErrorAction SilentlyContinue $sm
  }
}

@{ ok = $true; managed = $managed; desktopShortcut = $desk; startMenuShortcut = $smOut; preservedArgs = $preservedArgs } | ConvertTo-Json -Compress
`;
  return await runPowerShellJson(script, {
    AGY_BACKUP: backupPath,
    AGY_EXE: exe,
    AGY_PS1: resolvedPs1,
    AGY_DESK_DIR: desktopDir || '',
    AGY_SM_DIR: startMenuDir || '',
    AGY_INCLUDE_SM: includeStartMenu ? '1' : '0',
    AGY_TARGETS_JSON: targetsJson,
  });
}

/**
 * Ensures official Windows shortcuts carry --remote-debugging-port=0 --remote-debugging-address=127.0.0.1
 * (without enabling No-TUN proxy!), backing up original shortcuts so restore/uninstall stays 100% clean.
 */
export async function repairWindowsCdpShortcuts({
  configDir,
  antigravityExe,
  shortcutTargets = null,
  desktopDir = '',
}) {
  if (process.platform !== 'win32') {
    return { ok: true, patched: [] };
  }
  const exe = antigravityExe || resolveAntigravityExecutable();
  if (!exe) return { ok: false, error: '未找到 Antigravity.exe 安装路径' };
  const launcherDir = getProxyLauncherDir(configDir);
  mkdirSync(launcherDir, { recursive: true });
  const backupPath = join(launcherDir, 'shortcut_backup.json');
  const targetsJson = Array.isArray(shortcutTargets) ? JSON.stringify(shortcutTargets) : '';
  const script = `
$ErrorActionPreference = "Stop"
$ws = New-Object -ComObject WScript.Shell
$backupPath = $env:AGY_BACKUP
$exe = $env:AGY_EXE
$deskDir = if ($env:AGY_DESK_DIR) { $env:AGY_DESK_DIR } else { [Environment]::GetFolderPath('Desktop') }
$existingBackups = @{}
if (Test-Path $backupPath) {
  try {
    $prev = Get-Content -Raw -Encoding UTF8 $backupPath | ConvertFrom-Json
    if ($prev -and -not ($prev -is [System.Array])) { $prev = @($prev) }
    foreach ($b in $prev) { if ($b.path) { $existingBackups[$b.path] = $b } }
  } catch {}
}
if ($env:AGY_TARGETS_JSON) {
  $parsedTargets = ConvertFrom-Json $env:AGY_TARGETS_JSON
  $targets = if ($parsedTargets -is [System.Array]) { $parsedTargets } else { @($parsedTargets) }
} else {
  $targets = @(
    (Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\Antigravity.lnk"),
    (Join-Path $deskDir "Antigravity.lnk")
  )
}
$patched = @()
foreach ($rawP in $targets) {
  $p = [string]$rawP
  if (-not $p -or -not (Test-Path $p)) { continue }
  $sc = $ws.CreateShortcut($p)
  $tPath = [string]$sc.TargetPath
  $tArgs = [string]$sc.Arguments
  $isOfficial = ($tPath -and ($tPath -ieq $exe -or $tPath -match "Antigravity\\.exe$"))
  if (-not $isOfficial) { continue }
  if (-not $existingBackups.ContainsKey($p)) {
    $existingBackups[$p] = @{
      path = $p
      targetPath = $tPath
      arguments = $tArgs
      workingDirectory = [string]$sc.WorkingDirectory
      iconLocation = [string]$sc.IconLocation
      description = [string]$sc.Description
    }
  }
  $nextArgs = $tArgs
  if ($nextArgs -notmatch '--remote-debugging-port') {
    $nextArgs = ('--remote-debugging-port=0 --remote-debugging-address=127.0.0.1 ' + $nextArgs).Trim()
  }
  $sc.Arguments = $nextArgs
  $sc.Save()
  $patched += $p
}
if ($existingBackups.Count -gt 0) {
  $arr = @($existingBackups.Values)
  $json = ConvertTo-Json -InputObject $arr -Depth 4
  [System.IO.File]::WriteAllText($backupPath, $json, [System.Text.UTF8Encoding]::new($false))
}
@{ ok = $true; patched = $patched } | ConvertTo-Json -Compress
`;
  return await runPowerShellJson(script, {
    AGY_BACKUP: backupPath,
    AGY_EXE: exe,
    AGY_DESK_DIR: desktopDir || '',
    AGY_TARGETS_JSON: targetsJson,
  });
}

/**
 * Creates ONLY the dedicated Desktop shortcut "Antigravity (免 TUN).lnk" (and optionally
 * a matching Start Menu copy when includeStartMenu is true) without modifying any existing
 * official Antigravity shortcuts. Pure PowerShell (WindowStyle=7, ZERO VBScript).
 */
export async function ensureDesktopShortcutOnly({
  configDir,
  antigravityExe,
  ps1Path = '',
  vbsPath = '', // legacy alias accepted gracefully
  shortcutTargets = null,
  desktopDir = '',
  includeStartMenu = false,
  startMenuDir = '',
}) {
  if (process.platform !== 'win32') {
    return { ok: true, created: false, existed: false, desktopShortcut: '', startMenuShortcut: '', preservedArgs: '' };
  }
  const exe = antigravityExe || resolveAntigravityExecutable();
  if (!exe) {
    return { ok: false, error: '未找到 Antigravity.exe 安装路径' };
  }
  const launcherDir = getProxyLauncherDir(configDir);
  const resolvedPs1 = ps1Path || (vbsPath && vbsPath.endsWith('.ps1') ? vbsPath : join(launcherDir, 'launch_antigravity_notun.ps1'));
  const targetsJson = Array.isArray(shortcutTargets) ? JSON.stringify(shortcutTargets) : '';
  const script = `
$ErrorActionPreference = "Stop"
$ws = New-Object -ComObject WScript.Shell
$exe = $env:AGY_EXE
$ps1 = $env:AGY_PS1
$deskDir = if ($env:AGY_DESK_DIR) { $env:AGY_DESK_DIR } else { [Environment]::GetFolderPath('Desktop') }
$desk = Join-Path $deskDir 'Antigravity (免 TUN).lnk'
$smDir = if ($env:AGY_SM_DIR) { $env:AGY_SM_DIR } else { Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs' }
$sm = Join-Path $smDir 'Antigravity (免 TUN).lnk'
$wantSm = ($env:AGY_INCLUDE_SM -eq '1')
$psExe = Join-Path $env:SystemRoot "System32\\WindowsPowerShell\\v1.0\\powershell.exe"
$psArg = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ps1 + '" --agy-force-notun'

if ($env:AGY_TARGETS_JSON) {
  $parsedTargets = ConvertFrom-Json $env:AGY_TARGETS_JSON
  $targets = if ($parsedTargets -is [System.Array]) { $parsedTargets } else { @($parsedTargets) }
} else {
  $targets = @(
    (Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\Antigravity.lnk"),
    (Join-Path $deskDir "Antigravity.lnk")
  )
}
$preservedArgs = ""
foreach ($rawP in $targets) {
  $p = [string]$rawP
  if (-not $p -or -not (Test-Path $p)) { continue }
  $sc = $ws.CreateShortcut($p)
  $tPath = [string]$sc.TargetPath
  $tArgs = [string]$sc.Arguments
  if ($tPath -and ($tPath -ieq $exe -or $tPath -match "Antigravity\\.exe$") -and $tArgs) {
    $preservedArgs = $tArgs
    break
  }
}

$existed = Test-Path $desk
$created = $false
if ($deskDir -and (Test-Path $deskDir)) {
  $dsc = $ws.CreateShortcut($desk)
  $dsc.TargetPath = $psExe
  $dsc.Arguments = $psArg
  $dsc.WorkingDirectory = Split-Path -Parent $exe
  $dsc.WindowStyle = 7
  $dsc.IconLocation = "$exe,0"
  $dsc.Description = "Antigravity 免 TUN 代理启动 (AGY Beautify)"
  $dsc.Save()
  $created = -not $existed
}

$smOut = ""
if ($wantSm) {
  if ($smDir -and -not (Test-Path $smDir)) { New-Item -ItemType Directory -Path $smDir -Force | Out-Null }
  if ($smDir -and (Test-Path $smDir)) {
    $ssc = $ws.CreateShortcut($sm)
    $ssc.TargetPath = $psExe
    $ssc.Arguments = $psArg
    $ssc.WorkingDirectory = Split-Path -Parent $exe
    $ssc.WindowStyle = 7
    $ssc.IconLocation = "$exe,0"
    $ssc.Description = "Antigravity 免 TUN 代理启动 (AGY Beautify)"
    $ssc.Save()
    $smOut = $sm
  }
} else {
  if ($sm -and (Test-Path $sm)) {
    Remove-Item -Force -ErrorAction SilentlyContinue $sm
  }
}

@{ ok = $true; created = $created; existed = $existed; desktopShortcut = $desk; startMenuShortcut = $smOut; preservedArgs = $preservedArgs } | ConvertTo-Json -Compress
`;
  return await runPowerShellJson(script, {
    AGY_EXE: exe,
    AGY_PS1: resolvedPs1,
    AGY_DESK_DIR: desktopDir || '',
    AGY_SM_DIR: startMenuDir || '',
    AGY_INCLUDE_SM: includeStartMenu ? '1' : '0',
    AGY_TARGETS_JSON: targetsJson,
  });
}

function writeMacAppBundle({ appPath, antigravityExe = '', shPath = '' }) {
  const existed = existsSync(appPath);
  const contentsDir = join(appPath, 'Contents');
  const macOsDir = join(contentsDir, 'MacOS');
  const resDir = join(contentsDir, 'Resources');
  mkdirSync(macOsDir, { recursive: true });
  mkdirSync(resDir, { recursive: true });

  let iconCopied = false;
  const appBundleRoot = antigravityExe ? dirname(dirname(dirname(antigravityExe))) : '/Applications/Antigravity.app';
  const srcResDir = join(appBundleRoot, 'Contents', 'Resources');
  try {
    if (existsSync(srcResDir)) {
      const icns = readdirSync(srcResDir).find(n => /\.icns$/i.test(n));
      if (icns) {
        copyFileSync(join(srcResDir, icns), join(resDir, 'AppIcon.icns'));
        iconCopied = true;
      }
    }
  } catch {}

  const ver = readSelfPluginVersion();
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>Antigravity (免 TUN)</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIdentifier</key>
  <string>io.agy-beautify.antigravity-notun</string>
  <key>CFBundleName</key>
  <string>Antigravity (免 TUN)</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${ver}</string>
  <key>CFBundleVersion</key>
  <string>${ver}</string>
  ${iconCopied ? '<key>CFBundleIconFile</key>\n  <string>AppIcon</string>' : ''}
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
`;
  const escapedSh = String(shPath).replace(/'/g, "'\\''");
  const launcherSh = toLf(`#!/usr/bin/env bash
exec /bin/bash '${escapedSh}' --agy-force-notun "$@"
`);
  writeFileSync(join(contentsDir, 'Info.plist'), toLf(plist), 'utf8');
  const launcherPath = join(macOsDir, 'launcher');
  writeFileSync(launcherPath, launcherSh, { encoding: 'utf8', mode: 0o755 });
  safeChmodExec(launcherPath);
  return { created: !existed, existed, iconCopied, appPath };
}

/**
 * Creates or removes the native macOS Desktop launcher bundle "Antigravity (免 TUN).app"
 * (and optionally a matching copy in ~/Applications when includeStartMenu is true).
 * Locally created .app bundles have no quarantine attribute, run with zero Terminal window
 * flash (LSUIElement=true), inherit Antigravity's native .icns icon, and pass --agy-force-notun.
 */
export function syncMacDesktopApp({
  enable,
  antigravityExe = '',
  shPath = '',
  desktopDir = '',
  includeStartMenu = false,
  appsDir = '',
}) {
  const deskDir = desktopDir || join(homedir(), 'Desktop');
  const appPath = join(deskDir, 'Antigravity (免 TUN).app');
  const userAppsDir = appsDir || join(homedir(), 'Applications');
  const userAppPath = join(userAppsDir, 'Antigravity (免 TUN).app');

  if (!enable) {
    let removed = false;
    if (existsSync(appPath)) {
      rmSync(appPath, { recursive: true, force: true });
      removed = true;
    }
    if (existsSync(userAppPath)) {
      rmSync(userAppPath, { recursive: true, force: true });
      removed = true;
    }
    return { ok: true, removed, desktopShortcut: '', startMenuShortcut: '' };
  }

  if (!shPath) {
    return { ok: false, error: '未生成 macOS 免 TUN 启动脚本' };
  }
  const deskRes = writeMacAppBundle({ appPath, antigravityExe, shPath });
  let startMenuShortcut = '';
  if (includeStartMenu) {
    mkdirSync(userAppsDir, { recursive: true });
    writeMacAppBundle({ appPath: userAppPath, antigravityExe, shPath });
    startMenuShortcut = userAppPath;
  } else if (existsSync(userAppPath)) {
    rmSync(userAppPath, { recursive: true, force: true });
  }
  return {
    ok: true,
    created: deskRes.created,
    existed: deskRes.existed,
    iconCopied: deskRes.iconCopied,
    desktopShortcut: appPath,
    startMenuShortcut,
  };
}

export async function syncMacUserEnv({ enable, configDir, proxyUrl, noProxy = DEFAULT_NO_PROXY }) {
  if (process.platform !== 'darwin') {
    return { ok: false, supported: false, error: '当前系统不支持 launchctl 环境变量同步' };
  }
  const launcherDir = getProxyLauncherDir(configDir);
  mkdirSync(launcherDir, { recursive: true });
  const backupPath = join(launcherDir, 'env_backup_mac.json');
  const keys = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'NODE_USE_ENV_PROXY'];

  if (!enable) {
    let restored = false;
    try {
      if (existsSync(backupPath)) {
        const bk = JSON.parse(readFileSync(backupPath, 'utf8'));
        for (const k of keys) {
          if (bk[k]) await execFileAsync('launchctl', ['setenv', k, String(bk[k])], { timeout: 3000 });
          else await execFileAsync('launchctl', ['unsetenv', k], { timeout: 3000 }).catch(() => {});
        }
        try { unlinkSync(backupPath); } catch {}
        restored = true;
      } else {
        for (const k of keys) {
          await execFileAsync('launchctl', ['unsetenv', k], { timeout: 3000 }).catch(() => {});
        }
      }
      return { ok: true, restored };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  const norm = normalizeProxyUrl(proxyUrl);
  if (!norm) {
    return { ok: false, error: '未检测到可用代理地址，请先打开代理软件系统代理或手动填写代理地址' };
  }
  try {
    if (!existsSync(backupPath)) {
      const bk = {};
      for (const k of keys) {
        try {
          const { stdout } = await execFileAsync('launchctl', ['getenv', k], { timeout: 3000 });
          bk[k] = stdout.trim() || null;
        } catch {
          bk[k] = null;
        }
      }
      writeFileSync(backupPath, JSON.stringify(bk, null, 2) + '\n', 'utf8');
    }
    const cleanNoProxy = String(noProxy || DEFAULT_NO_PROXY).trim() || DEFAULT_NO_PROXY;
    await execFileAsync('launchctl', ['setenv', 'HTTP_PROXY', norm], { timeout: 3000 });
    await execFileAsync('launchctl', ['setenv', 'http_proxy', norm], { timeout: 3000 });
    await execFileAsync('launchctl', ['setenv', 'HTTPS_PROXY', norm], { timeout: 3000 });
    await execFileAsync('launchctl', ['setenv', 'https_proxy', norm], { timeout: 3000 });
    await execFileAsync('launchctl', ['setenv', 'NO_PROXY', cleanNoProxy], { timeout: 3000 });
    await execFileAsync('launchctl', ['setenv', 'no_proxy', cleanNoProxy], { timeout: 3000 });
    await execFileAsync('launchctl', ['setenv', 'NODE_USE_ENV_PROXY', '1'], { timeout: 3000 });
    return { ok: true, proxyUrl: norm };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function readMacUserEnvState() {
  if (process.platform !== 'darwin') return { synced: false, httpsProxy: '' };
  try {
    const getOne = async k => {
      try {
        const { stdout } = await execFileAsync('launchctl', ['getenv', k], { timeout: 2500 });
        return stdout.trim();
      } catch {
        return '';
      }
    };
    const [httpsRaw, httpRaw, noProxy] = await Promise.all([getOne('HTTPS_PROXY'), getOne('HTTP_PROXY'), getOne('NO_PROXY')]);
    const httpsProxy = normalizeProxyUrl(httpsRaw || httpRaw || '');
    return { synced: Boolean(httpsProxy), httpsProxy, noProxy };
  } catch {
    return { synced: false, httpsProxy: '' };
  }
}

export function resolveLinuxDesktopDir(home = homedir()) {
  try {
    const cfg = join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'user-dirs.dirs');
    if (existsSync(cfg)) {
      const txt = readFileSync(cfg, 'utf8');
      const m = /^XDG_DESKTOP_DIR\s*=\s*"?([^"\r\n]+)"?/m.exec(txt);
      if (m && m[1]) {
        const resolved = m[1].replace(/^\$HOME\b/, home).replace(/^~/, home);
        if (resolved) return resolved;
      }
    }
  } catch {}
  return join(home, 'Desktop');
}

function findLinuxAntigravityIcon(antigravityExe = '') {
  const cands = [
    antigravityExe ? join(dirname(antigravityExe), 'resources', 'app', 'resources', 'linux', 'code.png') : '',
    antigravityExe ? join(dirname(antigravityExe), 'resources', 'app', 'resources', 'linux', 'antigravity.png') : '',
    '/usr/share/pixmaps/antigravity.png',
    '/usr/share/icons/hicolor/128x128/apps/antigravity.png',
    '/usr/share/icons/hicolor/256x256/apps/antigravity.png',
    '/usr/share/icons/hicolor/512x512/apps/antigravity.png',
    '/usr/share/icons/hicolor/scalable/apps/antigravity.svg',
    '/usr/share/antigravity/resources/app/resources/linux/code.png',
    '/opt/google/antigravity/resources/app/resources/linux/code.png',
    '/opt/Antigravity/resources/app/resources/linux/code.png',
  ].filter(Boolean);
  for (const c of cands) {
    if (existsSync(c)) return c;
  }
  return 'antigravity';
}

function escapeDesktopExecArg(arg) {
  return String(arg)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`')
    .replace(/%/g, '%%');
}

function buildLinuxDesktopFile({ shPath, antigravityExe = '' }) {
  const icon = findLinuxAntigravityIcon(antigravityExe);
  const safeSh = escapeDesktopExecArg(shPath);
  return toLf(`[Desktop Entry]
Type=Application
Name=Antigravity (免 TUN)
GenericName=AI Code Editor
Comment=Launch Antigravity via AGY Beautify No-TUN Proxy Bridge
Exec=/usr/bin/env bash "${safeSh}" --agy-force-notun %U
Icon=${icon}
Terminal=false
Categories=Development;IDE;
StartupNotify=true
StartupWMClass=antigravity
`);
}

function trustLinuxDesktopFile(filePath) {
  if (process.platform !== 'linux' || !filePath) return;
  try {
    spawnSync('gio', ['set', filePath, 'metadata::trusted', 'true'], { stdio: 'ignore', timeout: 1500 });
  } catch {}
}

function refreshLinuxDesktopDatabase(appsDir) {
  if (process.platform !== 'linux' || !appsDir) return;
  try {
    spawnSync('update-desktop-database', [appsDir], { stdio: 'ignore', timeout: 2000 });
  } catch {}
}

/**
 * Injects --remote-debugging-port=0 --remote-debugging-address=127.0.0.1 into a Freedesktop
 * .desktop file's Exec= lines while preserving trailing %U/%F field codes.
 */
export function patchDesktopExecWithCdp(desktopContent) {
  return String(desktopContent || '').replace(/^Exec=(.+)$/gm, (line, cmd) => {
    if (/--remote-debugging-port(?:=|\s|$)/i.test(cmd)) return line;
    const cdpFlags = '--remote-debugging-port=0 --remote-debugging-address=127.0.0.1';
    const fieldMatch = /(\s+%[a-zA-Z])\s*$/.exec(cmd);
    if (fieldMatch) {
      const idx = fieldMatch.index;
      return `Exec=${cmd.slice(0, idx).trimEnd()} ${cdpFlags}${cmd.slice(idx)}`;
    }
    return `Exec=${cmd.trimEnd()} ${cdpFlags}`;
  });
}

/**
 * Creates or updates a user-level Freedesktop override (~/.local/share/applications/antigravity.desktop)
 * carrying --remote-debugging-port=0 --remote-debugging-address=127.0.0.1 (without root and without No-TUN),
 * backing up original state for 100% clean restore/uninstall.
 */
export function extractDesktopExecBinary(desktopContent) {
  for (const line of String(desktopContent || '').split(/\r?\n/)) {
    const m = /^\s*Exec=(.+)$/.exec(line);
    if (!m) continue;
    const raw = m[1].trim();
    if (!raw) continue;
    const quote = raw[0];
    if (quote === '"' || quote === "'") {
      const end = raw.indexOf(quote, 1);
      return end > 1 ? raw.slice(1, end) : raw.slice(1);
    }
    return raw.split(/\s+/)[0] || '';
  }
  return '';
}

export function repairLinuxCdpDesktopEntry({
  configDir,
  antigravityExe = '',
  appsDir = '',
  sysAppsDirs = null,
  existsImpl = existsSync,
  realpathImpl = realpathSync,
}) {
  const launcherDir = getProxyLauncherDir(configDir);
  mkdirSync(launcherDir, { recursive: true });
  const backupPath = join(launcherDir, 'linux_desktop_backup.json');
  const userAppsDir = appsDir || join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'applications');
  const desktopNames = ['antigravity.desktop', 'Antigravity.desktop', 'google-antigravity.desktop', 'com.google.antigravity.desktop'];
  const systemDirs = Array.isArray(sysAppsDirs)
    ? sysAppsDirs
    : [
        '/usr/share/applications',
        '/usr/local/share/applications',
        '/var/lib/snapd/desktop/applications',
        '/var/lib/flatpak/exports/share/applications',
        join(homedir(), '.local', 'share', 'flatpak', 'exports', 'share', 'applications'),
      ];

  let matchedName = 'antigravity.desktop';
  let userSource = '';
  for (const fname of desktopNames) {
    const userCand = join(userAppsDir, fname);
    if (existsImpl(userCand)) {
      matchedName = fname;
      userSource = readFileSync(userCand, 'utf8');
      break;
    }
  }
  let sysSource = '';
  let sysDesktopPath = '';
  let sysMatchedName = '';
  for (const dir of systemDirs) {
    for (const fname of desktopNames) {
      const cand = join(dir, fname);
      if (existsImpl(cand)) {
        sysSource = readFileSync(cand, 'utf8');
        sysDesktopPath = cand;
        sysMatchedName = fname;
        break;
      }
    }
    if (sysSource) break;
  }
  if (!userSource && sysSource) matchedName = sysMatchedName;
  const userDesktopFile = join(userAppsDir, matchedName);
  const existedOriginally = Boolean(userSource);
  let sourceContent = userSource || sysSource;
  let overrideMismatch = null;

  if (userSource) {
    const userExec = extractDesktopExecBinary(userSource);
    if (userExec.startsWith('/') && !existsImpl(userExec) && sysSource) {
      sourceContent = sysSource;
    } else if (sysSource) {
      const sysExec = extractDesktopExecBinary(sysSource);
      const resolveExec = (p) => {
        if (!existsImpl(p)) return p;
        try { return realpathImpl(p); } catch { return p; }
      };
      if (userExec && sysExec && resolveExec(userExec) !== resolveExec(sysExec)) {
        overrideMismatch = { userDesktopFile, userExec, systemDesktopFile: sysDesktopPath, systemExec: sysExec };
      }
    }
  }

  if (!sourceContent) {
    const exe = antigravityExe || resolveAntigravityExecutable();
    if (!exe) {
      return { ok: false, patched: [], error: '未找到 antigravity.desktop 或 Antigravity 可执行文件' };
    }
    const icon = findLinuxAntigravityIcon(exe);
    sourceContent = toLf(`[Desktop Entry]
Type=Application
Name=Antigravity
GenericName=AI Code Editor
Exec="${escapeDesktopExecArg(exe)}" %U
Icon=${icon}
Terminal=false
Categories=Development;IDE;
StartupNotify=true
StartupWMClass=antigravity
`);
  }

  if (!existsImpl(backupPath)) {
    writeFileSync(
      backupPath,
      JSON.stringify({ userDesktopFile, existedOriginally, originalContent: existedOriginally ? userSource : null }, null, 2) + '\n',
      'utf8',
    );
  }

  const patchedContent = toLf(patchDesktopExecWithCdp(sourceContent));
  mkdirSync(userAppsDir, { recursive: true });
  writeFileSync(userDesktopFile, patchedContent, { encoding: 'utf8', mode: 0o755 });
  safeChmodExec(userDesktopFile);
  refreshLinuxDesktopDatabase(userAppsDir);
  return { ok: true, patched: [userDesktopFile], ...(overrideMismatch ? { overrideMismatch } : {}) };
}

export function restoreLinuxCdpDesktopEntry({ configDir }) {
  const launcherDir = getProxyLauncherDir(configDir);
  const backupPath = join(launcherDir, 'linux_desktop_backup.json');
  if (!existsSync(backupPath)) return { ok: true, restored: false };
  try {
    const bk = JSON.parse(readFileSync(backupPath, 'utf8'));
    if (bk?.userDesktopFile) {
      if (bk.existedOriginally && typeof bk.originalContent === 'string') {
        mkdirSync(dirname(bk.userDesktopFile), { recursive: true });
        writeFileSync(bk.userDesktopFile, bk.originalContent, { encoding: 'utf8', mode: 0o755 });
        safeChmodExec(bk.userDesktopFile);
      } else if (existsSync(bk.userDesktopFile)) {
        unlinkSync(bk.userDesktopFile);
      }
      refreshLinuxDesktopDatabase(dirname(bk.userDesktopFile));
    }
    try { unlinkSync(backupPath); } catch {}
    return { ok: true, restored: true };
  } catch (err) {
    return { ok: false, restored: false, error: err.message };
  }
}

/**
 * Creates or removes Freedesktop `.desktop` launchers on Linux:
 * - Desktop: `<XDG_DESKTOP_DIR>/Antigravity (免 TUN).desktop`
 * - Application Menu (when includeStartMenu is true): `~/.local/share/applications/antigravity-notun.desktop`
 */
export function syncLinuxDesktopEntries({
  enable,
  antigravityExe = '',
  shPath = '',
  desktopDir = '',
  includeStartMenu = false,
  appsDir = '',
}) {
  const deskDir = desktopDir || resolveLinuxDesktopDir();
  const deskFile = join(deskDir, 'Antigravity (免 TUN).desktop');
  const appMenuDir = appsDir || join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'applications');
  const appMenuFile = join(appMenuDir, 'antigravity-notun.desktop');

  if (!enable) {
    let removed = false;
    for (const f of [deskFile, appMenuFile]) {
      if (existsSync(f)) {
        try { unlinkSync(f); removed = true; } catch {}
      }
    }
    if (removed) refreshLinuxDesktopDatabase(appMenuDir);
    return { ok: true, removed, desktopShortcut: '', startMenuShortcut: '' };
  }

  if (!shPath) {
    return { ok: false, error: '未生成 Linux 免 TUN 启动脚本' };
  }

  const content = buildLinuxDesktopFile({ shPath, antigravityExe });
  let created = false;
  let existed = false;
  let desktopShortcut = '';
  if (deskDir) {
    try {
      if (!existsSync(deskDir)) mkdirSync(deskDir, { recursive: true });
      existed = existsSync(deskFile);
      writeFileSync(deskFile, content, { encoding: 'utf8', mode: 0o755 });
      safeChmodExec(deskFile);
      trustLinuxDesktopFile(deskFile);
      created = !existed;
      desktopShortcut = deskFile;
    } catch {}
  }

  let startMenuShortcut = '';
  if (includeStartMenu) {
    try {
      mkdirSync(appMenuDir, { recursive: true });
      writeFileSync(appMenuFile, content, { encoding: 'utf8', mode: 0o755 });
      safeChmodExec(appMenuFile);
      refreshLinuxDesktopDatabase(appMenuDir);
      startMenuShortcut = appMenuFile;
    } catch {}
  } else if (existsSync(appMenuFile)) {
    try {
      unlinkSync(appMenuFile);
      refreshLinuxDesktopDatabase(appMenuDir);
    } catch {}
  }

  return {
    ok: Boolean(desktopShortcut || startMenuShortcut),
    created,
    existed,
    desktopShortcut,
    startMenuShortcut,
  };
}

export async function syncLinuxUserEnv({
  enable,
  configDir,
  proxyUrl,
  noProxy = DEFAULT_NO_PROXY,
  envDir = '',
}) {
  const targetEnvDir = envDir || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'environment.d');
  const confPath = join(targetEnvDir, '90-agy-beautify-proxy.conf');
  const launcherDir = configDir ? getProxyLauncherDir(configDir) : '';
  const backupPath = launcherDir ? join(launcherDir, 'env_backup_linux.json') : '';
  const keys = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'NODE_USE_ENV_PROXY'];

  if (!enable) {
    let restored = false;
    if (existsSync(confPath)) {
      try { unlinkSync(confPath); restored = true; } catch {}
    }
    if (process.platform === 'linux') {
      if (backupPath && existsSync(backupPath)) {
        try {
          const bk = JSON.parse(readFileSync(backupPath, 'utf8'));
          const setPairs = [];
          const unsetKeys = [];
          for (const k of keys) {
            if (bk[k]) setPairs.push(`${k}=${bk[k]}`);
            else unsetKeys.push(k);
          }
          if (setPairs.length) {
            await execFileAsync('systemctl', ['--user', 'set-environment', ...setPairs], { timeout: 2500 }).catch(() => {});
          }
          if (unsetKeys.length) {
            await execFileAsync('systemctl', ['--user', 'unset-environment', ...unsetKeys], { timeout: 2500 }).catch(() => {});
          }
        } catch {}
      } else {
        await execFileAsync('systemctl', ['--user', 'unset-environment', ...keys], { timeout: 2500 }).catch(() => {});
      }
    }
    if (backupPath && existsSync(backupPath)) {
      try { unlinkSync(backupPath); restored = true; } catch {}
    }
    return { ok: true, restored };
  }

  const norm = normalizeProxyUrl(proxyUrl);
  if (!norm) {
    return { ok: false, error: '未检测到可用代理地址，请先打开代理软件或手动填写代理地址' };
  }
  const cleanNoProxy = String(noProxy || DEFAULT_NO_PROXY).trim() || DEFAULT_NO_PROXY;
  if (launcherDir && backupPath && !existsSync(backupPath)) {
    try {
      mkdirSync(launcherDir, { recursive: true });
      const bk = {};
      if (process.platform === 'linux') {
        try {
          const { stdout } = await execFileAsync('systemctl', ['--user', 'show-environment'], { timeout: 2500 });
          const curMap = new Map();
          for (const line of stdout.split(/\r?\n/)) {
            const idx = line.indexOf('=');
            if (idx > 0) curMap.set(line.slice(0, idx), line.slice(idx + 1));
          }
          for (const k of keys) bk[k] = curMap.get(k) ?? null;
        } catch {
          for (const k of keys) bk[k] = null;
        }
      } else {
        for (const k of keys) bk[k] = null;
      }
      writeFileSync(backupPath, JSON.stringify(bk, null, 2) + '\n', 'utf8');
    } catch {}
  }

  mkdirSync(targetEnvDir, { recursive: true });
  const conf = [
    '# Generated by AGY Beautify No-TUN Proxy Bridge (safe to delete)',
    `HTTP_PROXY=${norm}`,
    `http_proxy=${norm}`,
    `HTTPS_PROXY=${norm}`,
    `https_proxy=${norm}`,
    `NO_PROXY=${cleanNoProxy}`,
    `no_proxy=${cleanNoProxy}`,
    'NODE_USE_ENV_PROXY=1',
    '',
  ].join('\n');
  writeFileSync(confPath, conf, 'utf8');
  if (process.platform === 'linux') {
    await execFileAsync(
      'systemctl',
      [
        '--user',
        'set-environment',
        `HTTP_PROXY=${norm}`,
        `http_proxy=${norm}`,
        `HTTPS_PROXY=${norm}`,
        `https_proxy=${norm}`,
        `NO_PROXY=${cleanNoProxy}`,
        `no_proxy=${cleanNoProxy}`,
        'NODE_USE_ENV_PROXY=1',
      ],
      { timeout: 2500 },
    ).catch(() => {});
  }
  return { ok: true, proxyUrl: norm, confPath };
}

export function readLinuxUserEnvState({ envDir = '' } = {}) {
  try {
    const targetEnvDir = envDir || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'environment.d');
    const confPath = join(targetEnvDir, '90-agy-beautify-proxy.conf');
    if (!existsSync(confPath)) return { synced: false, httpsProxy: '' };
    const txt = readFileSync(confPath, 'utf8');
    const mHttps = /^HTTPS_PROXY=(.+)$/m.exec(txt);
    const mHttp = /^HTTP_PROXY=(.+)$/m.exec(txt);
    const mNo = /^NO_PROXY=(.+)$/m.exec(txt);
    const httpsProxy = normalizeProxyUrl((mHttps?.[1] || mHttp?.[1] || '').trim());
    return { synced: Boolean(httpsProxy), httpsProxy, noProxy: (mNo?.[1] || '').trim() };
  } catch {
    return { synced: false, httpsProxy: '' };
  }
}

export async function syncWindowsUserEnv({ enable, configDir, proxyUrl, noProxy = DEFAULT_NO_PROXY }) {
  if (process.platform !== 'win32') {
    return { ok: false, supported: false, error: '用户级环境变量自动同步仅支持 Windows（macOS/Linux 请使用免 TUN 启动脚本）' };
  }
  const launcherDir = getProxyLauncherDir(configDir);
  mkdirSync(launcherDir, { recursive: true });
  const backupPath = join(launcherDir, 'env_backup.json');
  const keys = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_USE_ENV_PROXY'];

  if (!enable) {
    const script = `
$ErrorActionPreference = "Stop"
$backupPath = $env:AGY_ENV_BACKUP
$keys = @("HTTP_PROXY","HTTPS_PROXY","NO_PROXY","NODE_USE_ENV_PROXY")
$restored = $false
if (Test-Path $backupPath) {
  $bk = Get-Content -Raw -Encoding UTF8 $backupPath | ConvertFrom-Json
  foreach ($k in $keys) {
    $val = $null
    if ($bk.PSObject.Properties.Name -contains $k) { $val = $bk.$k }
    [Environment]::SetEnvironmentVariable($k, $val, "User")
  }
  Remove-Item -Force -ErrorAction SilentlyContinue $backupPath
  $restored = $true
}
@{ ok = $true; restored = $restored } | ConvertTo-Json -Compress
`;
    return await runPowerShellJson(script, { AGY_ENV_BACKUP: backupPath });
  }

  const norm = normalizeProxyUrl(proxyUrl);
  if (!norm) {
    return { ok: false, error: '未检测到可用代理地址，请先打开梯子系统代理或手动填写代理地址' };
  }

  const script = `
$ErrorActionPreference = "Stop"
$backupPath = $env:AGY_ENV_BACKUP
$keys = @("HTTP_PROXY","HTTPS_PROXY","NO_PROXY","NODE_USE_ENV_PROXY")
if (-not (Test-Path $backupPath)) {
  $bk = @{}
  foreach ($k in $keys) {
    $bk[$k] = [Environment]::GetEnvironmentVariable($k, "User")
  }
  [System.IO.File]::WriteAllText($backupPath, ($bk | ConvertTo-Json), [System.Text.UTF8Encoding]::new($false))
}
[Environment]::SetEnvironmentVariable("HTTP_PROXY", $env:AGY_PROXY_URL, "User")
[Environment]::SetEnvironmentVariable("HTTPS_PROXY", $env:AGY_PROXY_URL, "User")
[Environment]::SetEnvironmentVariable("NO_PROXY", $env:AGY_NO_PROXY, "User")
[Environment]::SetEnvironmentVariable("NODE_USE_ENV_PROXY", "1", "User")
@{ ok = $true; proxyUrl = $env:AGY_PROXY_URL } | ConvertTo-Json -Compress
`;
  return await runPowerShellJson(script, {
    AGY_ENV_BACKUP: backupPath,
    AGY_PROXY_URL: norm,
    AGY_NO_PROXY: String(noProxy || DEFAULT_NO_PROXY).trim() || DEFAULT_NO_PROXY,
  });
}

export async function readWindowsUserEnvState() {
  if (process.platform !== 'win32') return { synced: false, httpsProxy: '' };
  try {
    const res = await runPowerShellJson(`
@{
  httpProxy = [Environment]::GetEnvironmentVariable("HTTP_PROXY", "User")
  httpsProxy = [Environment]::GetEnvironmentVariable("HTTPS_PROXY", "User")
  noProxy = [Environment]::GetEnvironmentVariable("NO_PROXY", "User")
  nodeUseEnvProxy = [Environment]::GetEnvironmentVariable("NODE_USE_ENV_PROXY", "User")
} | ConvertTo-Json -Compress
`);
    const httpsProxy = normalizeProxyUrl(res.httpsProxy || res.httpProxy || '');
    return { synced: Boolean(httpsProxy), httpsProxy, noProxy: res.noProxy || '' };
  } catch {
    return { synced: false, httpsProxy: '' };
  }
}

export function createProxyBridge({ configDir = join(homedir(), '.gemini', 'config', 'agy-beautify'), getSettings }) {
  let cachedStatus = null;
  let cachedAt = 0;

  async function resolveEffectiveProxy(settings, osProxy, listening) {
    if (settings?.noTunSource === 'manual') {
      const m = normalizeProxyUrl(settings?.noTunProxyUrl || '');
      if (m) {
        const parsed = parseProxyHostPort(m);
        const alive = parsed ? await probeLocalPort(parsed.host, parsed.port, 160) : false;
        return { url: m, source: 'manual', alive };
      }
    }
    if (osProxy?.url) {
      const hit = listening.find(x => x.url === osProxy.url);
      return { url: osProxy.url, source: 'system', alive: Boolean(hit) };
    }
    const saved = normalizeProxyUrl(settings?.noTunProxyUrl || '');
    if (saved) {
      const parsed = parseProxyHostPort(saved);
      const alive = parsed ? await probeLocalPort(parsed.host, parsed.port, 160) : false;
      if (alive) return { url: saved, source: 'saved', alive: true };
    }
    if (listening.length > 0) {
      return { url: listening[0].url, source: 'scan', alive: true };
    }
    return { url: saved || osProxy?.configuredUrl || '', source: 'none', alive: false };
  }

  async function getStatus({ force = false } = {}) {
    const now = Date.now();
    if (!force && cachedStatus && now - cachedAt < 5000) return cachedStatus;

    const settings = getSettings?.() || {};
    const osProxy = await readOsSystemProxy();
    const listening = await scanListeningProxies(osProxy);
    const effective = await resolveEffectiveProxy(settings, osProxy, listening);
    const tun = detectActiveTunAdapter();
    const running = detectRunningProcessProxy();
    const userEnv = process.platform === 'win32'
      ? await readWindowsUserEnvState()
      : process.platform === 'darwin'
        ? await readMacUserEnvState()
        : process.platform === 'linux'
          ? readLinuxUserEnvState()
          : { synced: false, httpsProxy: '' };
    const launcherDir = getProxyLauncherDir(configDir);
    const shortcutBackupExists = existsSync(
      join(launcherDir, process.platform === 'linux' ? 'linux_desktop_backup.json' : 'shortcut_backup.json'),
    );
    const envBackupExists = existsSync(
      join(
        launcherDir,
        process.platform === 'darwin'
          ? 'env_backup_mac.json'
          : process.platform === 'linux'
            ? 'env_backup_linux.json'
            : 'env_backup.json',
      ),
    );
    const desktopShortcut = process.platform === 'win32'
      ? join(homedir(), 'Desktop', 'Antigravity (免 TUN).lnk')
      : process.platform === 'darwin'
        ? join(homedir(), 'Desktop', 'Antigravity (免 TUN).app')
        : process.platform === 'linux'
          ? join(resolveLinuxDesktopDir(), 'Antigravity (免 TUN).desktop')
          : '';
    const desktopShortcutExists = Boolean(desktopShortcut && existsSync(desktopShortcut));
    const desktopShortcutName = process.platform === 'darwin'
      ? 'Antigravity (免 TUN).app'
      : process.platform === 'linux'
        ? 'Antigravity (免 TUN).desktop'
        : 'Antigravity (免 TUN).lnk';
    const startMenuShortcut = process.platform === 'win32'
      ? join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Antigravity (免 TUN).lnk')
      : process.platform === 'darwin'
        ? join(homedir(), 'Applications', 'Antigravity (免 TUN).app')
        : process.platform === 'linux'
          ? join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'applications', 'antigravity-notun.desktop')
          : '';
    const startMenuShortcutExists = Boolean(startMenuShortcut && existsSync(startMenuShortcut));
    const antigravityExe = resolveAntigravityExecutable();

    const needsRestart = Boolean(settings.noTunEnabled) && !running.injected;
    const cliProxyUrl = effective.url || settings.noTunProxyUrl || 'http://127.0.0.1:7897';
    const cliWrapperPath = join(launcherDir, process.platform === 'win32' ? 'agy-proxy.cmd' : 'agy-proxy.sh');
    const cliProxy = {
      supported: true,
      autoEnabledByUserEnv: Boolean(userEnv?.synced),
      proxyUrl: cliProxyUrl,
      wrapperPath: existsSync(cliWrapperPath) ? cliWrapperPath : '',
      powershellCmd: `$env:HTTP_PROXY="${cliProxyUrl}"; $env:HTTPS_PROXY="${cliProxyUrl}"; $env:NODE_USE_ENV_PROXY="1"; agy`,
      cmdCmd: `set HTTP_PROXY=${cliProxyUrl} && set HTTPS_PROXY=${cliProxyUrl} && set NODE_USE_ENV_PROXY=1 && agy`,
      posixCmd: `HTTP_PROXY=${cliProxyUrl} HTTPS_PROXY=${cliProxyUrl} NODE_USE_ENV_PROXY=1 agy`,
    };

    cachedStatus = {
      platform: process.platform,
      enabled: Boolean(settings.noTunEnabled),
      source: settings.noTunSource || 'auto',
      configuredProxyUrl: settings.noTunProxyUrl || '',
      noProxy: settings.noTunNoProxy || DEFAULT_NO_PROXY,
      syncShortcuts: settings.noTunSyncShortcuts !== false,
      startMenuShortcutEnabled: Boolean(settings.noTunStartMenuShortcut),
      syncUserEnv: Boolean(settings.noTunSyncUserEnv),
      osProxy,
      listening,
      effectiveProxy: effective,
      tun,
      running,
      userEnv,
      cliProxy,
      shortcutBackupExists,
      envBackupExists,
      desktopShortcut: desktopShortcutExists ? desktopShortcut : '',
      desktopShortcutName,
      startMenuShortcut: startMenuShortcutExists ? startMenuShortcut : '',
      launcherDir,
      antigravityExe,
      needsRestart,
      checkedAt: now,
    };
    cachedAt = now;
    return cachedStatus;
  }

  async function applySettings(settings, opts = {}) {
    const keepDebugPort = opts.keepDebugPort !== false;
    const osProxy = await readOsSystemProxy();
    const listening = await scanListeningProxies(osProxy);
    const effective = await resolveEffectiveProxy(settings, osProxy, listening);
    const antigravityExe = resolveAntigravityExecutable();

    // Always keep launcher_config.json up to date
    const launcher = writeLauncherFiles({ configDir, settings, antigravityExe });

    let shortcutRes = { ok: true, managed: [] };
    let envRes = { ok: true };

    const includeStartMenu = Boolean(settings.noTunStartMenuShortcut);
    if (settings.noTunEnabled) {
      if (settings.noTunSyncShortcuts !== false) {
        if (process.platform === 'win32') {
          shortcutRes = await syncWindowsShortcuts({
            enable: true,
            configDir,
            antigravityExe,
            ps1Path: launcher.entryPath,
            includeStartMenu,
          });
          // Preserve original shortcut arguments while ALWAYS keeping CDP debugging flags
          if (shortcutRes.preservedArgs) {
            const parsedArgs = shortcutRes.preservedArgs.match(/"[^"]+"|\S+/g)?.map(a => a.replace(/^"|"$/g, '')) || [];
            if (parsedArgs.length) {
              writeLauncherFiles({ configDir, settings, antigravityExe, extraArgs: ensureCdpArgs(parsedArgs) });
            }
          }
        } else if (process.platform === 'darwin') {
          shortcutRes = syncMacDesktopApp({
            enable: true,
            antigravityExe,
            shPath: launcher.entryPath,
            includeStartMenu,
          });
        } else if (process.platform === 'linux') {
          shortcutRes = syncLinuxDesktopEntries({
            enable: true,
            antigravityExe,
            shPath: launcher.entryPath,
            includeStartMenu,
          });
        }
      } else {
        shortcutRes = process.platform === 'darwin'
          ? syncMacDesktopApp({ enable: false })
          : process.platform === 'linux'
            ? syncLinuxDesktopEntries({ enable: false })
            : await syncWindowsShortcuts({ enable: false, configDir, keepDebugPort });
      }

      if (settings.noTunSyncUserEnv) {
        envRes = process.platform === 'darwin'
          ? await syncMacUserEnv({
              enable: true,
              configDir,
              proxyUrl: effective.url || settings.noTunProxyUrl,
              noProxy: settings.noTunNoProxy || DEFAULT_NO_PROXY,
            })
          : process.platform === 'linux'
            ? await syncLinuxUserEnv({
                enable: true,
                configDir,
                proxyUrl: effective.url || settings.noTunProxyUrl,
                noProxy: settings.noTunNoProxy || DEFAULT_NO_PROXY,
              })
            : await syncWindowsUserEnv({
                enable: true,
                configDir,
                proxyUrl: effective.url || settings.noTunProxyUrl,
                noProxy: settings.noTunNoProxy || DEFAULT_NO_PROXY,
              });
      } else {
        envRes = process.platform === 'darwin'
          ? await syncMacUserEnv({ enable: false, configDir })
          : process.platform === 'linux'
            ? await syncLinuxUserEnv({ enable: false, configDir })
            : await syncWindowsUserEnv({ enable: false, configDir });
      }
    } else {
      // Disable: restore shortcuts (preserving CDP debug port by default so i18n/dashboard keep working!) and restore user env cleanly
      if (process.platform === 'darwin') {
        shortcutRes = syncMacDesktopApp({ enable: false });
      } else if (process.platform === 'linux') {
        shortcutRes = syncLinuxDesktopEntries({ enable: false });
        if (!keepDebugPort) {
          restoreLinuxCdpDesktopEntry({ configDir });
        }
      } else {
        shortcutRes = await syncWindowsShortcuts({ enable: false, configDir, keepDebugPort });
      }
      envRes = process.platform === 'darwin'
        ? await syncMacUserEnv({ enable: false, configDir })
        : process.platform === 'linux'
          ? await syncLinuxUserEnv({ enable: false, configDir })
          : await syncWindowsUserEnv({ enable: false, configDir });
    }

    cachedAt = 0;
    const status = await getStatus({ force: true });
    const errors = [];
    if (shortcutRes && shortcutRes.ok === false && shortcutRes.error) errors.push(shortcutRes.error);
    if (envRes && envRes.ok === false && envRes.error) errors.push(envRes.error);

    return {
      ok: errors.length === 0,
      error: errors.join('；'),
      status,
      shortcutRes,
      envRes,
      keepDebugPort,
    };
  }

  async function testConnectivity(overrideUrl = '') {
    const st = await getStatus({ force: true });
    const targetUrl = normalizeProxyUrl(overrideUrl) || st.effectiveProxy?.url || '';
    if (!targetUrl) {
      return { ok: false, error: '未检测到本地代理端口，请先开启代理软件（普通系统代理模式即可）或手动填写地址' };
    }
    return await testProxyConnectivity(targetUrl);
  }

  async function restartIntoNoTun(settings) {
    const applied = await applySettings({ ...settings, noTunEnabled: true });
    const launcherDir = getProxyLauncherDir(configDir);

    if (process.platform === 'darwin') {
      const shPath = join(launcherDir, 'launch_antigravity_notun.sh');
      if (!existsSync(shPath)) {
        return { ok: false, error: '未生成 macOS 免 TUN 启动脚本' };
      }
      const restartSh = join(launcherDir, 'restart_antigravity.sh');
      const escapedSh = shPath.replace(/'/g, "'\\''");
      const bashBin = resolvePosixBash();
      const script = toLf(`#!/usr/bin/env bash
sleep 1.2
osascript -e 'tell application "Antigravity" to quit' >/dev/null 2>&1 || true
for i in $(seq 1 16); do
  sleep 0.35
  pgrep -x "Antigravity" >/dev/null 2>&1 || break
done
pkill -x "Antigravity" >/dev/null 2>&1 || true
pkill -f "language_server.*antigravity|antigravity.*language_server" >/dev/null 2>&1 || true
sleep 0.6
'${bashBin}' '${escapedSh}' --agy-force-notun
`);
      writeFileSync(restartSh, script, { encoding: 'utf8', mode: 0o755 });
      safeChmodExec(restartSh);
      const child = spawn(bashBin, [restartSh], { detached: true, stdio: 'ignore' });
      child.unref();
      return {
        ok: true,
        message: '将在 1 秒后重启 Antigravity 进入免 TUN 代理模式，重启后即可关闭梯子的 TUN 模式',
        status: applied.status,
      };
    }

    if (process.platform === 'linux') {
      const shPath = join(launcherDir, 'launch_antigravity_notun.sh');
      if (!existsSync(shPath)) {
        return { ok: false, error: '未生成 Linux 免 TUN 启动脚本' };
      }
      const restartSh = join(launcherDir, 'restart_antigravity.sh');
      const escapedSh = shPath.replace(/'/g, "'\\''");
      const bashBin = resolvePosixBash();
      const exeBase = basename(applied?.status?.antigravityExe || resolveAntigravityExecutable() || 'antigravity').slice(0, 15).replace(/[^a-zA-Z0-9._-]/g, '');
      const procNames = [...new Set(['antigravity', 'Antigravity', 'antigravity-bin', exeBase].filter(Boolean))];
      const termCmd = procNames.map(n => `pkill -TERM -x "${n}" >/dev/null 2>&1 || true`).join('; ');
      const aliveCheck = procNames.map(n => `! pgrep -x "${n}" >/dev/null 2>&1`).join(' && ');
      const killCmd = procNames.map(n => `pkill -KILL -x "${n}" >/dev/null 2>&1 || true`).join('; ');
      const script = toLf(`#!/usr/bin/env bash
sleep 1.2
${termCmd}
for i in $(seq 1 16); do
  sleep 0.35
  if ${aliveCheck}; then
    break
  fi
done
${killCmd}
pkill -f "language_server.*antigravity|antigravity.*language_server" >/dev/null 2>&1 || true
sleep 0.6
'${bashBin}' '${escapedSh}' --agy-force-notun
`);
      writeFileSync(restartSh, script, { encoding: 'utf8', mode: 0o755 });
      safeChmodExec(restartSh);
      const child = spawn(bashBin, [restartSh], { detached: true, stdio: 'ignore' });
      child.unref();
      return {
        ok: true,
        message: '将在 1 秒后重启 Antigravity 进入免 TUN 代理模式，重启后即可关闭梯子的 TUN 模式',
        status: applied.status,
      };
    }

    if (process.platform !== 'win32') {
      return { ok: false, error: '当前系统请退出 Antigravity 后运行 ~/.gemini/config/agy-beautify/proxy-launcher/launch_antigravity_notun.sh 重启' };
    }

    const ps1Path = join(launcherDir, 'launch_antigravity_notun.ps1');
    if (!existsSync(ps1Path)) {
      return { ok: false, error: '未生成免 TUN 启动器脚本' };
    }
    const restartPs1 = join(launcherDir, 'restart_antigravity.ps1');
    const script = `param([string]$Ps1Path = "")
if (-not $Ps1Path) { $Ps1Path = $env:AGY_PS1 }
Start-Sleep -Milliseconds 1200
$procs = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
foreach ($p in $procs) { try { $null = $p.CloseMainWindow() } catch {} }
for ($i = 0; $i -lt 14; $i++) {
  Start-Sleep -Milliseconds 350
  if (-not (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue)) { break }
}
try { & taskkill.exe /IM Antigravity.exe /F /T 2>$null | Out-Null } catch {}
try { & taskkill.exe /IM language_server.exe /F /T 2>$null | Out-Null } catch {}
$left = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue
if ($left) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }
$ls = Get-Process -Name "language_server" -ErrorAction SilentlyContinue
if ($ls) { $ls | Stop-Process -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 700
$psExe = Join-Path $env:SystemRoot "System32\\WindowsPowerShell\\v1.0\\powershell.exe"
Start-Process -FilePath $psExe -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',$Ps1Path,'--agy-force-notun')
`;
    writeFileSync(restartPs1, script, 'utf8');
    // Launch via WMI Win32_Process.Create so the restart script runs outside Antigravity's Windows Job Object
    // and survives when Antigravity & its sidecar tree terminate!
    const psExePath = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const cmdLine = `"${psExePath}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${restartPs1}" -Ps1Path "${ps1Path}"`;
    const cimLauncher = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:AGY_CMD } | Out-Null`;
    let launchedViaCim = false;
    try {
      await execFileAsync(psExePath, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', cimLauncher], {
        env: { ...process.env, AGY_CMD: cmdLine },
        timeout: 4000,
        windowsHide: true,
      });
      launchedViaCim = true;
    } catch {}
    if (!launchedViaCim) {
      const child = spawn(
        psExePath,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', restartPs1, '-Ps1Path', ps1Path],
        {
          env: { ...process.env, AGY_PS1: ps1Path },
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        },
      );
      child.unref();
    }
    return {
      ok: true,
      message: '将在 1 秒后以纯原生方式（零 VBS 依赖）重启 Antigravity 进入免 TUN 代理模式',
      status: applied.status,
    };
  }

  async function repairCdpAndRestart({ restart = true } = {}) {
    const antigravityExe = resolveAntigravityExecutable();
    if (!antigravityExe) {
      return { ok: false, error: '未找到 Antigravity 可执行文件路径' };
    }
    const launcherDir = getProxyLauncherDir(configDir);
    mkdirSync(launcherDir, { recursive: true });
    let patchRes = { ok: true, patched: [] };
    if (process.platform === 'win32') {
      patchRes = await repairWindowsCdpShortcuts({ configDir, antigravityExe });
    } else if (process.platform === 'linux') {
      patchRes = repairLinuxCdpDesktopEntry({ configDir, antigravityExe });
    }
    const mismatchNote = patchRes?.overrideMismatch
      ? `\n提示：用户级启动器 ${patchRes.overrideMismatch.userDesktopFile}（${patchRes.overrideMismatch.userExec}）与系统级 ${patchRes.overrideMismatch.systemDesktopFile}（${patchRes.overrideMismatch.systemExec}）指向不同可执行文件，请检查是否残留旧版覆盖。`
      : '';
    if (!restart) {
      if (process.platform === 'darwin') {
        return {
          ok: true,
          patched: [],
          command: 'open -a Antigravity --args --remote-debugging-port=0 --remote-debugging-address=127.0.0.1',
          message: 'macOS 官方 .app 受系统签名保护不直接篡改，请点击左侧「一键修复调试端口并重启」立即生效，或在终端运行：open -a Antigravity --args --remote-debugging-port=0 --remote-debugging-address=127.0.0.1',
        };
      }
      if (process.platform === 'linux') {
        return {
          ok: Boolean(patchRes?.ok !== false),
          patched: patchRes?.patched || [],
          error: patchRes?.error || '',
          message: (patchRes?.ok !== false
            ? '✓ 已在 ~/.local/share/applications/antigravity.desktop 补齐调试端口参数 (--remote-debugging-port=0)，下次从应用菜单启动生效'
            : (patchRes?.error || '修复 Linux .desktop 启动器失败')) + mismatchNote,
        };
      }
      return {
        ok: Boolean(patchRes?.ok !== false),
        patched: patchRes?.patched || [],
        message: '✓ 已为官方快捷方式补齐调试端口参数 (--remote-debugging-port=0)，下次重启生效',
      };
    }
    if (process.platform === 'win32') {
      const restartCdpPs1 = join(launcherDir, 'restart_antigravity_cdp.ps1');
      const script = `param([string]$AgyExe = "")
if (-not $AgyExe) { $AgyExe = $env:AGY_EXE }
Start-Sleep -Milliseconds 1100
$procs = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
foreach ($p in $procs) { try { $null = $p.CloseMainWindow() } catch {} }
for ($i = 0; $i -lt 14; $i++) {
  Start-Sleep -Milliseconds 350
  if (-not (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue)) { break }
}
try { & taskkill.exe /IM Antigravity.exe /F /T 2>$null | Out-Null } catch {}
try { & taskkill.exe /IM language_server.exe /F /T 2>$null | Out-Null } catch {}
$left = Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue
if ($left) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 700
Start-Process -FilePath $AgyExe -ArgumentList @('--remote-debugging-port=0','--remote-debugging-address=127.0.0.1')
`;
      writeFileSync(restartCdpPs1, script, 'utf8');
      // Spawn via WMI Win32_Process.Create so the script escapes Antigravity's Windows Job Object & process tree
      const psExePath = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const cmdLine = `"${psExePath}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${restartCdpPs1}" -AgyExe "${antigravityExe}"`;
      const cimLauncher = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:AGY_CMD } | Out-Null`;
      let launchedViaCim = false;
      try {
        await execFileAsync(psExePath, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', cimLauncher], {
          env: { ...process.env, AGY_CMD: cmdLine },
          timeout: 4000,
          windowsHide: true,
        });
        launchedViaCim = true;
      } catch {}
      if (!launchedViaCim) {
        const child = spawn(
          psExePath,
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', restartCdpPs1, '-AgyExe', antigravityExe],
          { env: { ...process.env, AGY_EXE: antigravityExe }, detached: true, stdio: 'ignore', windowsHide: true },
        );
        child.unref();
      }
      return { ok: true, patched: patchRes?.patched || [], message: '✓ 已修复官方快捷方式调试参数，正在重启 Antigravity 使汉化、美化与仪表盘生效...' };
    }
    if (process.platform === 'darwin' || process.platform === 'linux') {
      const restartCdpSh = join(launcherDir, 'restart_antigravity_cdp.sh');
      const escapedExe = antigravityExe.replace(/'/g, "'\\''");
      const bashBin = resolvePosixBash();
      const exeBase = basename(antigravityExe || 'antigravity').slice(0, 15).replace(/[^a-zA-Z0-9._-]/g, '');
      const procNames = [...new Set(['antigravity', 'Antigravity', 'antigravity-bin', exeBase].filter(Boolean))];
      const linuxTerm = procNames.map(n => `pkill -TERM -x "${n}" >/dev/null 2>&1 || true`).join('; ');
      const linuxAlive = procNames.map(n => `! pgrep -x "${n}" >/dev/null 2>&1`).join(' && ');
      const linuxKill = procNames.map(n => `pkill -KILL -x "${n}" >/dev/null 2>&1 || true`).join('; ');
      const stopCmd = process.platform === 'darwin'
        ? `osascript -e 'tell application "Antigravity" to quit' >/dev/null 2>&1 || true\nfor i in $(seq 1 16); do sleep 0.35; pgrep -x "Antigravity" >/dev/null 2>&1 || break; done\npkill -x "Antigravity" >/dev/null 2>&1 || true\npkill -f "language_server.*antigravity|antigravity.*language_server" >/dev/null 2>&1 || true`
        : `${linuxTerm}\nfor i in $(seq 1 16); do sleep 0.35; if ${linuxAlive}; then break; fi; done\n${linuxKill}\npkill -f "language_server.*antigravity|antigravity.*language_server" >/dev/null 2>&1 || true`;
      const script = toLf(`#!/usr/bin/env bash
sleep 1.1
${stopCmd}
sleep 0.6
nohup '${escapedExe}' --remote-debugging-port=0 --remote-debugging-address=127.0.0.1 </dev/null >/dev/null 2>&1 &
`);
      writeFileSync(restartCdpSh, script, { encoding: 'utf8', mode: 0o755 });
      safeChmodExec(restartCdpSh);
      const child = spawn(bashBin, [restartCdpSh], { detached: true, stdio: 'ignore' });
      child.unref();
      return {
        ok: true,
        patched: patchRes?.patched || [],
        command: process.platform === 'linux'
          ? `"${antigravityExe}" --remote-debugging-port=0 --remote-debugging-address=127.0.0.1`
          : undefined,
        message: process.platform === 'linux'
          ? '✓ 已修补 Linux 应用菜单调试参数，正在以调试端口模式重启 Antigravity...' + mismatchNote
          : '✓ 正在以调试端口模式重启 Antigravity，重启后汉化、美化与仪表盘即刻生效...',
      };
    }
    return { ok: false, error: '当前系统请手动使用 --remote-debugging-port=0 启动 Antigravity' };
  }

  async function ensureDesktopShortcut(settings) {
    const antigravityExe = resolveAntigravityExecutable();
    const launcher = writeLauncherFiles({ configDir, settings, antigravityExe });
    const includeStartMenu = Boolean(settings?.noTunStartMenuShortcut);
    let res;
    if (process.platform === 'darwin') {
      res = syncMacDesktopApp({
        enable: true,
        antigravityExe,
        shPath: launcher.entryPath,
        includeStartMenu,
      });
    } else if (process.platform === 'linux') {
      res = syncLinuxDesktopEntries({
        enable: true,
        antigravityExe,
        shPath: launcher.entryPath,
        includeStartMenu,
      });
    } else if (process.platform === 'win32') {
      res = await ensureDesktopShortcutOnly({
        configDir,
        antigravityExe,
        ps1Path: launcher.entryPath,
        includeStartMenu,
      });
      if (res?.preservedArgs) {
        const parsedArgs = res.preservedArgs.match(/"[^"]+"|\S+/g)?.map(a => a.replace(/^"|"$/g, '')) || [];
        if (parsedArgs.length) {
          writeLauncherFiles({ configDir, settings, antigravityExe, extraArgs: ensureCdpArgs(parsedArgs) });
        }
      }
    } else {
      res = { ok: true, created: false, existed: false, desktopShortcut: launcher.entryPath, startMenuShortcut: '' };
    }
    cachedAt = 0;
    const status = await getStatus({ force: true });
    return {
      ok: Boolean(res?.ok !== false),
      created: Boolean(res?.created),
      existed: Boolean(res?.existed),
      desktopShortcut: res?.desktopShortcut || status.desktopShortcut || '',
      startMenuShortcut: res?.startMenuShortcut || status.startMenuShortcut || '',
      error: res?.error || '',
      status,
    };
  }

  return {
    getStatus,
    getCachedStatus: () => cachedStatus,
    applySettings,
    ensureDesktopShortcut,
    testConnectivity,
    restartIntoNoTun,
    repairCdpAndRestart,
  };
}
