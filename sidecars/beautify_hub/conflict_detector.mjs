import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, relative } from 'node:path';
import { resolveAntigravityExecutable } from './proxy_bridge.mjs';
import { rawFs, withNoAsar } from './raw_fs.mjs';
import { MODULES_CATALOG } from './settings.mjs';

export const TESTED_OFFICIAL_VERSION = '2.40.0';
const TESTED_ELECTRON_VERSION = '44.9.1';

export function readPackageVersionFromAsar(asarPath) {
  if (!asarPath) return '';
  return withNoAsar(() => {
    if (!rawFs.existsSync(asarPath)) return '';
    let fd = -1;
    try {
      fd = rawFs.openSync(asarPath, 'r');
      const hdr = Buffer.alloc(16);
      if (rawFs.readSync(fd, hdr, 0, 16, 0) < 16) return '';
      const headerSize = hdr.readUInt32LE(4);
      const jsonLen = hdr.readUInt32LE(12);
      if (headerSize < 8 || jsonLen < 2 || jsonLen > 16 * 1024 * 1024 || jsonLen > headerSize) return '';
      const metaBuf = Buffer.alloc(jsonLen);
      if (rawFs.readSync(fd, metaBuf, 0, jsonLen, 16) < jsonLen) return '';
      const meta = JSON.parse(metaBuf.toString('utf8'));
      const entry = meta?.files?.['package.json'];
      if (!entry || entry.unpacked || !entry.size || entry.size > 256 * 1024) return '';
      const offset = Number(entry.offset);
      if (!Number.isFinite(offset) || offset < 0) return '';
      const pkgBuf = Buffer.alloc(entry.size);
      if (rawFs.readSync(fd, pkgBuf, 0, entry.size, 8 + headerSize + offset) < entry.size) return '';
      const pkg = JSON.parse(pkgBuf.toString('utf8'));
      const ver = String(pkg?.version || '').trim();
      return /^\d+(\.\d+){1,3}/.test(ver) ? ver : '';
    } catch {
      return '';
    } finally {
      if (fd >= 0) {
        try { rawFs.closeSync(fd); } catch {}
      }
    }
  });
}

function compareLooseVersion(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/**
 * Strip JS/CSS block and line comments while preserving quoted/template string literals.
 */
function stripCodeComments(text) {
  const src = String(text || '');
  return src.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
    (m, strLit) => (strLit ? strLit : ' '),
  );
}

function resolveCandidateInstallDirs(antigravityInstallDir, antigravityExe) {
  const dirs = [];
  const pushDir = d => {
    if (d && !dirs.includes(d)) dirs.push(d);
  };
  if (antigravityInstallDir) pushDir(antigravityInstallDir);
  if (antigravityExe) {
    pushDir(dirname(antigravityExe));
    // Follow Linux/macOS symlinks (e.g. /usr/bin/antigravity -> /usr/share/antigravity/antigravity)
    try {
      const real = realpathSync(antigravityExe);
      if (real && real !== antigravityExe) pushDir(dirname(real));
    } catch {}
    // Handle Linux shell wrapper scripts at /usr/bin/antigravity that exec /usr/share/antigravity/...
    try {
      const st = statSync(antigravityExe);
      if (st.isFile() && st.size > 0 && st.size < 16384) {
        const txt = readFileSync(antigravityExe, 'utf8');
        if (txt.startsWith('#!')) {
          const m = /((?:\/[a-zA-Z0-9._-]+)+\/antigravity(?:\/[a-zA-Z0-9._-]+)?)/i.exec(txt);
          if (m?.[1]) {
            const target = m[1];
            if (existsSync(target)) {
              const tSt = statSync(target);
              pushDir(tSt.isDirectory() ? target : dirname(target));
            }
          }
        }
      }
    } catch {}
  }
  // When only /usr/bin or /usr/local/bin was resolved on Linux, also check standard app directories
  if (dirs.some(d => /^\/usr\/(?:local\/)?bin\/?$/.test(d.replace(/\\/g, '/')))) {
    for (const std of [
      '/usr/share/antigravity',
      '/opt/google/antigravity',
      '/opt/Antigravity',
      '/opt/antigravity',
      '/usr/lib/antigravity',
      '/usr/lib64/antigravity',
      join(homedir(), '.local', 'share', 'antigravity'),
    ]) {
      pushDir(std);
    }
  }
  return dirs;
}

export function detectOfficialAntigravityVersion({
  antigravityInstallDir = '',
  antigravityExe = '',
  lastSeenVersion = '',
  liveDomSignals = null,
} = {}) {
  let exe = antigravityExe;
  if (!exe && !antigravityInstallDir) {
    try { exe = resolveAntigravityExecutable(); } catch {}
  }
  const candidateDirs = resolveCandidateInstallDirs(antigravityInstallDir, exe);
  let installedVersion = '';
  let source = '';
  let fallbackElectronVer = '';

  for (const installDir of candidateDirs) {
    if (!installDir || !existsSync(installDir)) continue;
    const pkgCandidates = [
      join(installDir, 'resources', 'app', 'package.json'),
      join(installDir, 'Contents', 'Resources', 'app', 'package.json'),
      join(dirname(installDir), 'Resources', 'app', 'package.json'),
    ];
    for (const pkgFile of pkgCandidates) {
      if (existsSync(pkgFile)) {
        try {
          const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
          if (pkg?.version) {
            installedVersion = String(pkg.version).trim();
            source = 'package.json';
            break;
          }
        } catch {}
      }
    }
    if (installedVersion) break;

    const asarCandidates = [
      join(installDir, 'resources', 'app.asar'),
      join(installDir, 'Contents', 'Resources', 'app.asar'),
      join(dirname(installDir), 'Resources', 'app.asar'),
    ];
    for (const asarFile of asarCandidates) {
      const asarVer = readPackageVersionFromAsar(asarFile);
      if (asarVer) {
        installedVersion = asarVer;
        source = 'app.asar';
        break;
      }
    }
    if (installedVersion) break;

    // macOS .app bundle Info.plist (supports both Antigravity.app and Antigravity.app/Contents/MacOS)
    const normDir = installDir.replace(/\\/g, '/');
    if (normDir.includes('.app')) {
      const plistCandidates = [
        join(installDir, 'Contents', 'Info.plist'),
        join(dirname(installDir), 'Info.plist'),
      ];
      for (const plist of plistCandidates) {
        if (existsSync(plist)) {
          try {
            const txt = readFileSync(plist, 'utf8');
            const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/i.exec(txt);
            if (m?.[1]) {
              installedVersion = m[1].trim();
              source = 'Info.plist';
              break;
            }
          } catch {}
        }
      }
      if (installedVersion) break;
    }

    // Electron runtime `version` file (e.g. 44.9.1) — record as fallback only if no app version was found
    if (!fallbackElectronVer) {
      const verFile = join(installDir, 'version');
      if (existsSync(verFile)) {
        try {
          const raw = readFileSync(verFile, 'utf8').trim().split(/\r?\n/)[0].trim();
          if (/^\d+(\.\d+){1,3}/.test(raw)) fallbackElectronVer = raw;
        } catch {}
      }
    }
  }

  if (!installedVersion && fallbackElectronVer) {
    installedVersion = fallbackElectronVer;
    source = 'electron-version-file';
  }

  const domHealthRaw = liveDomSignals?.domHealth;
  const missingAnchors = Array.isArray(domHealthRaw?.missingAnchors) ? domHealthRaw.missingAnchors : [];
  const domChecked = Boolean(domHealthRaw && typeof domHealthRaw === 'object');
  const domOk = !domChecked || missingAnchors.length === 0;

  const targetTestedVersion = source === 'electron-version-file' ? TESTED_ELECTRON_VERSION : TESTED_OFFICIAL_VERSION;
  const rawPrev = String(lastSeenVersion || '').trim();
  const curMajor = Number.parseInt(installedVersion.split('.')[0], 10) || 0;
  const prevMajor = Number.parseInt(rawPrev.split('.')[0], 10) || 0;
  const isLegacyElectronPrev = Boolean(
    source !== 'electron-version-file' && installedVersion && rawPrev && prevMajor >= 30 && curMajor > 0 && curMajor < 10
  );
  const prev = isLegacyElectronPrev ? '' : rawPrev;
  const changedSinceLastRun = Boolean(installedVersion && prev && installedVersion !== prev);
  const newerThanTested = Boolean(installedVersion && compareLooseVersion(installedVersion, targetTestedVersion) > 0);

  let status = 'unknown';
  let label = '未检测到官方安装版本';
  let detail = '未能自动读取 Antigravity 安装目录版本号，如官方大版本更新后出现界面异常，可使用下方「安全模式」或「一键卸载」快速恢复。';

  if (!domOk) {
    status = 'dom-changed';
    label = `⚠ 官方界面结构变化${installedVersion ? ` (v${installedVersion})` : ''}`;
    detail = `实时页面自检发现核心锚点缺失（${missingAnchors.join(', ')}），可能因官方版本升级导致，建议开启「安全模式」或等待 AGY Beautify 适配更新。`;
  } else if (newerThanTested || changedSinceLastRun) {
    status = 'updated';
    label = `⚡ 检测到官方新版 v${installedVersion}`;
    detail = changedSinceLastRun
      ? `Antigravity 官方客户端刚从 v${prev} 升级至 v${installedVersion}（当前插件已验证至 v${targetTestedVersion}）。如发现样式/汉化异常，可一键静音或卸载。`
      : `当前 Antigravity 官方版本为 v${installedVersion}，高于本插件最后验证版本 v${targetTestedVersion}。目前页面核心锚点检测正常，如遇异常可一键进入安全模式或卸载。`;
  } else if (installedVersion) {
    status = 'verified';
    label = `✓ 官方版本已适配 (v${installedVersion})`;
    detail = `当前 Antigravity 官方客户端 v${installedVersion} 与本插件完全适配${domChecked ? '，页面 DOM 核心锚点自检全部通过' : ''}。`;
  }

  return {
    installedVersion,
    testedVersion: targetTestedVersion,
    previousVersion: prev,
    source,
    changedSinceLastRun,
    newerThanTested,
    domHealth: {
      checked: domChecked,
      ok: domOk,
      missingAnchors,
    },
    status,
    label,
    detail,
  };
}

const CODE_EXTS = new Set(['.mjs', '.js', '.cjs', '.ts', '.css', '.html', '.json']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', 'assets', 'docs', 'tests', 'test']);
const MAX_FILES_PER_PLUGIN = 32;
const MAX_BYTES_PER_FILE = 96 * 1024;

const MODULE_BY_ID = new Map(MODULES_CATALOG.map(m => [m.id, m]));

function safeReadText(filePath, maxBytes = MAX_BYTES_PER_FILE) {
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return '';
    const buf = readFileSync(filePath);
    return buf.subarray(0, Math.min(buf.length, maxBytes)).toString('utf8');
  } catch {
    return '';
  }
}

function safeReadJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function collectPluginFiles(pluginDir) {
  const results = [];
  const walk = (dir, depth) => {
    if (results.length >= MAX_FILES_PER_PLUGIN || depth > 4) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); }
    catch { return; }
    for (const ent of entries) {
      if (results.length >= MAX_FILES_PER_PLUGIN) break;
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name)) continue;
        // Skip skills directory (markdown docs cause false-positive keyword matches)
        if (depth === 0 && ent.name === 'skills') continue;
        walk(join(dir, ent.name), depth + 1);
      } else if (ent.isFile()) {
        const ext = extname(ent.name).toLowerCase();
        if (!CODE_EXTS.has(ext)) continue;
        if (/\.test\.(mjs|js|ts)$/i.test(ent.name)) continue;
        const full = join(dir, ent.name);
        const rel = relative(pluginDir, full).replace(/\\/g, '/');
        // Prioritize sidecars, hooks, and manifest/root scripts
        if (depth === 0 && ent.name !== 'plugin.json' && ent.name !== 'hooks.json' && ext === '.json') continue;
        results.push({ full, rel, name: ent.name.toLowerCase(), ext });
      }
    }
  };
  walk(pluginDir, 0);
  return results;
}

function isPluginEnabledInConfig(configJson, dirName, manifestName) {
  const map = configJson?.plugins;
  if (!map || typeof map !== 'object') return true;
  const entry = map[dirName] || (manifestName ? map[manifestName] : null);
  if (entry && entry.enabled === false) return false;
  return true;
}

function analyzeInstalledPlugin(pluginDir, dirName, configJson) {
  const manifest = safeReadJson(join(pluginDir, 'plugin.json')) || {};
  const id = String(manifest.name || dirName).trim() || dirName;
  const displayName = String(manifest.displayName || manifest.name || dirName).trim();
  const version = String(manifest.version || '').trim();
  const description = String(manifest.description || '').trim();
  const enabled = isPluginEnabledInConfig(configJson, dirName, manifest.name);
  const sidecarsDir = join(pluginDir, 'sidecars');
  const hasSidecar = existsSync(sidecarsDir);

  const files = collectPluginFiles(pluginDir);
  const fileNames = files.map(f => f.rel.toLowerCase());
  const sidecarFiles = files.filter(
    f => f.ext !== '.html'
      && (f.rel.startsWith('sidecars/') || f.rel.startsWith('hooks/') || f.ext === '.mjs' || f.ext === '.js' || f.ext === '.css'),
  );

  let usesCdp = false;
  let injectsPageDom = false;
  const codeChunks = [];
  for (const f of sidecarFiles) {
    if (f.name === 'plugin.json' || f.name === 'sidecar.json') continue;
    const text = safeReadText(f.full);
    if (!text) continue;
    const cleanText = stripCodeComments(text);
    codeChunks.push({ rel: f.rel, name: f.name, text, cleanText });
    if (/DevToolsActivePort|webSocketDebuggerUrl|Runtime\.evaluate|Runtime\.addBinding|Page\.getFrameTree|\/json\/list/.test(text)) {
      usesCdp = true;
    }
    if (/data-testid=["'](?:composer|conversation-view|model-selector|sidebar-split)["']|\.agy-shell\b|\.agy-inset-shell\b|setTitleBarOverlay|workbench\.desktop\.main|app\.asar/i.test(cleanText)) {
      injectsPageDom = true;
    }
  }

  const metaBlob = `${dirName} ${id} ${displayName} ${description}`.toLowerCase();
  const explicitUiPlugin = /(beautif|wallpaper|liquid.?glass|agy.?theme|agy.?capsule|agy.?reveal|antigravity.?hans|agy.?zh|antigravity.?proxy|no.?tun|effort.?bar|model.?picker|auto.?compact|office.?preview|汉化|美化|壁纸|右键定位|免\s*tun)/i.test(metaBlob);
  const uiCapable = usesCdp || injectsPageDom || explicitUiPlugin;

  const findEvidence = (re, max = 3) => {
    const hits = [];
    for (const c of codeChunks) {
      if (re.test(c.cleanText)) {
        hits.push(c.rel);
        if (hits.length >= max) break;
      }
    }
    return hits;
  };

  const detected = [];

  if (uiCapable) {
    // 1. Appearance / Theme / Glass / Wallpaper
    const themeFileHits = (usesCdp || injectsPageDom)
      ? fileNames.filter(f => /(motion_themes|theme|wallpaper|glass|beautif|skin)\.(mjs|js|css)$/.test(f))
      : [];
    const themeCodeHits = findEvidence(/motion_themes|setTitleBarOverlay|wallpaperId|liquid.?glass|backdrop-filter[\s\S]{0,400}(\.agy-shell|--background|conversation-view)|(\.agy-shell|--background)[\s\S]{0,400}backdrop-filter/i);
    const themeMeta = /(beautif|wallpaper|liquid.?glass|motion.?theme|皮肤|主题美化|壁纸|液态玻璃|毛玻璃)/i.test(metaBlob);
    if (themeFileHits.length || themeCodeHits.length || themeMeta) {
      detected.push({
        moduleId: 'appearance',
        severity: 'high',
        reason: `该插件会修改 Antigravity 主题配色、背景/壁纸或玻璃动效，与本插件「液态玻璃与壁纸美化」会争夺全局 CSS 变量与标题栏样式`,
        evidence: [
          ...(usesCdp ? ['CDP 页面注入'] : []),
          ...themeFileHits.slice(0, 2),
          ...themeCodeHits.filter(x => !themeFileHits.includes(x)).slice(0, 2),
          ...(themeMeta && !themeFileHits.length && !themeCodeHits.length ? ['插件清单声明主题/美化功能'] : []),
        ],
      });
    }

    // 2. Chinese Localization
    const zhCodeHits = findEvidence(/(SHOW_TEXT|TreeWalker)[\s\S]{0,600}(['"](?:New Chat|Settings|Conversation)['"]\s*:|(?:nodeValue|textContent)\s*=[\s\S]{0,200}(?:汉化|新对话|设置))|antigravity[-_]?hans|zh[-_]?cn[-_]?dict|i18n[-_]?dict/i);
    const zhMeta = /(antigravity[-_ ]?hans|agy[-_ ]?(zh|i18n)|汉化|中文化|chinese.*(localiz|ui|translation))/i.test(metaBlob);
    if (zhCodeHits.length || zhMeta) {
      detected.push({
        moduleId: 'chinese',
        severity: 'high',
        reason: `该插件也会对 Antigravity 界面文本执行中文替换，同时开启可能引发文本节点死循环抖动或翻译错乱`,
        evidence: [
          ...(usesCdp ? ['CDP DOM 文本注入'] : []),
          ...zhCodeHits.slice(0, 2),
          ...(zhMeta ? ['插件声明界面汉化功能'] : []),
        ],
      });
    }

    // 3. Gemini Model Picker & Effort Slider
    const mpFileHits = fileNames.filter(f => /(model[-_]?picker|effort[-_]?bar|effort[-_]?upstream|effort[-_]?slider)\.(mjs|js)$/.test(f));
    const mpCodeHits = findEvidence(/model[-_]?picker|effort[-_]?bar|effort[-_]?upstream|data-testid=["']model-selector["'][\s\S]{0,300}(pointerdown|click)/i);
    const mpMeta = /(model.?picker|effort.?bar|effort.?slider|推理滑条|星尘滑条)/i.test(metaBlob);
    if (mpFileHits.length || mpCodeHits.length || mpMeta) {
      detected.push({
        moduleId: 'modelPicker',
        severity: 'high',
        reason: `该插件同样接管模型选择器或推理深度滑条，同时启用会导致点击模型按钮时弹窗重叠或拦截失效`,
        evidence: [
          ...(usesCdp ? ['CDP 事件拦截'] : []),
          ...mpFileHits.slice(0, 2),
          ...mpCodeHits.filter(x => !mpFileHits.includes(x)).slice(0, 2),
        ],
      });
    }

    // 4. Context Capsule (bottom composer pill)
    const capFileHits = fileNames.filter(f => /(deck[-_]?injector|agy[-_]?capsule|context[-_]?capsule|turn[-_]?ui)\.(mjs|js)$/.test(f));
    const capCodeHits = findEvidence(/agy[-_]?capsule|deck[-_]?injector|data-testid=["']composer["'][\s\S]{0,300}(capsule|contextPct|context[-_]?window)/i);
    const capMeta = /(agy[-_]?capsule|context.?capsule|底栏胶囊)/i.test(metaBlob);
    if (capFileHits.length || capCodeHits.length || capMeta) {
      detected.push({
        moduleId: 'contextCapsule',
        severity: capMeta || capFileHits.length ? 'high' : 'medium',
        reason: `该插件会在输入框底栏注入上下文/状态胶囊，与本插件底栏快捷胶囊位置重叠`,
        evidence: [
          ...(usesCdp ? ['CDP 底栏注入'] : []),
          ...capFileHits.slice(0, 2),
          ...capCodeHits.filter(x => !capFileHits.includes(x)).slice(0, 2),
        ],
      });
    }

    // 5. Sidebar Dock (bottom-left quota / status card)
    const dockCodeHits = findEvidence(/(sidebar[-_]?ui|sidebar[-_]?dock|quota[-_]?card)[\s\S]{0,400}(quota|resetTime|remainingFraction)/i);
    const dockFileHits = fileNames.filter(f => /sidebar[-_]?ui\.(mjs|js)$/.test(f));
    if ((usesCdp || injectsPageDom) && (dockCodeHits.length || dockFileHits.length)) {
      detected.push({
        moduleId: 'sidebarDock',
        severity: 'medium',
        reason: `该插件在左侧边栏区域也渲染了配额或状态卡片，同时启用可能造成左下角区域拥挤或信息重复`,
        evidence: [...dockFileHits.slice(0, 2), ...dockCodeHits.filter(x => !dockFileHits.includes(x)).slice(0, 2)],
      });
    }

    // 6. Sidebar Monitor (usage dashboard)
    const monFileHits = fileNames.filter(f => /(usage[-_]?ui|usage[-_]?dashboard|token[-_]?meter)\.(mjs|js)$/.test(f));
    const monCodeHits = findEvidence(/usage[-_]?ui|token[-_]?meter|data-testid=["'](?:sidebar-split|settings-button)["'][\s\S]{0,400}监控台|监控台[\s\S]{0,250}(?:token|cost|usage|用量)/i);
    if ((usesCdp || injectsPageDom) && (monFileHits.length || monCodeHits.length)) {
      detected.push({
        moduleId: 'sidebarMonitor',
        severity: 'medium',
        reason: `该插件也提供侧边栏用量监控面板，功能重叠；如只需保留其一，可按需禁用本插件监控台入口`,
        evidence: [...monFileHits.slice(0, 2), ...monCodeHits.filter(x => !monFileHits.includes(x)).slice(0, 2)],
      });
    }

    // 7. Context Compact (/compact automation)
    const cmpCodeHits = findEvidence(/(?:auto[-_]?compact[\s\S]{0,250}(?:\/compact|threshold|triggerCompact|dispatchEvent))|\/compact[\s\S]{0,250}(?:dispatchEvent|contenteditable|textarea|triggerCompact)/i);
    const cmpMeta = /(auto.?compact|自动压缩)/i.test(metaBlob);
    if (cmpCodeHits.length || cmpMeta) {
      detected.push({
        moduleId: 'contextCompact',
        severity: 'high',
        reason: `该插件同样包含自动 /compact 压缩逻辑，同时开启可能在超过阈值时连续触发两次上下文压缩`,
        evidence: [...cmpCodeHits.slice(0, 2), ...(cmpMeta ? ['插件声明自动压缩功能'] : [])],
      });
    }

    // 8. Right-Click Reveal File
    const revFileHits = fileNames.filter(f => /reveal[-_]?(bridge|file|injector)\.(mjs|js)$/.test(f));
    const revCodeHits = findEvidence(/addEventListener\(\s*['"]contextmenu['"][\s\S]{0,800}(reveal|explorer|open\s+-R|ShowItems|文件夹)|revealInFileManager|reveal_bridge/i);
    const revMeta = /(agy[-_]?reveal[-_]?file|reveal[-_ ]?file|文件右键定位)/i.test(metaBlob);
    if (revFileHits.length || revCodeHits.length || revMeta) {
      detected.push({
        moduleId: 'revealFile',
        severity: 'high',
        reason: `该插件在捕获阶段监听了文件右键菜单（打开所在文件夹），同时开启会弹出双份右键菜单或互相拦截`,
        evidence: [
          ...(usesCdp ? ['CDP contextmenu 捕获'] : []),
          ...revFileHits.slice(0, 2),
          ...revCodeHits.filter(x => !revFileHits.includes(x)).slice(0, 2),
        ],
      });
    }

    // 9. Office Document Preview
    const offFileHits = fileNames.filter(f => /(office|docx|xlsx|pptx)[-_]?preview\.(mjs|js)$/.test(f));
    const offCodeHits = findEvidence(/office[-_]?preview|word\/document\.xml[\s\S]{0,300}side[-_]?panel/i);
    const offMeta = /(office.?preview|docx.?preview|excel.?preview)/i.test(metaBlob);
    if (offFileHits.length || offCodeHits.length || offMeta) {
      detected.push({
        moduleId: 'officePreview',
        severity: 'high',
        reason: `该插件也会接管侧边栏 Office 文档预览，同时开启会导致预览容器重复覆盖`,
        evidence: [...offFileHits.slice(0, 2), ...offCodeHits.slice(0, 2)],
      });
    }

    // 10. Live Thought Chain
    const thCodeHits = findEvidence(/thought[-_]?stream|reasoning[-_]?overlay|worked-for-collapsible[\s\S]{0,300}appendChild/i);
    if ((usesCdp || injectsPageDom) && thCodeHits.length) {
      detected.push({
        moduleId: 'liveThought',
        severity: 'medium',
        reason: `该插件也会在回复流中注入思维链或步骤状态卡片，可能出现重复提示条`,
        evidence: thCodeHits.slice(0, 2),
      });
    }
  }

  // 11. No-TUN Proxy Bridge (can be non-CDP plugin or proxy helper!)
  const pxFileHits = fileNames.filter(f => /(proxy[-_]?bridge|dll[-_]?proxy|no[-_]?tun)\.(mjs|js)$/i.test(f));
  const pxMeta = /(antigravity[-_ ]?proxy|no[-_ ]?tun|免\s*tun)/i.test(metaBlob);
  if (pxFileHits.length || pxMeta) {
    detected.push({
      moduleId: 'noTunProxy',
      severity: 'high',
      reason: `该插件同样管理 Antigravity 代理启动方式或环境变量，同时启用可能导致快捷方式与代理配置互相覆盖`,
      evidence: [...pxFileHits.slice(0, 2), ...(pxMeta ? ['插件声明免 TUN / 代理管理功能'] : [])],
    });
  }

  return {
    id,
    dirName,
    displayName,
    version,
    description: description.slice(0, 140),
    enabled,
    hasSidecar,
    usesCdp,
    uiCapable,
    detected,
  };
}

function scanEnvironmentProxyDlls(antigravityInstallDir, { env = process.env, platform = process.platform } = {}) {
  const findings = [];
  let dir = antigravityInstallDir;
  if (!dir) {
    try {
      const exe = resolveAntigravityExecutable();
      if (exe) dir = dirname(exe);
    } catch {}
  }
  if (dir && existsSync(dir)) {
    for (const dll of ['version.dll', 'winhttp.dll']) {
      const p = join(dir, dll);
      if (existsSync(p)) {
        findings.push({
          sourceType: 'environment',
          sourceId: `dll:${dll}`,
          sourceName: `外部代理 DLL (${dll})`,
          sourceVersion: '',
          sourceEnabled: true,
          moduleId: 'noTunProxy',
          severity: 'high',
          reason: `在 Antigravity 安装目录检测到外部代理劫持文件 ${dll}（如 antigravity-proxy），与本插件「免 TUN 代理助手」可能产生代理链路重复或端口冲突`,
          evidence: [`安装目录存在 ${dll}`],
        });
      }
    }
    if (platform === 'darwin') {
      for (const lib of ['libantigravity_proxy.dylib', 'libproxy.dylib']) {
        const cands = [join(dir, lib), join(dirname(dir), 'Frameworks', lib)];
        if (cands.some(p => existsSync(p))) {
          findings.push({
            sourceType: 'environment',
            sourceId: `dylib:${lib}`,
            sourceName: `外部代理动态库 (${lib})`,
            sourceVersion: '',
            sourceEnabled: true,
            moduleId: 'noTunProxy',
            severity: 'high',
            reason: `在 macOS Antigravity.app 内部检测到外部代理注入动态库 ${lib}，与本插件「免 TUN 代理助手」可能发生链路冲突`,
            evidence: [`App 包内存在 ${lib}`],
          });
        }
      }
    }
  }

  // macOS DYLD_INSERT_LIBRARIES proxy hook detection
  const dyld = String(env?.DYLD_INSERT_LIBRARIES || '').trim();
  if (dyld && /(proxy|proxychains|antigravity[-_]?proxy|clash|v2ray|tun)/i.test(dyld)) {
    findings.push({
      sourceType: 'environment',
      sourceId: 'env:dyld-proxy',
      sourceName: '外部 macOS DYLD 代理注入',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'noTunProxy',
      severity: 'high',
      reason: '检测到进程启用了 DYLD_INSERT_LIBRARIES 代理注入，与本插件「免 TUN 代理助手」可能产生双重代理冲突',
      evidence: [`DYLD_INSERT_LIBRARIES=${basename(dyld.split(':')[0])}`],
    });
  }

  // Linux LD_PRELOAD proxy hook detection (e.g. proxychains / libantigravity_proxy.so)
  const ldPreload = String(env?.LD_PRELOAD || '').trim();
  if (ldPreload && /(proxychains|proxy|tsocks|antigravity[-_]?proxy)/i.test(ldPreload)) {
    findings.push({
      sourceType: 'environment',
      sourceId: 'env:ld-preload-proxy',
      sourceName: '外部 Linux LD_PRELOAD 代理注入',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'noTunProxy',
      severity: 'high',
      reason: '检测到进程启用了 LD_PRELOAD 代理劫持库（如 proxychains），与本插件「免 TUN 代理助手」可能产生双重代理冲突',
      evidence: [`LD_PRELOAD=${basename(ldPreload.split(/[:\s]/)[0])}`],
    });
  }

  return findings;
}

function normalizeLiveDomSignals(liveDomSignals) {
  const out = [];
  if (!liveDomSignals || typeof liveDomSignals !== 'object') return out;

  const foreignStyles = Array.isArray(liveDomSignals.foreignThemeStyles) ? liveDomSignals.foreignThemeStyles : [];
  if (foreignStyles.length > 0) {
    out.push({
      sourceType: 'live-dom',
      sourceId: 'dom:foreign-theme-style',
      sourceName: '页面外部主题/美化样式注入',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'appearance',
      cleanupTarget: 'theme',
      severity: 'high',
      reason: `实时页面探针检测到其他插件或自定义样式注入了全局主题/壁纸/毛玻璃 CSS，与本插件「外观美化」模块可能互相覆盖导致样式异常`,
      evidence: foreignStyles.slice(0, 3).map(s => `外部样式: ${String(s).slice(0, 48)}`),
    });
  }

  const foreignGlobals = Array.isArray(liveDomSignals.foreignGlobals) ? liveDomSignals.foreignGlobals : [];
  const foreignNodes = Array.isArray(liveDomSignals.foreignWidgets) ? liveDomSignals.foreignWidgets : [];
  const combinedDom = [...foreignGlobals, ...foreignNodes].map(x => String(x || ''));

  const revealRe = /^(?:#)?(?:__)?(?:agy|antigravity)[-_]?reveal/i;
  const revealDom = combinedDom.filter(x => revealRe.test(x));
  if (revealDom.length > 0) {
    out.push({
      sourceType: 'live-dom',
      sourceId: 'dom:foreign-reveal',
      sourceName: '页面外部文件右键定位运行时',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'revealFile',
      cleanupTarget: 'reveal',
      severity: 'high',
      reason: `实时页面检测到已挂载其他右键定位插件运行时，与本插件「文件右键定位」同时开启会触发重复右键菜单`,
      evidence: revealDom.slice(0, 3),
    });
  }

  const capsuleRe = /^(?:#)?(?:__)?(?:agy|antigravity)[-_]?(?:context[-_]?)?capsule/i;
  const capsuleDom = combinedDom.filter(x => capsuleRe.test(x));
  if (capsuleDom.length > 0) {
    out.push({
      sourceType: 'live-dom',
      sourceId: 'dom:foreign-capsule',
      sourceName: '页面外部底栏胶囊组件',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'contextCapsule',
      cleanupTarget: 'capsule',
      severity: 'high',
      reason: `实时页面检测到其他插件已注入底栏胶囊组件，与本插件「底栏快捷胶囊」可能位置冲突`,
      evidence: capsuleDom.slice(0, 3),
    });
  }

  const effortRe = /^(?:#)?(?:__)?(?:agy|antigravity)[-_]?(?:effort|model[-_]?picker|picker)/i;
  const effortDom = combinedDom.filter(x => effortRe.test(x));
  if (effortDom.length > 0) {
    out.push({
      sourceType: 'live-dom',
      sourceId: 'dom:foreign-model-picker',
      sourceName: '页面外部模型/推理滑条组件',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'modelPicker',
      cleanupTarget: 'effort',
      severity: 'high',
      reason: `实时页面检测到其他模型/推理滑条注入节点，与本插件「Gemini 星尘模型滑条」会产生交互冲突`,
      evidence: effortDom.slice(0, 3),
    });
  }

  const hansRe = /^(?:#)?(?:__)?(?:agy|antigravity)[-_]?(?:hans|i18n|zh[-_]?cn)/i;
  const hansDom = combinedDom.filter(x => hansRe.test(x));
  if (hansDom.length > 0) {
    out.push({
      sourceType: 'live-dom',
      sourceId: 'dom:foreign-i18n',
      sourceName: '页面外部汉化注入器',
      sourceVersion: '',
      sourceEnabled: true,
      moduleId: 'chinese',
      cleanupTarget: 'i18n',
      severity: 'high',
      reason: `实时页面检测到其他界面汉化运行时，与本插件「全界面自动汉化」同时启用可能反复覆写文本节点`,
      evidence: hansDom.slice(0, 3),
    });
  }

  return out;
}

export function scanPluginConflicts({
  pluginsDir = join(homedir(), '.gemini', 'config', 'plugins'),
  configPath = join(homedir(), '.gemini', 'config', 'config.json'),
  selfPluginId = 'agy-beautify',
  settings = {},
  liveDomSignals = null,
  antigravityInstallDir = '',
  skipEnvDllScan = false,
  env = process.env,
  platform = process.platform,
} = {}) {
  const configJson = existsSync(configPath) ? safeReadJson(configPath) : null;
  const plugins = [];
  const rawConflicts = [];

  if (existsSync(pluginsDir)) {
    let entries = [];
    try { entries = readdirSync(pluginsDir, { withFileTypes: true }); }
    catch { entries = []; }

    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name === selfPluginId || ent.name.startsWith('.')) continue;
      const pDir = join(pluginsDir, ent.name);
      const info = analyzeInstalledPlugin(pDir, ent.name, configJson);
      if (info.id === selfPluginId) continue;

      const capIds = [...new Set(info.detected.map(d => d.moduleId))];
      let activeForPlugin = 0;

      for (const hit of info.detected) {
        const mod = MODULE_BY_ID.get(hit.moduleId);
        if (!mod) continue;
        const moduleEnabled = settings[mod.settingKey] !== false;
        const active = info.enabled && moduleEnabled;
        if (active) activeForPlugin++;
        rawConflicts.push({
          id: `${mod.id}::plugin:${info.id}`,
          moduleId: mod.id,
          moduleName: mod.name,
          moduleShortName: mod.shortName,
          moduleIcon: mod.icon,
          settingKey: mod.settingKey,
          moduleEnabled,
          sourceType: 'plugin',
          sourceId: info.id,
          sourceName: info.displayName,
          sourceVersion: info.version,
          sourceEnabled: info.enabled,
          severity: hit.severity,
          active,
          avoided: info.enabled && !moduleEnabled,
          reason: hit.reason,
          evidence: hit.evidence.length ? hit.evidence : ['功能特征匹配'],
          recommendation: info.enabled
            ? `建议禁用本插件「${mod.shortName}」模块，或在 Antigravity 插件管理中停用「${info.displayName}」`
            : `「${info.displayName}」当前已停用，暂无冲突；若日后重新启用该插件，建议关闭本插件「${mod.shortName}」模块`,
        });
      }

      plugins.push({
        id: info.id,
        dirName: info.dirName,
        displayName: info.displayName,
        version: info.version,
        description: info.description,
        enabled: info.enabled,
        hasSidecar: info.hasSidecar,
        usesCdp: info.usesCdp,
        uiCapable: info.uiCapable,
        detectedCapabilities: capIds,
        conflictCount: info.detected.length,
        activeConflictCount: activeForPlugin,
      });
    }
  }

  // Merge Antigravity install dir DLL/dylib & DYLD/LD_PRELOAD proxy findings
  if (!skipEnvDllScan) {
    for (const envHit of scanEnvironmentProxyDlls(antigravityInstallDir, { env, platform })) {
      const mod = MODULE_BY_ID.get(envHit.moduleId);
      if (!mod) continue;
      const moduleEnabled = settings[mod.settingKey] !== false;
      rawConflicts.push({
        id: `${mod.id}::${envHit.sourceId}`,
        moduleId: mod.id,
        moduleName: mod.name,
        moduleShortName: mod.shortName,
        moduleIcon: mod.icon,
        settingKey: mod.settingKey,
        moduleEnabled,
        sourceType: envHit.sourceType,
        sourceId: envHit.sourceId,
        sourceName: envHit.sourceName,
        sourceVersion: '',
        sourceEnabled: true,
        severity: envHit.severity,
        active: moduleEnabled,
        avoided: !moduleEnabled,
        reason: envHit.reason,
        evidence: envHit.evidence,
        recommendation: `检测到已有底层 DLL 代理，建议禁用本插件「${mod.shortName}」模块，或卸载该代理 DLL 后再使用本插件免 TUN`,
      });
    }
  }

  // Merge Live DOM Probe findings (only add if no active installed plugin already reported the exact same module!)
  const activePluginModules = new Set(
    rawConflicts.filter(c => c.sourceType === 'plugin' && c.sourceEnabled).map(c => c.moduleId),
  );
  const disabledPluginModules = new Set(
    rawConflicts.filter(c => c.sourceType === 'plugin' && !c.sourceEnabled).map(c => c.moduleId),
  );
  for (const domHit of normalizeLiveDomSignals(liveDomSignals)) {
    if (activePluginModules.has(domHit.moduleId)) continue;
    const mod = MODULE_BY_ID.get(domHit.moduleId);
    if (!mod) continue;
    const moduleEnabled = settings[mod.settingKey] !== false;
    const hasPluginRuntimeSig = domHit.cleanupTarget !== 'theme'
      || (domHit.evidence || []).some(e => /(agy-|antigravity-|capsule)/i.test(String(e)));
    const isOrphanResidue = disabledPluginModules.has(domHit.moduleId) || hasPluginRuntimeSig;
    rawConflicts.push({
      id: `${mod.id}::${domHit.sourceId}`,
      moduleId: mod.id,
      moduleName: mod.name,
      moduleShortName: mod.shortName,
      moduleIcon: mod.icon,
      settingKey: mod.settingKey,
      moduleEnabled,
      sourceType: 'live-dom',
      sourceId: domHit.sourceId,
      sourceName: isOrphanResidue ? `${domHit.sourceName}（已移除/停用残留）` : domHit.sourceName,
      sourceVersion: '',
      sourceEnabled: true,
      severity: domHit.severity,
      active: moduleEnabled,
      avoided: !moduleEnabled,
      isOrphanResidue,
      canCleanupResidue: Boolean(domHit.cleanupTarget),
      cleanupTarget: domHit.cleanupTarget || '',
      reason: isOrphanResidue
        ? `原冲突插件已卸载或停用，但当前 Antigravity 窗口尚未重载，其页面运行时与 DOM 节点仍残留在内存中；点击「一键清理残留」可立即释放（或按 Ctrl+R / ⌘R 重载窗口），无需禁用「${mod.shortName}」。`
        : domHit.reason,
      evidence: domHit.evidence,
      recommendation: isOrphanResidue
        ? `点击「一键清理残留」立即释放旧插件残留，或重载 Antigravity 窗口`
        : `建议关闭本插件「${mod.shortName}」模块以避免页面实时样式或脚本冲突`,
    });
  }

  // Sort: active high -> active medium -> avoided -> inactive (disabled external plugin)
  const sevRank = { high: 0, medium: 1, low: 2 };
  rawConflicts.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.sourceEnabled !== b.sourceEnabled) return a.sourceEnabled ? -1 : 1;
    if (sevRank[a.severity] !== sevRank[b.severity]) return sevRank[a.severity] - sevRank[b.severity];
    return a.moduleId.localeCompare(b.moduleId);
  });

  const byModule = {};
  for (const mod of MODULES_CATALOG) byModule[mod.id] = [];
  for (const c of rawConflicts) {
    if (!byModule[c.moduleId]) byModule[c.moduleId] = [];
    byModule[c.moduleId].push(c);
  }

  const activeConflicts = rawConflicts.filter(c => c.active);
  const activeHighConflicts = activeConflicts.filter(c => c.severity === 'high');
  const avoidedCount = rawConflicts.filter(c => c.avoided).length;
  const inactiveConflicts = rawConflicts.length - activeConflicts.length;

  const recommendedDisablePatch = {};
  for (const c of activeConflicts) {
    if (c.severity === 'high' || c.severity === 'medium') {
      recommendedDisablePatch[c.settingKey] = false;
    }
  }

  const status = activeHighConflicts.length > 0
    ? 'conflict'
    : activeConflicts.length > 0
      ? 'warn'
      : avoidedCount > 0
        ? 'avoided'
        : 'clean';

  plugins.sort((a, b) => {
    if (a.activeConflictCount !== b.activeConflictCount) return b.activeConflictCount - a.activeConflictCount;
    if (a.conflictCount !== b.conflictCount) return b.conflictCount - a.conflictCount;
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });

  const officialStatus = detectOfficialAntigravityVersion({
    antigravityInstallDir,
    lastSeenVersion: settings?.lastSeenOfficialVersion || '',
    liveDomSignals,
  });

  return {
    scannedAt: Date.now(),
    officialStatus,
    summary: {
      scannedPlugins: plugins.length,
      enabledPlugins: plugins.filter(p => p.enabled).length,
      uiInjectingPlugins: plugins.filter(p => p.uiCapable).length,
      totalConflicts: rawConflicts.length,
      activeConflicts: activeConflicts.length,
      activeHighConflicts: activeHighConflicts.length,
      inactiveConflicts,
      avoidedCount,
      status,
      hasLiveDomProbe: Boolean(liveDomSignals),
    },
    conflicts: rawConflicts,
    byModule,
    plugins,
    recommendedDisablePatch,
  };
}
