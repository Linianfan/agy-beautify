<div align="center">
  <img src="assets/logo.svg" width="76" height="76" alt="AGY Beautify Logo" />
  <h1>AGY Beautify</h1>
  <p><strong>Modular Liquid Glass Theme, Plugin Conflict Detector, Cross-Platform No-TUN/CLI Proxy & Token/TTFT Monitor for Google Antigravity 2.0</strong></p>
  <p>
    <a href="README.md">简体中文</a> ·
    <a href="README_EN.md">English</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Antigravity-2.0%2B-6366f1?style=flat-square" alt="Antigravity 2.0+" />
    <img src="https://img.shields.io/badge/Version-2.3.3-10b981?style=flat-square" alt="Version 2.3.3" />
    <img src="https://img.shields.io/badge/Platform-Win%20%7C%20macOS%20%7C%20Linux-0ea5e9?style=flat-square" alt="Windows | macOS | Linux" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-38bdf8?style=flat-square" alt="Zero Dependencies" />
    <img src="https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square" alt="MIT License" />
  </p>
</div>

---

**AGY Beautify v2.3.3** is a zero-dependency, non-invasive, fully modular native plugin for **Google Antigravity 2.0** across **Windows, macOS, and Linux**. It never patches `app.asar` or client binaries, carries zero account-ban risk, and lets you enable or disable every single one of its **14 modules** with zero CSS/event residue.

## What's New in v2.3.3 (Electron ASAR Lock Fix #19, Official English UI #18, Layered UI & Narrow-Pane Popovers #15, No-TUN Fallback & Codex 6.3)

- **🔒 Windows Electron `.asar` Handle-Lock Fix (Fixes #19)**:
  - Adds zero-dependency `raw_fs.mjs` (`original-fs` + `withNoAsar` + startup `disableElectronAsar()` across Sidecar/MCP/Hook entrypoints) so inspecting external apps' `app.asar` under `ELECTRON_RUN_AS_NODE=1` never leaves persistent OS file locks that break external updaters such as DeepSeek Harness (`MoveFileExW / Win32 Error 5`).
- **🌐 Official Plugin UI Language Switch (`auto / zh-CN / en`, Fixes #18)**:
  - Adds `ui_i18n.mjs` and a `uiLanguage` toggle covering all 7 Sidecar tabs, Quick Studio popover, bottom-left Context/Quota dock, Token & Cost monitor, Live CoT card, and file context menu—letting international users keep the plugin UI cleanly in English across hot-updates even with `autoChinese` disabled.
- **✨ Layered UI Simplification & Narrow-Pane Popover Clamping (Fixes #15)**:
  - Reorganizes all 7 Sidecar tabs into clean L1 Essentials + L2/L3 `<details>` drawers, trimming noisy subtitles and redundant per-row capsules; adds right-pane collision detection, `ResizeObserver` dynamic repositioning, and compact narrow-column layout for composer popovers (DSH drawer, Quick Studio, Starlight picker).
- **🌐 No-TUN Default-OFF Fallback & Shortcut-Only CDP Repair**:
  - Since Antigravity 2.39+/2.40.0 natively respects Windows/OS system proxy settings, No-TUN now defaults to OFF for new setups and no longer auto-creates the Desktop `No-TUN` shortcut or first-run banner (preserving existing `noTunEnabled: true` configs); moves full No-TUN controls into a fallback drawer and adds **Fix Default Shortcut Only** + **Fix & Restart** buttons in Settings.
- **🧬 Codex Desktop App Auto-Discovery & GPT-6.3 Astra Models**:
  - Auto-discovers Windows Store (MSIX) and macOS Codex Desktop App `codex.exe` binaries plus live `~/.codex/models_cache.json` models, updates default presets to `GPT-6.3 Astra` / `GPT-6.2 Sol` / `GPT-6.2 Astra`, and prevents transient Codex WebSocket-fallback notices from marking completed turns as errors.
- **🛡️ Narrowed Conflict Detection & Custom Model-ID Regex Fix (Fixes #14)**:
  - Strips code comments, ignores `.html` sidecar UI files, and tightens Antigravity host selectors in `conflict_detector.mjs` to eliminate false positives on pure theme plugins; fixes the unescaped `/[\\s,;]+/` regex in `ui_script.mjs` so model IDs containing `s` are never split/truncated; expands native tests to **50 passing tests** (`node --test`).

## What's New in v2.3.2 (Antigravity v2.40.0 Adaptation + Frozen Context/Quota Dock Fix)

- **🚀 Full Adaptation for Official Antigravity v2.40.0**:
  - **Critical Fix**: Adapts to Antigravity `v2.40.0` serving the main hub window over **`http://127.0.0.1:<httpPort>`** instead of `https://127.0.0.1:<httpsPort>` (`createComposerOriginResolver` & `isSameLoopbackOrigin` now accept both `httpPort` and legacy `httpsPort`, fixing the `v2.40.0` `CDP list failed: HTTP 404` attach failure);
  - Bumps `TESTED_OFFICIAL_VERSION` to `2.40.0`, updates sidebar active-row selectors to match `[data-selected="true"]` (replacing the removed `.bg-onyx-selected` class across all skins and background-task detection), and updates the Starlight effort picker for `v2.40.0` `Extra`/`Max` and `modelId` suffixes;
  - Adds `v2.40.0` zh-CN localization strings for new side-panel viewers (`Virtual File Viewer`, `Artifact Viewer`, `Review Changes`) and model quota notices (`Covered by Banked Resets`, etc.).
- **🩹 Fixed Frozen Context/Quota Dock & Windows One-Click Restart Hanging**:
  - Fixes Windows **Repair Debug Port & Restart** / **No-TUN Restart** getting stuck without restarting because the spawned PowerShell script lived inside Antigravity's Job Object / process tree and was killed mid-restart; now spawns detached via `Win32_Process.Create` before terminating and relaunching Antigravity;
  - Fixes a freeze where `listPages()` stopped pushing `updateTelemetry` / `updateSettings` as soon as `DevToolsActivePort` was removed from disk (even with active WebSocket connections), by preserving live socket ports, persisting `cdp-port-cache.json`, and falling back to host listening-port discovery (`tasklist` + `netstat` on Windows, `lsof` on macOS).

## What's New in v2.3.1 (Hotfix: Side-Panel Word / Excel / PPT Preview under Auto-Chinese)

- **📄 Fixed Side-Panel Office Preview (Word / Excel / PowerPoint / CSV) Not Opening**:
  - Fixed a v2.3.0 regression where Auto-Chinese localization translated `aria-label="File Viewer"` to `"文件查看器"` and `aria-label="File path breadcrumbs"` to `"文件路径导航"` right before `syncOfficePreviews()` ran, causing `.docx` / `.xlsx` / `.pptx` / `.csv` files in the right-hand File Viewer to be silently skipped;
  - Updated `syncOfficePreviews()` and `resolveViewerFileUri()` to match both English and translated Chinese `aria-label`s, with resilient fallbacks via `origAttrMap`, generic `nav [data-uri]`, `[role="region"]`, and localized download button prefixes;
  - Added an automated regression guardrail test scanning all exact `[aria-label="..."]` selectors in `injector.mjs` against `i18n_dict.mjs` so future localization additions cannot silently break DOM hooks.

## What's New in v2.3.0 (3-Engine Multi-Backend Subagent + Visible IM Delivery & Full-Chat Screenshots + Deep i18n)

- **🤖 Multi-Backend External Subagent (3 Zero-Invasion Engines: DSH / Codex CLI / OpenAI-Compatible API)**:
  - **⚡ DeepSeek Harness CLI (`dsh`)**: Fixes Issue #12 — adds native official `deepseek-flash` & `deepseek-v4-pro` support (with automatic read-only `app.asar` discovery) plus custom `provider::model` input;
  - **🧬 Official OpenAI Codex CLI (`codex exec --json`)**: Integrates the user's local official Codex CLI without touching or forwarding OpenAI tokens; uses quote-free cross-platform CLI flags (`-a never` / `--sandbox` / `exec resume`), direct npm `codex.js` spawn on Windows to avoid `cmd.exe` quoting issues, and forwards No-TUN live proxy automatically;
  - **🔌 Generic OpenAI-Compatible API (Built-in Sandboxed Tool Loop)**: Supports both `/chat/completions` and `/responses` SSE streaming, `/models` discovery, 6 quick presets (DeepSeek, OpenAI, OpenRouter, SiliconFlow, local Ollama, LM Studio — local endpoints auto-detected as free/keyless), `0600` isolated secret storage + log redaction, workspace path confinement, and 120s anti-rate-limit circuit breaker;
  - **🔒 Strict Per-Conversation Toggle Isolation (Fixes #12)**: Adds cross-process lock `withStateFileLock`, strict `conversationId` binding, and atomic `pendingDraftOverride` claiming so multi-session switches never race or desync between Hook and Sidecar.
- **📱 Feishu & WeCom Remote Control Upgrades**:
  - **Visible User Bubbles (`--as-user`)**: Remote messages now deliver via official `agentapi send-message --as-user` so they appear directly as normal user messages inside the Antigravity conversation (with automatic fallback);
  - **📜 Full-Conversation Stitched Screenshots (`/shot full` / `长截图` / Card Button)**: Scrolls and stitches the entire conversation into a crisp long screenshot, with instant `<3s` Feishu card ACK + async image delivery.
- **🔤 Expanded Antigravity 2.37+ zh-CN Localization**:
  - Adds 180+ new strings for Antigravity 2.37+ panels (Marketplace shelves, Settings search/environment/danger zone, File Viewer, Queued Messages, account privacy), case-insensitive lookup, and split attribute walkers so `<input placeholder>` translates cleanly without touching chat prose or code blocks.
- **🔄 Prominent Check-for-Updates Button & Reliability Hardening**:
  - Surfaces a high-visibility version badge + one-click `Check for Updates` pill right in the floating HUD header and Sidecar header;
  - Hardens `StringDecoder('utf8')` across SSE & CLI streams (preventing split CJK characters), post-header stream abort/idle-timeout cleanup, turn-aligned HTTP warm-session history trimming, concurrency slot error recovery, and expands native tests to **41 passing tests** (`node --test`).

## What's New in v2.2.1 (Interactive Cards + Verified Completion Gate)

- **📱 Interactive Project & Conversation Cards (Feishu & WeCom)**:
  - Send **`项目`** (or `/projects` / `/p`) to browse workspace projects via **clickable interactive cards** (disambiguating shared folder basenames like `gemini/pipe` vs `Desktop/pipe`), expand project conversations, or click **「✨ New Conversation in Project」** to silently spin up a background session bound to that exact `projectId`;
  - Send **`对话`** (`/list`) for 1-tap background session pinning, plus 1-tap `Approve` / `Screenshot` / `Switch Project` / `Status` buttons on Feishu cards (while keeping full Markdown on WeCom long messages to avoid truncation);
  - **Zero-config numeric fallback**: Reply `1`–`9` within 3 minutes of any project/conversation card to select without needing `card.action.trigger` enabled.
- **✅ Fixed Premature Bot Completion Notifications**:
  - Introduces `evaluateTurnCompletion()` combining official `runState`, SQLite step stream, active background tasks (`<convId>/task-<idx>`, ignoring `IsDaemon: true` servers & future timers), mid-turn tool calls (`step_type=15`), running built-in child subagents (`ListConversations(parentConversationId)`), and external DSH subagents;
  - Adds **2-consecutive-idle debounce + 250ms WAL settle check**, automatic desktop-to-background handoff when a turn isn't truly idle yet, and silent cancellation filtering (`status=7`).
- **🛡️ Reliability & Safety Hardening**:
  - Eliminates a top-level `injector.mjs` TDZ crash (`api.readConversationId()` before `api` initialization);
  - Hardens approval-button detection against prose/plugin UI false positives and conversation-switch alerts;
  - Guards `/cancel`, `/approve`, and `/compact` against affecting the wrong desktop session when mobile is silently pinned elsewhere;
  - Expands native Node unit tests to **35 passing tests** (`node --test`).

## What's New in v2.2.0 (vs v2.1.0)

| Area | v2.1.0 | v2.2.0 |
| --- | --- | --- |
| **📱 Mobile QR Remote Control (Module #14)** | Desktop only | **New Feishu/Lark & WeCom Smart Robot Remote Bridge**: zero dependencies, zero public IP, zero developer console copy-paste — scan a QR code on your phone to auto-create and auto-pair your personal bot (`qr_svg.mjs` pure-JS ISO QR encoder + domestic direct HTTPS & RFC 6455 `DirectWebSocket`) |
| **🔇 True Silent Background Mode** | — | Powered by official Antigravity `agentapi send-message` & `ConversationService`: `/list` all conversations, `/use <index|keyword>` to **silently pin any conversation in the background without switching your desktop window**, `/new <prompt>` to start a background conversation silently, `/open` on demand, `/use auto` to follow desktop again; auto-pushes clean replies & 5h/weekly quota when done with pin-filtered anti-spam |
| **🤖 Simplified DSH Subagent UI** | Dense advanced controls | Streamlined both the Side Panel & bottom `🤖 DSH` drawer into **3 simple steps** (Switch → Model & Ping → 3 plain modes + 3 one-click prompt recipes), folding power-user settings into collapsible `<details>` |
| **Antigravity Compatibility & Tests** | Verified `2.36.0` · 29 tests | Verified on **Antigravity `2.37.0`**; expanded to **33 zero-dependency native Node unit tests** |

## What's New in v2.1.0

| Area | v2.0.1 | v2.1.0 |
| --- | --- | --- |
| **DIY Modules** | 12 independent modules | **13 independent modules**: adds **Module #13 — Embedded DeepSeek Harness CLI External Subagent Orchestrator (`dsh`)** |
| **External Subagent Orchestration** | Antigravity built-in subagents only | Adds `hooks.json` / `hooks/ext_subagent_hook.mjs`, `mcp_config.json` / `mcp/dsh_mcp_server.mjs`, `sidecars/beautify_hub/ext_subagent.mjs`, and chat-dock `🤖 DSH` drawer: Desktop bundled CLI direct spawn, 0x free model catalog, 4 role presets, true 2-way `async: true` parallelism, 140s safe sync return, soft-timeout auto-finalization, anti-false-positive guard checks, and live Main-vs-DSH attribution monitor |
| **Atmosphere Presets & Wallpapers** | Included Pixel Art & Minimal Frost | Curated to **6 high-polish presets**: adds **⚡ Cyberpunk Neon · Night City** (custom HD neon rain-city wallpaper `assets/wallpapers/cyberpunk-neon-city.jpg`) and **🌿 Organic Biophilic · Light**; removes Pixel Art & Minimal Frost with seamless legacy migration |
| **Typography Packs** | System default font only | Adds **8 theme font packs** (`auto` skin-matched, Native, Cyberpunk, Organic Biophilic, LXGW WenKai, Editorial Serif, Geek Mono, and sanitized Custom local font) |
| **Output Speed Telemetry (ref #8)** | Short tool-call steps & TTFT pulled speed down | Rewrites `computeDecodeSpeed()` to exclude TTFT, filter `<50 tok` / `<0.35s` bursts and `>800 tok/s` spikes, and compute output-weighted per-model decode `tok/s` & TTFT |
| **Linux Hardening (9 Fixes)** | Basic `.desktop` & env sync | Adds `loopback_fetch.mjs` (bypassing `HTTP_PROXY` + `NODE_USE_ENV_PROXY=1` & Undici `BAD_PORTS`), `/proc` CDP port discovery, AppImage/Flatpak/AUR/`/opt/google/antigravity`/`/usr/lib64/antigravity` paths, `fs.accessSync(X_OK)` + `$TERMINAL` support, zero-dependency pure-Node `extractZipPureNode()` fallback, and strict LF line endings |
| **Self-Updater Payload** | 7 payload items | Expands `updater.mjs` `PAYLOAD_ITEMS` to include `hooks.json`, `hooks`, `mcp_config.json`, `mcp` |
| **Unit Tests** | 18 native Node tests | Expands to **29 zero-dependency native Node tests** covering themes/fonts, Linux hardening, Issue #8 decode speed, and Module #13 orchestration |

## How DeepSeek Harness CLI Integration & Multi-Role Subagent Orchestration Work

> [!WARNING]
> **Advanced Experimental Feature (Early Preview) — Beginners Should Keep This OFF!**
> - **Not for beginners (disabled by default)**: Connecting external CLI subagents involves local Desktop login sessions, model routing, sandbox write permissions, and multi-agent decomposition — misconfiguration can easily cause bugs or wasted turns. Keep it OFF unless you are comfortable with AI agents and CLI workflows.
> - **Who it is for**: Power users who already use **DeepSeek Harness (DSH) alongside Antigravity**, or users looking to **save main-model tokens/cost** (including leveraging **WorkBuddy reverse-proxied free/low-cost models** already configured inside DeepSeek Harness Desktop).
> - **Latency & Early-Preview Disclaimer**: Currently in an **early initial stage** focused on reliably opening the non-invasive Antigravity ↔ `dsh` bridge and hard gating. Depending on model speed, network latency, and decomposition, **some tasks may run slower and take longer** than using the main model alone.
> - **Prompt-Driven Orchestration Strongly Recommended**: Rather than relying solely on auto-triggering, **explicitly specify subagent roles and boundaries in your own prompt** (e.g., tell the main model to design the contract first, spawn `coder` and `tester` in parallel with `async: true`, then verify) to prevent silent non-triggers or mis-orchestrated tasks.

### 1. Zero-Invasion `dsh` CLI Integration
- **Bundled Desktop CLI Auto-Discovery (Zero Global Install, Zero Popups)**: Automatically locates DeepSeek Harness Desktop across Windows (processes, `.lnk` shortcuts, common drives), macOS (`/Applications`, `~/Applications`), and Linux (`/opt`, `PATH`), spawning its bundled `resources/app.asar/.../cli.js` directly via `ELECTRON_RUN_AS_NODE=1 --expose-internals` (`shell: false`, `windowsHide: true`).
- **Reuse WorkBuddy Reverse-Proxied Models & Desktop Login (Zero Credential Copying)**: Reads `~/.dsh/profiles/desktop/config.yaml` to discover all providers/models configured in DeepSeek Harness Desktop — including **WorkBuddy reverse-proxied 0x free / Flash model pools** (`workbuddy` direct CN & `workbuddy-global`), Qoder, DeepSeek account, or custom OpenAI-compatible gateways — and generates a dynamic LF `--patch` overlay (`dsh-headless-overlay.yml`) per run without ever reading or exfiltrating `~/.dsh/.credentials.yaml` secrets (optional local `DEEPSEEK_API_KEY` fallback supported).
- **Proxy Isolation & 120s Anti-Ban Circuit Breaker**: Strips external proxies for direct domestic connectors (`workbuddy`), adds loopback bypasses for local gateways, and trips a 120s per-provider circuit breaker on `401 / 403 / 429` errors.

### 2. Multi-Role Subagent Orchestration (e.g. Parallel `coder` + `tester` Workflow)
- **3-Layer Control Loop**: `hooks/ext_subagent_hook.mjs` (`PreInvocation` injects direct lazy MCP syntax, role routing & permission rules; `PreToolUse` + MCP hard-block when OFF) → `mcp/dsh_mcp_server.mjs` (`dsh_run`, `dsh_status`, `dsh_stop`, `dsh_info`, auto-archiving >5.5KB output) → `sidecars/beautify_hub/ext_subagent.mjs` (atomic concurrency slots + 2s stagger, warm sticky sessions for 75%–95% KV cache hit, 140s safe sync return ahead of host 180s MCP timeout, and soft-timeout auto-finalization).
- **Parallel Coding + Testing Example (Write-Enabled Mode)**:
  1. **Contract Design (Main Model)**: Main model defines the folder layout, module boundaries, exported function signatures, and CLI contract once.
  2. **True 2-Way Async Fan-Out**: Because Antigravity serializes synchronous calls to the same MCP server, the main model launches **Subagent #1 (`coder`)** to write core source modules directly on disk and **Subagent #2 (`tester`)** in the same turn with `"async": true` to write the unit-test suite against the same contract — both run simultaneously in the Sidecar.
  3. **Disk-First Compact Return**: Subagents write files directly on disk and return only a `<2,500`-char summary via `dsh_status(job_id, wait_seconds=60)` (never pasting full source files back into the main context).
  4. **Final Verification & Anti-False-Positive Guard**: Main model runs `node --test` to verify end-to-end correctness (and for codebase research/audits, performs one parallel turn of 45–60 line spot-checks starting ≥20 lines before every reported risk line to rule out earlier `if/continue/return` guards).

## What's New in v2.0.1

- **Eliminate Live Style Probe False Positives (ref #6)**: Whitelists Antigravity's native `[data-testid="home-greeting"]` and React-owned internal `<style>` nodes, and tightens theme conflict matching to require actual global selectors or CSS variable assignments (`--background:`) rather than scoped components reading `var(--background)`.
- **Real-Time Plugin Watch & 1-Click Orphaned DOM Residue Cleanup**: Automatically watches `~/.gemini/config/plugins` and `config.json` changes; when a removed/disabled plugin still leaves a zombie runtime in an un-reloaded Antigravity window, clearly labels it as window memory residue and offers **1-Click Residue Cleanup** without disabling your module or restarting Antigravity.
- **Accurate Official Client Version Detection (`2.36.0` vs Electron `44.9.1`)**: Reads Antigravity's real app version read-only from `resources/app.asar` `package.json` ahead of the Electron runtime `version` file, with smooth migration from legacy `44.9.1` cached state.
- **Hot-Reload Style Deduplication**: Reuses and deduplicates `#agy-beautify-util-style` across runtime reloads.

## What's New in v2.0.0

- **12-Module DIY & 3-Step First-Run Welcome Wizard**: Brand-new installations pause cleanly with zero interference until you pick your modules in a Liquid Glass wizard (Welcome & conflict pre-scan → 12 independent checkboxes + 1-click profiles → Conflict report & 1-click avoid). Disabling Appearance removes 100% of styles/wallpapers/titlebar overrides so you can freely coexist with other theme plugins.
- **Dual-Layer Plugin Conflict Detection Center**: Combines static inspection of `~/.gemini/config/plugins` (respecting `config.json` enabled/disabled state), environment proxy library checks (Windows `version.dll` / `winhttp.dll`, macOS `DYLD_INSERT_LIBRARIES` / `.dylib`, Linux `LD_PRELOAD`), and a live DOM injection probe with 1-click conflict avoidance.
- **Official Antigravity Version Status, Safe Mode & 1-Click Safe Uninstall**: Detects installed official client version across Windows/macOS/Linux plus live DOM anchor health; includes 1-click **Safe Mode** (silences all 12 modules) and **1-Click Safe Uninstall** (restores shortcuts/env vars and removes plugin files cleanly).
- **Monitor Per-Request Call Logs (`调用明细`)**: New 10-column observability table (`Time | App | Provider | Model | Cost | New Input | Output | Cache Hit | Speed tok/s | TTFT`) with Avg Speed, Avg TTFT & P95 TTFT KPI cards, model/search filters, 4 sort modes, pagination, click-to-jump to conversation, plus a 6-row preview card on Overview.
- **Live Chain-of-Thought & Running Tool Heartbeat**: Streams current thinking summary, active tool call, and heartbeat indicator during long-running turns so you never wonder whether the agent stalled.
- **Zero-VBS Cross-Platform No-TUN & CLI Proxy (Windows / macOS / Linux)**:
  - Eliminated all VBScript (`.vbs` / `wscript.exe`) for full Windows 11 24H2+ compatibility;
  - Fixed Cloud Conversations sync under System Proxy via native WinINet / CFNetwork / GNOME / KDE passthrough and `[::1]` loopback bypass;
  - Smart restore preserves `--remote-debugging-port=0` by default (preventing translation/dashboard loss), paired with an auto-shown CDP Repair banner (Windows `.lnk`, Linux `~/.local/share/applications/antigravity.desktop` override, macOS signed-app restart & command copy);
  - Built-in CLI proxy support via user/session env sync, 1-click terminal commands, and zero-pollution `agy-proxy.cmd` / `agy-proxy.sh` wrappers.
- **Subagent-Safe Auto-Compact Deduplication (Fixes #4)**: 4-layer protection inspecting `[data-testid="queued-messages-card"]` (`queuedUserInputs` / `pendingUserInputs`), active background subagent/task spinners, SQLite `hasPendingCompact`, and `completedCompactCount` prevents duplicate `/compact` submissions even when background subagents run for several minutes.
- **macOS Edge-to-Edge Immersion, Table Overflow Containment, Light Mode Fixes & Prominent `tok/s` Dock**: Fixes wide Markdown table overflow and Light Mode contrast on macOS/Windows/Linux, and highlights live output speed (`tok/s`) inside the bottom-left sidebar dock.

## Real-World Dual-Session A/B Benchmarks & DeepSeek Harness CLI Setup

### 1. Real A/B Benchmarks (Zero Subagent Hints in User Prompts)

Both benchmarks were run across two fresh conversations with identical prompts (Control A: DSH OFF / pure main model vs Experiment B: DSH ON / main model proactively orchestrating DeepSeek Harness `deepseek-v4.1-flash`):

#### Benchmark 1 — Deep Multi-File Codebase Research (Read-only survey of 4 core modules, 4,240+ LOC)

| Metric | Control A (Pure Main Model) | Experiment B (Main + DSH) | Delta |
| --- | ---: | ---: | ---: |
| Main Model Total Tokens | `1.05M` | **`129.0K`** | **Saved `921.7K` (`-87.7%`)** |
| Main Model Uncached Input | `150.0K` | **`40.4K`** | **Saved `109.6K` (`-73.0%`)** |
| Main Model Output Tokens | `39.6K` | **`22.4K`** | **Saved `17.2K` (`-43.4%`)** |
| Main Model Estimated Cost | `$1.1839` | **`$0.4539`** | **Saved `$0.7300` (`-61.7%`)** |
| End-to-End Active Time | `465.8s` | **`377.2s`** | **Faster by `88.6s` (`-19.0%`)** |
| Main Requests / Direct Tools | `10 / 24` | **`3 / 2`** | `-7 reqs / -22 tools` |
| DSH Offloaded Work | `0` | `2 jobs · 282.8K tok · 11 internal tools` | Input cache hit **`75%`** |

#### Benchmark 2 — Zero-Dependency CLI Implementation + Unit Tests (4 new files + `node --test`, write-enabled)

| Metric | Control A (Pure Main Model) | Experiment B (Main + DSH) | Delta |
| --- | ---: | ---: | ---: |
| Main Model Total Tokens | `751.9K` | **`584.7K`** | **Saved `167.3K` (`-22.2%`)** |
| Main Model Output Tokens | `49.7K` | **`24.3K`** | **Saved `25.4K` (`-51.1%`)** |
| Main Model Estimated Cost | `$1.0640` | **`$0.6639`** | **Saved `$0.4001` (`-37.6%`)** |
| End-to-End Active Time | `917.1s` | **`701.5s`** | **Faster by `215.6s` (`-23.5%`)** |
| Main Requests / Direct Tools | `11 / 13` | **`11 / 8`** | `-5 direct tools` |
| DSH Offloaded Work | `0` | `2 jobs · 223.1K tok · 10 internal tools` | Input cache hit **`86%`** |

### 2. How to Connect DeepSeek Harness CLI (4-Step Guide)

> **Why does it connect automatically on machines with DeepSeek Harness Desktop?**  
> If you have already installed and signed into **DeepSeek Harness Desktop**, AGY Beautify automatically discovers its bundled CLI (zero global install, zero terminal popups) and reuses your local `~/.dsh/` login session and Desktop model catalog (including **WorkBuddy reverse-proxied models**) without copying credentials.

For first-time setup:
1. **Install, sign in & verify DeepSeek Harness Desktop**: Install DeepSeek Harness Desktop (Windows / macOS / Linux), sign in, configure at least one working model (such as **WorkBuddy reverse-proxied 0x free/Flash models**, DeepSeek account, or a custom gateway), and **send a quick test message inside DeepSeek Harness Desktop first** to confirm the model responds. *(Alternatively, install standalone `dsh` CLI and save a local `DEEPSEEK_API_KEY` in AGY Beautify's `Subagent` tab.)*
2. **Verify CLI detection & select a model**: Open **AGY Beautify → `Subagent` tab** in Antigravity's side panel. If installed in a non-default directory, paste the install folder or `resources/runtime/cli/bin/dsh.cmd` (`dsh` on macOS/Linux) into **CLI Path** and refresh; then pick your target model (e.g., a WorkBuddy 0x free or Flash model).
3. **Toggle ON & Ping**: Enable the switch (side panel or chat dock `🤖 DSH` drawer) and click **Ping** — once it returns **`PONG`**, the bridge is live! *(If Ping hits 401/429, refresh your login in DeepSeek Harness Desktop or switch models; reset the 120s circuit breaker in the panel if needed.)*
4. **Match sandbox permission & guide via Prompt**: Keep **`read-only`** for research/audits; switch to **`workspace-write`** or **`danger-full-access`** when delegating coding/test writing so DSH writes directly on disk instead of returning full source code as text. Explicitly describe subagent roles in your prompt for the most reliable orchestration.

## Installation

### Option 1: Git Clone

**Windows (PowerShell):**
```powershell
git clone https://github.com/hongyanmo/agy-beautify.git "$env:USERPROFILE\.gemini\config\plugins\agy-beautify"
```

**macOS / Linux:**
```bash
git clone https://github.com/hongyanmo/agy-beautify.git ~/.gemini/config/plugins/agy-beautify
```

### Option 2: Release ZIP

1. Download **`agy-beautify-v2.2.1.zip`** from **Releases**.
2. Extract into `~/.gemini/config/plugins/` so `plugin.json` lives at `~/.gemini/config/plugins/agy-beautify/plugin.json`.
3. Enable **AGY Beautify** in Antigravity's **Customizations / Plugins** panel and customize your modules in the Welcome Wizard.

## Tests

```bash
node --test sidecars/beautify_hub/beautify.test.mjs
```

## Privacy & Safety

- **100% Local & Read-Only**: All Token, USD, TTFT, speed, tool, and session analytics are read locally from Antigravity's SQLite files — nothing is ever sent to any external server.
- **Zero-Invasion & Reversible**: Never modifies Antigravity binaries, `app.asar`, or credentials; supports 1-click Safe Mode and 1-click clean uninstall.

## License

[MIT License](LICENSE)
