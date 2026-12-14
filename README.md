<div align="center">
  <img src="assets/logo.svg" width="76" height="76" alt="AGY Beautify Logo" />
  <h1>AGY Beautify</h1>
  <p><strong>Google Antigravity 2.0 模块化全能美化、插件冲突检测、免 TUN/CLI 代理与 Token/首字速度监控套件</strong></p>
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

**AGY Beautify v2.3.3** 是一款专为 **Google Antigravity 2.0** 打造的纯原生、零侵入模块化美化与效率套件：支持 **Windows / macOS / Linux** 全平台，零第三方依赖，不修改客户端 `app.asar` 与任何程序文件，**零封号风险**；全部 **14 项功能**均可按需自由勾选 DIY，关闭即零残留，卸载一键还原。

## v2.3.3 修复与精简升级（ASAR 防锁 #19 / 官方英文 UI #18 / 分层精简 & 窄分栏 #15 / 免 TUN 兜底 / Codex 6.3）

- **🔒 Windows Electron `.asar` 句柄防锁修复（Fixes #19）**：
  - 新增零依赖 `raw_fs.mjs`（封装 `original-fs` + `withNoAsar` + Sidecar/MCP/Hook 启动时 `disableElectronAsar()`），彻底解决在 Windows Electron 宿主（`ELECTRON_RUN_AS_NODE=1`）下读取外部应用 `app.asar` 时被底层 ASAR 虚拟文件系统常驻锁死句柄，导致 DeepSeek Harness 等外部程序自动更新报 `MoveFileExW / Win32 Error 5` 的问题。
- **🌐 插件自身官方英文界面切换（Fixes #18）**：
  - 新增 `ui_i18n.mjs` 与 `uiLanguage`（`auto / 简体中文 / English`）开关，覆盖 Sidecar 7 个面板、快捷控制台浮窗、左下角状态卡、全屏监控台、实时思维链与右键菜单；关闭宿主页汉化后国际用户无需手动修改源码即可保持纯英文，热更新不再被覆盖。
- **✨ 侧边栏与浮窗层级精简 & 窄分栏自适应（Fixes #15）**：
  - 按 L1 核心 / L2-L3 `<details>` 折叠抽屉重新分层精简 7 个面板，移除冗余头部副标题与模块行胶囊；底栏浮窗（DSH / 快捷控制台 / 星尘模型选择器）新增右侧分栏边界碰撞检测、`ResizeObserver` 动态避让与窄屏自适应布局。
- **🌐 免 TUN 默认关闭作为兜底 & 快捷方式一键修复**：
  - 鉴于 Antigravity 2.39+/2.40.0 已原生支持系统代理，免 TUN 模块现默认关闭且不再自动创建桌面免 TUN 快捷方式与首启浮条（已开启用户的旧配置保持兼容）；「设置」面板新增「仅修复默认快捷方式」与「修复并重启」入口，免 TUN 完整配置收纳至兜底抽屉。
- **🧬 Codex Desktop App 自动接入 & GPT-6.3 Astra 同步**：
  - 支持自动识别 Windows Store (MSIX) 与 macOS Codex Desktop App 内置 `codex.exe` 及 `~/.codex/models_cache.json` 实时模型列表，默认预设更新至 `GPT-6.3 Astra` / `GPT-6.2 Sol` / `GPT-6.2 Astra`，并优化 Codex WebSocket 回退提示不误报任务错误。
- **🛡️ 冲突检测精准降噪 & 模型 ID 误切分修复（Fixes #14）**：
  - 冲突扫描剥离代码注释、排除 `.html` 侧边栏文件并收紧宿主特征匹配，消除对普通皮肤插件的误报；修复自定义 API 模型列表正则转义缺陷导致含字母 `s` 的模型 ID 被误切分截断的问题；原生单测扩展至 **50 项全通过**。

## v2.3.2 兼容适配升级（全面适配 Antigravity v2.40.0 + 上下文/配额卡片防卡死修复）

- **🚀 全面适配 Antigravity v2.40.0 官方新版**：
  - **关键修复**：适配 Antigravity `v2.40.0` 将主窗口地址从 `https://127.0.0.1:<httpsPort>` 切换为 **`http://127.0.0.1:<httpPort>`** 的协议变化（`createComposerOriginResolver` 与 `isSameLoopbackOrigin` 现同时兼容新 `httpPort` 与旧版 `httpsPort`，彻底解决 `v2.40.0` 开启调试端口仍报 `CDP list failed: HTTP 404`、无法挂载的适配故障）；
  - 官方基线版本同步升级至 `v2.40.0`（消除新版检测误报），并补齐 `2.40.0` 侧边栏会话选中态 `[data-selected="true"]`（替代已移除的 `.bg-onyx-selected`），恢复全皮肤选中高亮与后台运行态识别；
  - 星尘模型滑条适配 `v2.40.0` 新推理档位格式（支持括号/无括号后缀、`modelId` 后缀识别及 `Extra` / `Max` 档位）；
  - 汉化词典新增 `v2.40.0` 侧边面板与模型配额提示词条（`Virtual File Viewer`、`Artifact Viewer`、`Covered by Banked Resets` 等）。
- **🩹 修复上下文与配额重置卡片卡死，以及 Windows 一键重启卡住未重启问题**：
  - 修复 Windows 下「一键修复调试端口并重启」与「免 TUN 重启」子进程因位于 Antigravity Job Object/进程树内、杀掉自身进程树时连带中止脚本导致卡在“正在重启…”不重启的 Bug，现改用 `Win32_Process.Create` 脱离宿主作业对象后执行完整重启；
  - 修复 `DevToolsActivePort` 被次级进程或外部清理删除后，Sidecar 已连接页面却因仅依赖磁盘文件而停止推送遥测导致上下文百分比/速率/配额倒计时数字冻结的问题，新增已连 WebSocket 端口、`cdp-port-cache.json` 持久化与宿主监听端口（Win `tasklist`/`netstat`、macOS `lsof`）自动找回；
  - 优化窄侧边栏内调试端口提示自动换行，避免文字裁切。

## v2.3.1 热修复（修复右侧栏 Word / Excel / PPT 文档预览在中文模式下失效）

- **📄 修复侧边栏 Office 文档预览（Word / Excel / PowerPoint / CSV）无法挂载**：
  - 修复 v2.3.0 深度汉化将右侧文件查看器 `aria-label="File Viewer"` 翻译为 `"文件查看器"`、将面包屑 `aria-label="File path breadcrumbs"` 翻译为 `"文件路径导航"` 后，导致 `syncOfficePreviews()` 与 `resolveViewerFileUri()` 选择器匹配失败、点击 `.docx` / `.xlsx` 等文档时无法在右侧打开原生预览的问题；
  - 现已同时兼容中英文 `aria-label`，并新增基于 `origAttrMap` / `nav [data-uri]` / `[role="region"]` 与中文下载按钮前缀的多级兜底解析；
  - 新增 `i18n` 与 DOM 选择器防回归单测护栏，防止后续新增翻译词条再次误伤任何 `[aria-label]` 选择器。

## v2.3.0 重磅升级（三引擎多后端外部子代理 + 飞书长图/可见投递 + 全量深度汉化）

- **🤖 外部子代理升级为「零侵入三引擎架构」（DSH / Codex CLI / OpenAI 兼容 API）**：
  - **⚡ DeepSeek Harness CLI (`dsh`)**：修复 GitHub Issue #12——自动读取新版 DeepSeek Harness 官方原生模型（`deepseek-flash` / `deepseek-v4-pro`，兼容自动扫描 `app.asar`）、支持自由输入自定义 `provider::model`；
  - **🧬 官方 OpenAI Codex CLI (`codex exec --json`)**：全新接入用户本机官方 Codex CLI，不碰也不转发任何 OpenAI Token；支持无引号跨平台安全参数（`-a never` / `--sandbox` / `exec resume`）、Windows 自动直调 npm `codex.js` 避免 `cmd.exe` 引号污染，并自动透传免 TUN 代理；
  - **🔌 通用 OpenAI 兼容 API（纯 Node 零依赖内置沙箱工具循环）**：支持 `/chat/completions` 与 `/responses` 双协议 SSE 流式调用、自动拉取 `/models` 目录、6 大快捷预设（DeepSeek / OpenAI / OpenRouter / 硅基流动 / 本地 Ollama / LM Studio，本地端点自动识别免费免 Key）、API Key 独立 `0600` 加密隔离存储与日志脱敏、工作区越界防护及 429 防风控自动熔断；
  - **🔒 会话开关严格隔离（Fixes #12）**：引入跨进程文件锁 `withStateFileLock`、按真实 `conversationId` 强绑定与新对话草稿预设 `pendingDraftOverride` 原子认领，彻底解决多会话切换时 Hook 与 Sidecar 并发覆写导致的开关错位。
- **📱 飞书 / 企微远程控制体验升级**：
  - **前台对话可见投递（`--as-user`）**：飞书 / 企微远程发出的消息优先通过官方 `agentapi send-message --as-user` 投递，直接以正常用户消息气泡呈现在 Antigravity 对话记录中（失败自动回退）；
  - **📜 完整对话长截图（`/shot full` / `长截图` / 卡片按钮）**：支持自动滚动拼接当前会话完整长图，飞书卡片回调先 `<3s` 秒回 ACK 再异步推送高清拼接长图，彻底告别“只截到最后几行”。
- **🔤 Antigravity 2.37+ 深度全量汉化**：
  - 词典新增 180+ 条 Antigravity 2.37+ 新版界面词条（涵盖 Marketplace 商店分区、Settings 设置检索/环境变量/危险区、File Viewer 文件查看器、排队发送提示、账户隐私与快捷入口），支持大小写不敏感查词并拆分文本节点与属性选择器，使 `<input placeholder>` 同样精准汉化且不误伤正文与代码块。
- **🔄 顶部醒目「检查更新」入口 & 稳定性加固**：
  - 浮窗顶栏与侧边栏顶部新增醒目版本号标签与一键「🔄 检查更新 / ⬆ 升级」胶囊按钮；
  - 全面加固 SSE / 子进程 `StringDecoder('utf8')` 防中文截断、流式请求中止与空闲超时清理、HTTP 暖会话历史截断按 `user` 轮边界对齐（杜绝孤立 `tool` 消息 400）、并发槽位异常回收，并将零依赖原生单测扩展至 **41 项**。

## v2.2.1 修复与升级（交互卡片 + 防抢跑精准推送）

- **📱 飞书 / 企微交互式项目与对话切换卡片（告别纯手打 `/use`）**：
  - 手机发送 **`项目`**（或 `/projects` / `/p`）即可弹出**可点击的项目列表卡片**（自动区分同名工作区如 `gemini/pipe` 与 `Desktop/pipe`），点选项目即可展开该项目下最近对话，一键 **「✨ 在此项目新建对话」**（后台静默创建到对应 `projectId`，不切桌面窗口）；
  - 发送 **`对话`**（`/list`）可点选具体对话立即后台静默锁定；完成推送、状态、审批卡片也同步附带快捷操作按钮（如 `✅ 远程放行`、`📸 查看桌面`、`📂 切换项目`、`💬 切换对话`）；
  - **零配置数字直选兜底**：即使飞书后台尚未开通 `card.action.trigger` 卡片回调，看到项目/对话列表后 **3 分钟内直接回复数字 `1`–`9`** 同样立即切换，企微长文本卡片自动回退完整 Markdown 避免截断。
- **✅ 修复 Bot 在任务未真正完成时“抢跑推送”的问题**：
  - 新增 `evaluateTurnCompletion()` 全链路完成门控：统一校验官方 `runState`、SQLite 步骤流与工具状态；若仍存在未完成的后台命令（`<convId>/task-<idx>`，排除守护服务 `IsDaemon` 与定时提醒）、执行中工具步、中途带工具调用的 `step_type=15` 中间汇报、运行中的内置子代理（`ListConversations(parentConversationId)`）或外部 DSH 子代理，一律阻止抢跑；
  - 新增 **连续 2 次空闲确认 + 250ms WAL 落盘防抖** 与桌面端 `imNotifyTurnFinished` **1.2s 复检移交后台监听** 机制，真正等最后一步规划器总结落盘才推回完整结果（若任务被取消 `status=7` 则静默丢弃）。
- **🛡️ 稳定性与安全边界全面加固**：
  - 修复 `injector.mjs` 页面初始化变量暂存死区（TDZ）防止插件偶发掉线；
  - 收紧桌面端待审批按钮识别（排除插件自身 UI/正文代码块，要求位于授权对话框或含配对的拒绝/取消按钮）并按会话作用域隔离，切换对话不再误报旧审批弹窗；
  - 当手机端在后台锁定另一对话时，禁止 `/cancel`、`/approve`、`/compact` 误触发到桌面前台正在使用的其他对话；
  - 飞书/企微长连接收消息回调补齐 `try/catch` 防护与并发监听重入锁，并将单测扩展至 **35 项零依赖原生测试**。

## v2.2.0 重磅更新（对比 v2.1.0）

| 变更维度 | v2.1.0 | v2.2.0 升级内容 |
| --- | --- | --- |
| **📱 手机扫码远程控制（模块 #14）** | 无移动端远程交互 | **全新上线「飞书 & 企业微信智能机器人远程桥接」**：纯原生零依赖、**免公网 IP、免进开发者后台**——点击按钮用手机扫码即自动创建机器人、自动认主并建立长连接（纯 JS ISO 二维码生成 `qr_svg.mjs` + 国内直连与纯 Node RFC 6455 `DirectWebSocket` 绕过本地代理与 Undici 兼容限制） |
| **🔇 真正后台静默模式** | — | 基于 Antigravity 官方 `agentapi send-message` 与 `ConversationService`（`ListConversations` / `CreateConversation` / `GetConversation`）：手机端 `/list` 查全部对话、`/use 序号或关键词` **后台静默锁定任意对话（电脑桌面完全不动、不抢焦点）**、`/new 需求` 后台静默新建对话、`/open` 按需桌面打开、`/use auto` 恢复跟随桌面；任务完成后后台轮询自动从 SQLite 提取干净回复与 5h/周配额推送，且锁定对话时自动过滤其他桌面对话防打扰 |
| **🤖 DSH 子代理面板极简重构** | 按钮与高级项偏多、门槛较高 | 侧边栏「子代理」页与聊天底栏 `🤖 DSH` 抽屉全面瘦身：首屏只留 **3 步（总开关 → 选模型+测通 → 3 档大白话模式 + 3 大一键编排配方）**，专业参数全部收进可折叠「高级设置」，新手与进阶玩家一目了然 |
| **官方版本适配 & 测试** | 已验证 `2.36.0` · 29 项单测 | 已实测适配 **Antigravity `2.37.0`**，单测扩展至 **33 项零依赖 Node 原生测试** |

## v2.1.0 更新回顾

| 变更维度 | v2.0.1 | v2.1.0 升级内容 |
| --- | --- | --- |
| **功能模块数** | 12 项独立 DIY 模块 | 升级至 **13 项独立模块**：全新加入 **模块 #13「🤖 外部 CLI 子代理编排（DeepSeek Harness CLI / `dsh`）」** |
| **外部子代理编排** | 仅支持 Antigravity 内置子代理 | 新增 `hooks.json` / `hooks/ext_subagent_hook.mjs`、`mcp_config.json` / `mcp/dsh_mcp_server.mjs`、`sidecars/beautify_hub/ext_subagent.mjs` 与对话底栏 **`🤖 DSH` 快捷抽屉**：自动探测桌面端内置 CLI 与 0x 免费模型池，支持双轨编排、4 大角色预设、真·2 路并行（`async: true`）、140s 安全早退、软超时自动收口、反假阳性守卫核验与主-子协同分工监控 |
| **氛围主题与壁纸** | 含旧版像素掌机与极简磨砂预设 | 精简重构为 **6 套高完成度氛围预设**：新增 **⚡ 赛博霓虹 · 夜城**（内置全新高清雨夜轻轨壁纸 `assets/wallpapers/cyberpunk-neon-city.jpg`）与 **🌿 森屿自然 · 浅色**；移除像素掌机与极简磨砂（旧设置自动平滑迁移） |
| **主题排版字体** | 仅系统默认字体 | 新增 **8 档主题排版字体包**（`跟随主题自动配对` / 原生默认 / 赛博机甲 / 森屿人文 / 霞鹜文楷 / 书卷衬线 / 极客等宽 / 本机自定义字体含 CSS 注入清洗） |
| **输出速度统计（ref #8）** | 短步工具调用与 TTFT 易拉低至个位数 | 重写 `computeDecodeSpeed()`：扣除首字等待（TTFT）、剔除 `<50 tok` 或 `<0.35s` 短步工具调用及 `>800 tok/s` 缓冲突刺，按有效输出加权计算各模型真实纯解码 `tok/s` 与 TTFT |
| **Linux 全链路加固** | 基础 `.desktop` 与环境同步 | 9 项深度加固：新增 `loopback_fetch.mjs` 绕过 `HTTP_PROXY` + `NODE_USE_ENV_PROXY=1` 与 Undici `BAD_PORTS` 保护本地 CDP/LanguageServer；`/proc` 进程树 CDP 端口发现；适配 AppImage/Flatpak/AUR/`/opt/google/antigravity`/`/usr/lib64/antigravity`；`path_utils.mjs` 用 `fs.accessSync(X_OK)` 替代 `which` 并优先尊重 `$TERMINAL`；纯 Node 零依赖 `extractZipPureNode()` 解压兜底；全仓库严格 LF 换行 |
| **热更新器载荷** | 仅覆盖 `sidecars/`、`assets/`、`skills/` 等 7 项 | `updater.mjs` `PAYLOAD_ITEMS` 补齐 `hooks.json`、`hooks`、`mcp_config.json`、`mcp`，后续一键热更新可完整同步子代理钩子与 MCP |
| **单元测试覆盖** | 18 项 Node 原生测试 | 扩展至 **29 项 Node 原生零依赖单元测试**，覆盖主题字体迁移、Linux 加固、Issue #8 测速与外部子代理全链路契约 |

## v2.0.1 热修更新

- **实时样式探针防误报（针对 #6）**：为 Antigravity 首页原生 `[data-testid="home-greeting"]` 毛玻璃组件及 React 挂载的内置 `<style>` 增加白名单，并收紧主题冲突判定规则（仅在命中全局容器或覆写 `--background:` 变量定义时触发，不再因局部组件读取 `var(--background)` 而误报 `inline-style(2830B)`）。
- **已移除/停用插件页面残留识别 & 一键清理**：自动监听 `~/.gemini/config/plugins` 与 `config.json` 实时变更；当外部插件被移除或停用但当前窗口尚未重载、导致其运行时仍在内存中残留时，明确标示为「窗口内存残留」并提供 **「🧹 一键清理残留」**（无需禁用本插件模块或重启客户端）。
- **官方版本号精准识别（`44.9.1` → `2.36.0`）**：优先以只读方式解析 `resources/app.asar` 内的真实客户端版本（而非根目录 Electron 运行时 `version` 文件），并平滑兼容旧版本缓存不误弹升级警告。
- **热重载样式标签去重**：`ensureUtilStyle()` 复用已有 `#agy-beautify-util-style` 节点，避免重复堆积。

## v2.0.0 重磅亮点

- **全功能模块化 DIY & 首次安装 3 步欢迎向导**：首次安装自动零干扰悬停并弹出 3 步液态玻璃向导（① 欢迎介绍与冲突预检 → ② 12 项功能独立勾选与一键方案 → ③ 冲突报告与一键避让），无论你只想用免 TUN、监控台还是美化，都能精准客制化、与其他美化插件和平共存。
- **双层插件冲突检测中心**：自动静态扫描 `~/.gemini/config/plugins`、读取插件启停状态、检测外部底层代理（Windows `version.dll` / `winhttp.dll`、macOS `DYLD_INSERT_LIBRARIES` / `.dylib`、Linux `LD_PRELOAD`）并结合实时页面 DOM 探针，清晰指出「本插件哪个模块 ⚡ 哪款外部插件冲突」并支持一键避让。
- **官方版本状态、安全模式 & 一键彻底卸载**：自动识别三端 Antigravity 官方客户端版本号与核心 DOM 锚点健康度；官方大版本升级遇兼容异常时可一键进入 **「安全模式（全部 12 项静音）」** 或 **「一键彻底卸载」**（自动还原快捷方式与环境变量，零残留）。
- **监控台新增「调用明细」面板（时间 · 速度 · 首字 TTFT）**：新增 10 列可观测性调用日志表（`时间 / 应用 / 供应商 / 模型 / 成本 / 新增输入 / 输出 / 缓存命中 / 速度 tok/s / 首字 TTFT`），顶部展示平均速度、平均首字与 P95 首字，支持搜索、按模型筛选、4 维排序、分页与点击跳转会话。
- **运行中实时思维链与步骤心跳提示**：长任务执行时实时显示当前思考摘要、正在调用的工具与连接心跳，告别“只看运行时间以为掉线”的焦虑。
- **全平台免 TUN 代理 & CLI 代理深度升级（Windows / macOS / Linux）**：
  - **Windows 100% 零 VBS 依赖**：彻底告别 `.vbs` / `wscript.exe`，完美兼容 Windows 11 24H2+；
  - **修复系统代理下云对话不显示**：开启系统代理时 Electron 原生直通，同时自动为 `language_server` 与子进程注入代理与 `[::1]` 环回放行；
  - **智能还原 & 一键修复调试端口**：关闭免 TUN 时默认保留 `--remote-debugging-port=0` 避免汉化/仪表失灵；缺失调试端口时顶部自动弹出修复横幅（Windows 补齐 `.lnk` / Linux 自动生成 `~/.local/share/applications/antigravity.desktop` 覆写 / macOS 一键调试重启与终端命令复制）；
  - **命令行 CLI 代理支持**：支持模式二环境变量同步、一键复制终端代理命令，以及零全局污染的独立包装脚本 `agy-proxy.cmd` / `agy-proxy.sh`。
- **上下文自动压缩防重修复（Fixes #4）**：修复主智能体派发后台子智能体或异步任务耗时超过 60 秒时，自动压缩向 Queued Messages 连续塞入两次 `/compact` 的问题（结合队列检测、后台子智能体忙碌态识别与 SQLite `completedCompactCount` 严格防重）。
- **macOS 深度沉浸、表格防溢出、浅色模式与 `tok/s` 高亮升级**：修复 macOS 卡片边到边沉浸与宽 Markdown 表格溢出、完善浅色模式对比度，并在左下角状态卡新增醒目分色 **`tok/s` 输出速率条**。

---

## 14 项独立模块一览（支持自由 DIY）

| 分类 | 模块 | 功能亮点 |
| --- | --- | --- |
| **远程控制** | **📱 飞书 & 企微智能机器人远程桥接** | 手机扫码一键建机器人并自动认主，免公网 IP；支持 `--as-user` 前台可见消息投递、交互式项目/对话卡片、`/shot full` 完整对话拼接长图与防抢跑精准推送 |
| **智能协作** | **🤖 多后端外部子代理编排** | 纯原生零侵入三引擎：**DeepSeek Harness CLI**（桌面 0x 免费池 + 原生 `deepseek-flash`/`deepseek-v4-pro`）+ **官方 OpenAI Codex CLI** + **通用 OpenAI 兼容 API**（内置沙箱工具循环与 6 大预设），支持真·2 路并行、严格会话开关隔离与主-子分工监控 |
| **视觉美学** | **🎨 液态玻璃与壁纸美化** | `跟随系统 / 浅色 / 深色` 一键切换，6 套精选氛围预设（含赛博霓虹高清夜城壁纸、森屿自然与 8 档自动配对字体包）；`液态玻璃 / 轻柔磨砂 / 纯净实体` 材质、宽表防溢出、支持选图/拖拽/`Ctrl+V / ⌘V` 与 `~/` 路径导入；关闭即 100% 零样式残留 |
| **视觉美学** | **🔤 全界面自动汉化** | 覆盖顶部菜单、设置全分页、自定义与自动化任务的实时简体中文汉化（跳过对话正文与代码块，关闭即刻还原英文） |
| **交互增强** | **✦ Gemini 星尘模型滑条** | 输入框正上方悬浮星尘滑条切思考深度与模型家族（`Shift+点击` 开原生菜单） |
| **交互增强** | **🧠 运行中实时思维链** | 长任务执行时实时展示思考摘要、当前调用工具与心跳计时，防止误判掉线 |
| **效率控制** | **⚡ 上下文自动压缩** | 手动一键 `/compact` + 可拖拽阈值自动压缩，内置子智能体与排队队列四层防重 |
| **效率控制** | **📊 左下角配额与状态卡** | 固定在左侧栏「设置」上方（可折叠），展示上下文占用、醒目 **`tok/s` 速率条**与 `5 小时 / 周额度` 重置倒计时 |
| **效率控制** | **📈 左侧全屏监控台** | 四视图：**总览 / 调用明细（时间·速度·首字 TTFT） / 工具与耗时 / 全部会话**，全本地只读解析 SQLite |
| **效率控制** | **💊 底栏快捷胶囊** | 底栏 `✦ xx% · tok/s` 浮窗，快切深浅色/液态玻璃/壁纸，内置 `🧩 模块 / ⚠ 冲突` 直达入口 |
| **办公文档** | **📄 侧边栏 Office 实时预览** | 零依赖纯原生渲染 Word (`.docx`) / Excel (`.xlsx`) / PowerPoint (`.pptx`) / `.csv` / `.tsv`，支持三线表、多工作表搜索与改动自动刷新 |
| **系统工具** | **📂 文件右键定位** | 跨平台右键打开所在文件夹（Win Explorer / macOS Finder / Linux D-Bus 与多文件管理器回退）、默认程序打开、复制路径与多终端打开目录 |
| **网络系统** | **🌐 跨平台免 TUN & CLI 代理** | 支持 Windows / macOS / Linux 桌面与应用菜单免 TUN 启动器、云对话原生直通、CLI 代理包装脚本与直通测速 |
| **维护更新** | **🔄 GitHub 一键热更新** | 自动检测 GitHub Release（macOS/Linux 自动走系统代理）、SHA-256 校验、原子覆盖与免重启热重载 |

---

## 🤖 外部 CLI 子代理编排（DeepSeek Harness CLI）：进阶说明、接入教程、编排原理与实测对比

> [!WARNING]
> **⚠️ 进阶实验性功能 · 新手 / 小白强烈建议保持关闭（本功能默认关闭）！**
> - **新手 / 小白请勿开启**：接入外部 CLI 涉及本地客户端登录态、模型通道选择、沙箱读写权限与多智能体任务拆解，不熟悉 AI Agent / CLI 工具链很容易因为权限误设、模型通道异常或编排不当踩坑出各种 Bug，甚至耽误正常干活。
> - **适用人群**：仅推荐给**熟悉 AI 编程与 Agent 编排的进阶用户**——特别是**本身就在同时使用 DeepSeek Harness (DSH) 与 Antigravity 的玩家**，或有强烈**节省主模型 Token / 成本**需求的用户（可直接白嫖/复用你在 DSH 中反代接入的 **WorkBuddy 免费/低倍率模型池**）。
> - **速度与稳定性预期（叠甲说明）**：本功能目前仅处于**早期初步阶段（Early Preview）**，核心目标是**先把 Antigravity ↔ DeepSeek Harness CLI 的零侵入通道、会话硬开关与基础多角色编排打通**。开启后根据所选子模型速度、网络状态和任务拆解情况，**可能导致部分任务运行变慢、总耗时变长**，也可能出现子代理不触发或主模型编排走偏的情况。
> - **最佳实践建议**：若要用于正式任务，**强烈建议自己在 Prompt 提示词中明确编排子 Agent 的分工**（见下方第 2 节模板），不要完全依赖主模型盲猜，避免子代理不干活或主模型派错活耽误任务！

### 1. 零侵入接入 DeepSeek Harness CLI (`dsh`) 的完整原理

1. **自动探测桌面端内置 CLI（免全局安装、零黑窗弹窗）**：
   - 插件在 Windows 下自动检索运行进程、桌面/开始菜单快捷方式与常见盘符；在 macOS 下检索 `/Applications` 与 `~/Applications`；在 Linux 下检索 `/opt` 与 `PATH`（也支持面板手动填写自定义安装路径）。
   - 发现 DeepSeek Harness 桌面端 Bundle 后，通过 `ELECTRON_RUN_AS_NODE=1` + `--expose-internals` 直接加载其内置 `resources/app.asar` 中的 `cli.js`（同时兼容独立安装的 `dsh` CLI），全程 `shell: false` + `windowsHide: true`，彻底告别命令行黑窗闪烁。
2. **直接复用 DSH 中反代接入的 WorkBuddy 等模型目录与登录态（零凭据复制）**：
   - 只读解析 `~/.dsh/profiles/desktop/config.yaml`，自动识别你在 DeepSeek Harness 桌面端中**已反代 / 接入的全部模型通道**——包括 **WorkBuddy 反代模型池**（`workbuddy` 国内直连 / `workbuddy-global` 国际通道下的 `0x` 免费模型与低倍率 Flash 模型）、Qoder、DeepSeek 官方账号或自定义 OpenAI 兼容网关；
   - 每次派发时在本地配置目录生成动态 LF `--patch` 临时覆写（`dsh-headless-overlay.yml`），按选定模型按需挂载对应桌面连接器，**全程不读取或外传 `~/.dsh/.credentials.yaml` 中的明文密钥**（也支持无桌面端登录态时在面板单独配置本地 `DEEPSEEK_API_KEY`）。
3. **网络通道隔离 & 120s 防风控自动熔断**：
   - 国内直连通道（如 `workbuddy`）子进程自动剥离外部代理，避免绕道境外代理导致超时；本地回环网关自动补齐 `NO_PROXY`；
   - 一旦某通道返回 `401 / 403 / 429` 或限流风控信号，自动触发 **120 秒通道级熔断**，严禁高频循环重试。

---

### 2. 主模型如何编排多角色外部子代理？（三层架构 + 编码/单测并行实战）

```text
用户发出普通任务（无需在提示词中提子代理）
   │
   ▼
[Layer 1 · PreInvocation / PreToolUse Hook] (hooks/ext_subagent_hook.mjs)
   ├─ 开关 OFF ──▶ PreToolUse + MCP 双层硬拦截，100% 退回 Antigravity 原生工具/内置子代理
   └─ 开关 ON  ──▶ 自动向主模型注入直连 Lazy MCP 调用语法、4 角色策略、权限规则与并行协议
   │
   ▼
[Layer 2 · 主模型拆解与定契约] (Architect + Verifier)
   ├─ 仅做任务拆分、接口契约设计与最终验收，不亲自通读数千行大文件或手敲大段样板代码
   └─ 同一轮以 "async": true 并发派发最多 2 路 dsh_run（绕开 Antigravity 同步 MCP 串行锁）
   │
   ▼
[Layer 3 · MCP Server + Sidecar 桥接调度] (mcp/dsh_mcp_server.mjs + ext_subagent.mjs)
   ├─ 原子并发槽位 (cap=2) + 2 秒防风控错峰，两个 dsh 子进程在后台真正同时开跑
   ├─ 热会话自动粘性续接（同 role+model+permission 15 分钟内复用 session_id，KV 缓存命中 75%–95%）
   ├─ 140s 安全提前返回（早于宿主 180s MCP 硬超时）+ 软超时/步数上限热会话自动收口
   └─ 内联结果 >5.5KB 自动归档至 dsh-outputs/<jobId>.md，保持主模型上下文轻盈
```

#### 典型多子代理实战案例（以「编码实现 + 单元测试」为例）

当你需要新建一个多模块 CLI 工具并配套完整测试套件时，开启 **`workspace-write`** 或 **`danger-full-access`** 权限后，整个多智能体协作流程如下：

1. **主模型定契约（Architect）**：主模型先统一定义目录结构、模块边界、导出函数名与 CLI 参数契约（例如 `sanitizer.mjs` / `aggregator.mjs` / `cli.mjs` + `verify.test.mjs` 的精确接口），保证两个子代理写出来的代码与测试严丝合缝。
2. **双子代理真·并行分工（`coder` + `tester`）**：主模型在同一轮发出 2 个带 `"async": true` 的 `dsh_run`：
   - **子代理 #1（`🛠️ coder · 编码实现员`）**：在目标工作目录直接落盘编写 `sanitizer.mjs`、`aggregator.mjs`、`cli.mjs` 三个业务模块；
   - **子代理 #2（`🧪 tester · 单测审查员`）**：同步依据同一份接口契约，直接落盘编写覆盖边界用例的 `verify.test.mjs`；
   - 两路任务在 `<2s` 内即返回各自的 `job_id`，并在 Sidecar 内经 2 秒错峰真正同时执行，耗时从串行叠加 `t1 + t2` 压至并行 `max(t1, t2)`。
3. **写盘优先 + 紧凑回收**：`Write-Mode Disk-First` 纪律要求两个子代理直接在磁盘写文件并运行验证，**禁止把几十 KB 完整源码贴回正文**，只通过 `dsh_status(job_id, wait_seconds=60)` 回传 `<2,500` 字的文件清单、核心实现与测试输出。
4. **主模型一键验收（Verifier）**：主模型收到摘要后直接执行 `node --test` 跑通全套测试（若遇到细微边界差异由主模型精准修补），无需把全部代码重敲一遍；而在**多文件只读调研 / 安全审计**场景中，主模型则拆分成两路 `🔍 research` 子代理分组通读源码，并在终稿前对上榜的**每一条**高危风险并行做 45–60 行（含目标行前 ≥20 行守卫逻辑）小窗抽查，既大幅省流又杜绝断章取义误判。

#### 强烈推荐：用自己的 Prompt 显式编排子 Agent（防不触发 / 防编排跑偏）

虽然本插件支持自动触发，但在正式工程任务中，**强烈建议你在自己的提示词末尾直接写明子代理的分工边界**，避免子代理没启动或主模型编排错误耽误时间。可直接参考以下两段模板：

- **编码 + 单测双代理编排模板（记得先切 `workspace-write` / `danger-full-access`）**：
  ```text
  请你先定好目录结构与导出接口契约，然后用 dsh_run(async=true) 并行派发两个子代理：
  1. coder 子代理在目标目录直接落盘编写核心业务模块，只返回 <2000 字实现摘要（不要把完整源码贴回来）；
  2. tester 子代理按同一套接口契约直接落盘编写单元测试。
  两路完成后由你用 dsh_status 回收并亲自运行测试验收修复边界问题。
  ```
- **多文件源码调研编排模板（保持 `read-only`）**：
  ```text
  请将这批文件分成 2 组，用 dsh_run(async=true, role="research") 并行做只读调研，要求子代理只返回精简表格与带行号的证据摘录；你不要重复全文通读这些文件，仅对最终报告要列出的高危风险各做 1 次小范围代码抽查后汇总输出。
  ```

---

### 3. 真实双会话 A/B 省流与提速对比（零提示词引导子代理）

以下两组测试均在 **相同提示词（完全不提及子代理）** 下分别开启两个全新会话实测（对照组 A：关闭 DSH，纯主模型；实验组 B：开启 DSH，主模型自主决定拆解与派发，外部子代理使用 DeepSeek Harness 桌面端 `deepseek-v4.1-flash`）：

#### 场景一：多文件深度代码调研（只读分析 4 个核心模块，4,240+ 行源码）

| 指标 | 对照组 A（纯主模型） | 实验组 B（主模型 + DSH） | 实测变化 |
| --- | ---: | ---: | ---: |
| 🧠 主模型总 Token | `1.05M` | **`129.0K`** | **省 `921.7K` (`-87.7%`)** |
| 🧠 主模型新输入（非缓存） | `150.0K` | **`40.4K`** | **省 `109.6K` (`-73.0%`)** |
| 🧠 主模型输出 Token | `39.6K` | **`22.4K`** | **省 `17.2K` (`-43.4%`)** |
| 💵 主模型预估费用 | `$1.1839` | **`$0.4539`** | **省 `$0.7300` (`-61.7%`)** |
| ⏱ 端到端活跃用时 | `465.8s` | **`377.2s`** | **快 `88.6s` (`-19.0%`)** |
| 🔁 主模型请求 / 直调工具 | `10 次 / 24 工具` | **`3 次 / 2 工具`** | `-7 请求 / -22 工具` |
| 🤖 DSH 外部承担 | `0` | `2 任务 · 282.8K tok · 11 内部工具` | 输入缓存命中 **`75%`** |

#### 场景二：零依赖工程编码实现 + 单元测试（新建 4 个模块文件并跑通 `node --test`，开启可写/自动权限）

| 指标 | 对照组 A（纯主模型） | 实验组 B（主模型 + DSH） | 实测变化 |
| --- | ---: | ---: | ---: |
| 🧠 主模型总 Token | `751.9K` | **`584.7K`** | **省 `167.3K` (`-22.2%`)** |
| 🧠 主模型输出 Token | `49.7K` | **`24.3K`** | **省 `25.4K` (`-51.1%`)** |
| 💵 主模型预估费用 | `$1.0640` | **`$0.6639`** | **省 `$0.4001` (`-37.6%`)** |
| ⏱ 端到端活跃用时 | `917.1s` | **`701.5s`** | **快 `215.6s` (`-23.5%`)** |
| 🔁 主模型请求 / 直调工具 | `11 次 / 13 工具` | **`11 次 / 8 工具`** | `-5 直调工具` |
| 🤖 DSH 外部承担 | `0` | `2 任务 · 223.1K tok · 10 内部工具` | 输入缓存命中 **`86%`** |

> 💡 **为什么场景二必须切可写权限？** 若停留在 `read-only`（只读）权限做新建代码任务，DSH 无法落盘写文件与跑测试，只能把源码当纯文本返回再由主模型重敲一遍（反而倒亏 Token 与时间）；切到 `workspace-write` / `danger-full-access` 后，DSH 直接在磁盘编写文件并执行测试，只回传精简摘要，即可同时实现 **省费 `-37.6%` + 提速 `-23.5%`**。

---

### 4. 保姆级接入教程：如何连接 DeepSeek Harness CLI？（4 步打通）

> ❓ **为什么部分电脑安装完 AGY Beautify 就能直接连上？**  
> 因为如果这台电脑**本身已经安装并登录了 DeepSeek Harness 桌面端**，AGY Beautify 会自动探测桌面内置 CLI（免全局 `npm install`、零弹窗直调），并直接复用本机 `~/.dsh/` 里已经登录好的桌面端模型目录（含你通过 DSH 反代接入的 **WorkBuddy 模型池**）与鉴权态，所以无需再次登录。

如果你是首次接入，请严格按以下 **4 步**操作（**务必先确保 DeepSeek Harness 桌面端自己能对话**）：

1. **第 1 步：安装并登录 DeepSeek Harness 桌面端（前置条件）**
   - 在本机（Windows / macOS / Linux）下载安装并打开 **DeepSeek Harness 桌面应用**，完成账号登录；
   - 在 DeepSeek Harness 桌面端中配置/接入至少一个可用模型通道——例如**在 DSH 里反代接入的 WorkBuddy 免费/低倍率模型池**、DeepSeek 官方账号或自定义 OpenAI 兼容网关；
   - **关键验证**：先在 DeepSeek Harness 桌面端窗口里随便发一句“你好”，确认你准备调用的那个模型**在桌面端本身能正常回复**（桌面端连不通时，AGY Beautify 也无法调用）。
   - *无桌面端备选方案*：也可以单独安装 `dsh` CLI，然后在 AGY Beautify 面板的「🤖 子代理」页填写本机 `DEEPSEEK_API_KEY` 走 `deepseek-official` 官方通道（纯本地受限权限保存，绝不外传）。
2. **第 2 步：在 AGY Beautify 中确认 CLI 路径与模型目录**
   - 打开 Antigravity 右侧 **AGY Beautify →「🤖 子代理」** 页，查看顶部 **「CLI 检测状态」**：
     - 显示已检测到内置 CLI 即自动就绪；
     - 若桌面端装在自定义盘符/目录导致未自动找到，把 **DeepSeek Harness 安装目录** 或 **`resources/runtime/cli/bin/dsh.cmd`**（macOS / Linux 为 `dsh`）路径粘进 **「CLI 路径」** 后点刷新。
   - 在模型列表中选择你要使用的子模型（推荐筛选并选用 **DSH 反代的 WorkBuddy 0x 免费模型** 或高速低倍率 Flash 模型）。
3. **第 3 步：开启开关并执行「🧪 测试连通 (Ping)」**
   - 在侧边栏或当前对话底栏的 **`🤖 DSH`** 抽屉打开总开关 / 本会话开关；
   - 点击 **「🧪 测试连通 (Ping)」**，看到返回 **`PONG`** 且耗时正常，即表示 Antigravity ↔ DeepSeek Harness CLI 通道已完全打通！
   - *常见排查*：若 Ping 报鉴权/401/429，请先回到 DeepSeek Harness 桌面端刷新登录态或更换其他 WorkBuddy/免费模型（注意 401/429 会触发 120s 防风控冷却，可在面板手动点「重置熔断」）。
4. **第 4 步：按任务选好沙箱权限 + 用 Prompt 明确分工**
   - **代码调研 / 排错分析 / 代码审查**：保持默认 **`read-only`（只读）** 最安全；
   - **编码实现 / 编写单元测试**：务必切换为 **`workspace-write`（工作区可写）** 或 **`danger-full-access`（完全自动，可自跑 `node --test`）**，避免只读模式下出现“代码写两遍”导致反耗 Token 与耗时暴增；
   - 日常不再需要子代理时，在底栏 **`🤖 DSH`** 抽屉一键关闭即可 100% 物理拦截、恢复纯主模型模式。

---

## 实机预览

### 1. 深色 / 浅色液态玻璃主题

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/01_dark_liquid_glass.png" alt="深海液态 · 暗夜模式" />
      <p align="center">深海液态 · 暗夜模式</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/04_light_liquid_glass.png" alt="液态琉璃 · 浅色模式" />
      <p align="center">液态琉璃 · 浅色模式</p>
    </td>
  </tr>
</table>

### 2. 底栏快捷美化浮窗、配额重置倒计时 & 上下文自动压缩

<table>
  <tr>
    <td width="54%">
      <img src="docs/screenshots/03_quick_studio_compact.png" alt="快捷美化浮窗与上下文自动压缩进度条" />
      <p align="center">快捷美化 & 自动压缩进度条</p>
    </td>
    <td width="46%">
      <img src="docs/screenshots/08_quick_usage_updater.png" alt="用量速览、实时配额重置倒计时与一键更新" />
      <p align="center">用量速览、配额重置倒计时 & 检查更新</p>
    </td>
  </tr>
</table>

### 3. Gemini 星尘模型与思考强度滑条

<p align="center">
  <img src="docs/screenshots/02_gemini_starlight_picker.png" width="560" alt="Gemini 星尘模型滑条" />
</p>

### 4. 左侧全屏「Token 与美元监控台」（总览 / 调用明细 / 工具与耗时 / 全部会话）

<img src="docs/screenshots/05_monitor_overview.png" alt="监控台总览视图" />
<img src="docs/screenshots/06_monitor_insights.png" alt="监控台工具与耗时视图" />
<img src="docs/screenshots/07_monitor_sessions.png" alt="监控台全部会话视图" />

---

## 快速安装

### 方式一：Git Clone 直接安装（推荐）

**Windows (PowerShell)：**
```powershell
git clone https://github.com/hongyanmo/agy-beautify.git "$env:USERPROFILE\.gemini\config\plugins\agy-beautify"
```

**macOS / Linux：**
```bash
git clone https://github.com/hongyanmo/agy-beautify.git ~/.gemini/config/plugins/agy-beautify
```

### 方式二：下载 Release 压缩包手动安装

1. 前往本仓库 **Releases** 页面下载最新安装包 **`agy-beautify-v2.2.1.zip`**。
2. 解压到 Antigravity 插件目录，确保清单路径正确：
   - Windows: `%USERPROFILE%\.gemini\config\plugins\agy-beautify\plugin.json`
   - macOS / Linux: `~/.gemini/config/plugins/agy-beautify/plugin.json`
3. 打开 Antigravity 并在左侧 **「自定义 / 插件」** 中启用 **AGY Beautify**，首次启动会自动弹出 **3 步模块化 DIY 欢迎向导**。

---

## 免 TUN 代理 & CLI 代理（Windows / macOS / Linux 全支持）

Antigravity 底层 `language_server` 默认不读取系统代理，**AGY Beautify v2.0.0** 提供零侵入、零 VBS 依赖的三端免 TUN 方案：

- **桌面与应用菜单免 TUN 入口**：
  - **Windows**：纯原生 PowerShell 静默启动器（**零 `.vbs` 依赖**，支持 Win11 24H2+），自动生成 `Antigravity (免 TUN).lnk`（可选同步开始菜单）；
  - **macOS**：自动生成原生无终端 `Antigravity (免 TUN).app`（自动继承原生图标、`scutil --proxy` 实时探测系统代理，可选同步 `~/Applications`）；
  - **Linux**：自动生成标准 Freedesktop `Antigravity (免 TUN).desktop`（自动兼容 GNOME `gsettings` / KDE Plasma `kioslaverc`，自动设置 GNOME 桌面信任并可选同步 `~/.local/share/applications`）。
- **日常使用只需 2 步**：
  1. 代理软件保留普通 **「系统代理」**，**放心关闭 TUN / 增强模式**；
  2. 点击 **「⚡ 重启进入免 TUN 模式」**，或以后直接双击桌面 **`Antigravity (免 TUN)`** 图标即可畅连（系统代理模式下云对话原生直通）。
- **命令行 `agy` CLI 代理**：
  - 开启 **模式二** 同步用户/会话环境变量后新开终端即自动生效；
  - 若不想影响全局终端，可在 `侧边栏 → 代理功能` 一键复制单次代理命令，或直接调用零污染独立包装脚本：
    - Windows：`"%USERPROFILE%\.gemini\config\agy-beautify\proxy-launcher\agy-proxy.cmd" agy`
    - macOS / Linux：`~/.gemini/config/agy-beautify/proxy-launcher/agy-proxy.sh agy`
- **未打开 Antigravity 前一键生成桌面入口**：
  ```bash
  node ~/.gemini/config/plugins/agy-beautify/sidecars/beautify_hub/setup_notun.mjs
  ```

---

## 目录结构

```text
agy-beautify/
├── plugin.json                      # Antigravity 插件清单
├── hooks.json & hooks/              # 外部 CLI 子代理 PreInvocation / PreToolUse 硬开关与编排钩子
├── mcp_config.json & mcp/           # agy-dsh-subagent 本地 MCP 服务（dsh_run/status/stop/info）
├── assets/
│   ├── logo.svg                     # 插件图标
│   └── wallpapers/cyberpunk-neon-city.jpg  # 赛博霓虹夜城内置高清壁纸
├── skills/agy-beautify/SKILL.md     # Agent 技能描述
├── sidecars/beautify_hub/
│   ├── sidecar.json                 # Sidecar 注册配置
│   ├── server.mjs                   # 侧边栏服务、安全模式、一键卸载与 CDP 桥接
│   ├── injector.mjs                 # 页面实时注入引擎（13 模块 DIY/向导/液态玻璃/字体/DSH 抽屉/调用明细/思维链/防重压缩/汉化/右键）
│   ├── ext_subagent.mjs             # 外部 DeepSeek Harness CLI 子代理调度、热会话缓存、140s 安全早退、自动收口与协同分工监控引擎
│   ├── im_bridge.mjs                # 飞书 & 企业微信长连接、扫码绑定、交互卡片与后台静默遥控桥接
│   ├── qr_svg.mjs                   # 纯原生零依赖 ISO 二维码 SVG 生成器
│   ├── loopback_fetch.mjs           # 回环直连代理免疫层（绕过 HTTP_PROXY 与 Undici BAD_PORTS）
│   ├── conflict_detector.mjs        # 双层插件冲突检测与官方客户端版本/DOM 锚点健康自检
│   ├── telemetry.mjs                # 本地只读 SQLite 解析（Token/美元/纯解码速度/TTFT/任务完成门控/工作区与思维链）
│   ├── settings.mjs                 # 模块开关持久化、6 套预设方案、字体包与壁纸管理
│   ├── i18n_dict.mjs                # 简体中文界面词典
│   ├── office_preview.mjs           # 零依赖 Office 文档实时解析引擎（Word/Excel/PPT/CSV）
│   ├── path_utils.mjs               # 三端本地路径解析、文件定位与多终端启动
│   ├── updater.mjs                  # GitHub Release 检测、SHA-256 校验、纯 Node ZIP 兜底与原子热更新引擎
│   ├── proxy_bridge.mjs             # 三端免 TUN 与 CLI 代理桥接（零 VBS/云对话直通/CDP 修复/备份还原）
│   ├── setup_notun.mjs              # 独立脚本：未打开 Antigravity 前一键生成桌面免 TUN 入口
│   ├── ui_html.mjs & ui_script.mjs  # 侧边栏控制台界面（外观/子代理/远程/模块冲突/用量仪表/代理功能/右键定位）
│   └── beautify.test.mjs            # Node 原生单元测试（35 项全覆盖）
└── docs/screenshots/                # README 预览截图
```

---

## 运行单元测试

本插件使用 Node.js 内置测试模块，无需安装任何依赖：

```bash
node --test sidecars/beautify_hub/beautify.test.mjs
```

---

## 隐私与账号安全说明

- **零封号风险**：严格遵循官方插件/Sidecar 机制，**不修改** Antigravity 可执行文件与 `app.asar`、**不注入**任何 DLL/dylib、不读取或外传账号 Token/Cookie/API Key；配额仅通过官方本机回环接口低频缓存读取，不伪造高频接口请求。
- **100% 本地离线**：监控台所有 Token、美元、首字耗时、工具调用与会话数据均只读解析自本机 Antigravity SQLite 文件，绝不上传第三方服务器。
- **随时一键还原/卸载**：支持「一键安全模式」或「一键彻底卸载」，自动还原快捷方式与环境变量，零残留。

---

## License

[MIT License](LICENSE)
