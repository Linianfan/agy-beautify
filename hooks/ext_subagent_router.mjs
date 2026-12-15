import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Difficulty x Demand Smart-Matrix Router for agy-beautify External Subagent.
 *
 * Design principles:
 * 1. Continuity-critical / high-quality tasks never auto-delegate to an external
 *    subagent (avoiding context breaks), and PreToolUse never blocks main-model tools.
 * 2. Speed-first / well-specified peripheral tasks get role/permission hints,
 *    while still requiring the main model to verify the difficulty x demand matrix.
 * 3. Neutral tasks inject the checkable matrix once per turn so the main model
 *    decides explicitly and outputs a concise auditable routing line.
 */

const TURN_TTL_MS = 20 * 60 * 1000;

/* ------------------------------------------------------------------ Intent classification */

const OPT_OUT_RE = /(不用|不要用|别用|别派|自己做|别交给|不派|亲自).{0,6}(dsh|外部子代理|子代理)|不要.{0,6}子代理/i;
const LIVE_PROXY_RE = /(flclash|clash|mihomo|代理规则|出口规则|节点测速|tun模式)/i;
const EXPLICIT_DELEGATE_RE = /(派给|交给|外派给?|让|叫|使用|(?<![调使利通应])用)\s*(dsh|deepseek\s*harness|外部子代理)|dsh_run|调用\s*dsh\s*(来|帮|去|跑|查|改|写|修|测)|run\s+(?:this|it|tasks?)\s+(?:via|with|on)\s+dsh/i;
const META_DSH_RE = /(关于.{0,8}dsh|调用\s*dsh.{0,6}插件|dsh\s*插件|插件市场|没起作用|不起作用|不生效|有关系吗|怎么填|怎么用|是什么|啥意思|什么条件|干嘛的)/i;
const BROKEN_META_RE = /(没起作用|不起作用|不生效|报错|失败|坏了|为什么不行|跑不通|大问题)/i;

const CONTINUITY_CRITICAL_RE = new RegExp(
  [
    '高质量|高标准|严谨|严格|精确|零误差|一丝不苟|不要断|不能断|别断|连续性|一气呵成|整体性',
    '仔细|细致|逐步|一步一步|全程跟|跟到底|自己来|亲自|你来把控|把控质量',
    '逐字节|对拍|一致性|回归|不回归|别回归|验收|复核|复核一遍|把关|审计到底',
    '配置冲突|互相打架|共存|依赖关系|调用链|上下文窗口|状态机|并发|时序',
    '接着|继续刚才|上一步|刚才那个|前面那个|刚改完|收尾|最后一步|紧接着',
    '不要外派|别外派|不用外派|不要派给|别派给|不要交给|别交给',
  ].join('|'),
  'i',
);

const SPEED_FIRST_RE = new RegExp(
  [
    '快速|快点|赶紧|马上|立刻|尽快|速度|省时间|省token|省 token|赶时间|效率优先',
    '大纲|任务书|worker-task|按这个改|照这个做|按清单|清单如下|步骤如下|计划如下',
    '批量|全部改|统一改|批量替换|批量重命名|机械|重复劳动|照抄|套模板',
    '跑测试|跑单测|全量测试|npm\\s+test|pytest|vitest|lint|构建|编译|build',
    '下载.{0,8}校验|校验.{0,8}哈希|算.{0,4}哈希|验证.{0,6}sha|sha256',
    '全仓|全量扫|扫一遍|遍历|找出所有|找所有|列出所有|统计所有',
  ].join('|'),
  'i',
);

const READONLY_HINT_RE = /(只读|排查|排错|审计|分析|检查|找|扫描|根因|日志|诊断|不起作用|不生效|没起作用|audit|scan|investigate|debug|trace|grep|review)/i;
const WRITE_HINT_RE = /(改|修改|修复|写入|新增|创建|重构|迁移|脚手架|编写|实现|写个|写一个|跑.{0,4}测试|单测|批量|加到|更新到|重测|复测|打包|发布|edit|write|fix|refactor|migrate|scaffold|test|build)/i;
const DEBUG_HINT_RE = /(bug|error|报错|异常|失败|排错|排查|根因|诊断|不起作用|不生效|没起作用|crash|debug|trace)/i;
const TEST_HINT_RE = /(测试|单测|pytest|vitest|npm\s+test|lint|test|重测|复测)/i;
const VISUAL_PROMPT_RE = /(提示词|写故事|写文案|生图|审图|看图|放大一下|换壁纸|风格)/;
const CODE_BATCH_RE = /(批量|脚本|代码|测试|日志|校验|哈希|\.(py|js|mjs|ts|json|ps1)|batch|script)/i;
const PURE_QUESTION_RE = /(干嘛的|是什么|啥意思|什么区别|什么条件|怎么填|怎么用|为什么|能不能|行不行)[？?]?$/;
const ACTION_VERB_RE = /(改|写|修|删|跑|执行|扫描|排查|诊断|测试|构建|编译|重构|迁移|下载|校验|统计|审计|加到|更新|重测|复测|audit|scan|debug|refactor|test|build|run|fix)/i;

/* ------------------------------------------------------------------ Difficulty & Route */

export function selectDifficulty(promptText) {
  const text = String(promptText || '').trim();
  if (!text) return 'neutral';
  if (text.startsWith('/')) return 'neutral';
  if (OPT_OUT_RE.test(text)) return 'opt-out';
  if (LIVE_PROXY_RE.test(text)) return 'opt-out';
  if (EXPLICIT_DELEGATE_RE.test(text)) return 'explicit';

  if (CONTINUITY_CRITICAL_RE.test(text)) return 'continuity';
  if (SPEED_FIRST_RE.test(text)) return 'speed';

  if (META_DSH_RE.test(text) && !BROKEN_META_RE.test(text) && !ACTION_VERB_RE.test(text)) return 'neutral';
  if (PURE_QUESTION_RE.test(text) && !ACTION_VERB_RE.test(text)) return 'neutral';
  if (VISUAL_PROMPT_RE.test(text) && !CODE_BATCH_RE.test(text)) return 'neutral';

  if (META_DSH_RE.test(text) && BROKEN_META_RE.test(text)) return 'speed';

  return 'neutral';
}

export function resolveSmartMatrixRoute(promptText, state) {
  const text = String(promptText || '').trim();
  const difficulty = selectDifficulty(text);
  if (difficulty === 'opt-out' || difficulty === 'continuity' || difficulty === 'neutral') {
    return { difficulty, role: null, perm: null, reason: null };
  }

  const mode = String(state?.orchestrationMode || 'smart-matrix').trim();
  const ceiling = String(state?.permissionMode || 'read-only').trim();
  const isReadOnlyCeiling = ceiling === 'read-only';
  const wantReadOnly = isReadOnlyCeiling || (READONLY_HINT_RE.test(text) && !WRITE_HINT_RE.test(text));

  let role;
  if (wantReadOnly) role = DEBUG_HINT_RE.test(text) ? 'debugger' : 'research';
  else role = TEST_HINT_RE.test(text) ? 'tester' : 'coder';
  const perm = wantReadOnly ? 'read-only' : 'workspace-write';

  const reason =
    difficulty === 'explicit'
      ? '显式指定 DSH'
      : META_DSH_RE.test(text) && BROKEN_META_RE.test(text)
        ? 'DSH 自身异常诊断'
        : '速度优先 / 大纲已明确';

  return { difficulty, role, perm, reason, mode, ceiling };
}

/* ------------------------------------------------------------------ Dedup state */

export function getSmartMatrixDedupPath() {
  const base = process.env.AGY_BEAUTIFY_DATA_DIR || os.tmpdir();
  return path.join(base, 'agy-beautify-smart-matrix-state.json');
}

function readTurnStore(storePath) {
  try {
    if (!fs.existsSync(storePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTurnStore(storePath, store) {
  const keys = Object.keys(store);
  if (keys.length > 80) {
    for (const k of keys.slice(0, keys.length - 80)) delete store[k];
  }
  try {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    fs.writeFileSync(storePath, JSON.stringify(store), 'utf8');
  } catch {}
}

function sha24(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').slice(0, 24);
}

/* ------------------------------------------------------------------ Message builders */

function buildSpeedMessage(route, convId, cwd) {
  const cwdPart = cwd ? `, "cwd":"${cwd.replace(/\\/g, '\\\\')}"` : '';
  const convPart = convId ? `, "conversation_id":"${convId}"` : '';
  return (
    `[dsh-route] 关键词命中「速度/大纲已明确」→ **仍需做难度×需求判定**，并在回复开头声明：\n` +
    `【派单】核心难点=<...> 主模型做｜外围=<...> 派 dsh / 不派｜需求=质量/速度\n\n` +
    `关键词命中不等于可以外派。核心难点必须主模型做；只有已明确的外围部分（路径 + 验收命令 + 不需判断）才可派。\n` +
    `「能保质」四项全勾才算；「能提速」三项全勾才算。少勾一项 → 不派。\n\n` +
    `推荐签名：call_mcp_tool(ServerName="agy-beautify_agy-dsh-subagent", ToolName="dsh_run", ` +
    `Arguments={"task":"<目标+范围红线+验收+两败止损>", "role_id":"${route.role}", ` +
    `"permission_mode":"${route.perm}"${cwdPart}${convPart}, "context_files":[...], ` +
    `"output_format":"bullets", "max_output_chars":2500, "acceptance_criteria":"..."})`
  );
}

function buildExplicitMessage(route, convId, cwd) {
  const cwdPart = cwd ? `, "cwd":"${cwd.replace(/\\/g, '\\\\')}"` : '';
  const convPart = convId ? `, "conversation_id":"${convId}"` : '';
  return (
    `[dsh-route] 用户显式指定 DSH → **本轮必须外派**。\n` +
    `推荐签名：call_mcp_tool(ServerName="agy-beautify_agy-dsh-subagent", ToolName="dsh_run", ` +
    `Arguments={"task":"<目标+范围红线+验收+两败止损>", "role_id":"${route.role}", ` +
    `"permission_mode":"${route.perm}"${cwdPart}${convPart}, "context_files":[...], ` +
    `"output_format":"bullets", "max_output_chars":2500, "acceptance_criteria":"..."})`
  );
}

function buildNeutralMessage(state) {
  const permHint = String(state?.permissionMode || 'read-only') === 'read-only'
    ? 'read-only'
    : 'read-only|workspace-write';
  return (
    `[dsh-route] **本轮必须做难度×需求判定**，并在回复开头一行声明结果：\n` +
    `【派单】核心难点=<...> 主模型做｜外围=<...> 派 dsh / 不派｜需求=质量/速度\n\n` +
    `判定矩阵（填表，不得跳过）：\n` +
    `                    | 要质量              | 要速度\n` +
    `外围执行            | 派发能保质 → 派    | 派发能提速 → 派\n` +
    `外围调研            | 派（只读零风险）    | 派（并行省时）\n` +
    `核心难点·方法论     | 主模型做（不派）    | 主模型做（不派）\n` +
    `核心难点·执行       | 主模型做（不派）    | 主模型做（不派）\n\n` +
    `「能保质」四项全勾才算：任务已明确（路径+验收命令）/ 不需我判断 / 结果可用 1 条命令验证 / 不依赖我的记忆\n` +
    `「能提速」三项全勾才算：省下时间 > 重建上下文开销 / 量级够大（≥3 文件或≥1 子流程）/ 不是 1-3 条命令能解决\n` +
    `少勾一项 → 不派。\n\n` +
    `核心难点可拆：方法论主模型做；若方法论已写进 worker-task.md，剩下的机械执行可按矩阵判定。\n` +
    `外部判定器拿不到「刚才做了什么、难点在哪」，所以判定必须由主模型做；hook 只负责强制它做。\n\n` +
    `外派签名：call_mcp_tool(ServerName="agy-beautify_agy-dsh-subagent", ToolName="dsh_run", ` +
    `Arguments={"task":"<目标+范围红线+验收+两败止损>", "role_id":"research|coder|debugger|tester", ` +
    `"permission_mode":"${permHint}", "context_files":[...], "output_format":"bullets", ` +
    `"max_output_chars":2500, "acceptance_criteria":"..."})\n` +
    `权限上限是硬约束：permission_mode 为 read-only 时一律降级为只读。`
  );
}

export function buildSmartMatrixInstruction(promptText, state, { convId = '', cwd = '' } = {}) {
  const route = resolveSmartMatrixRoute(promptText, state);
  if (route.difficulty === 'opt-out' || route.difficulty === 'continuity') {
    return { route, systemMessage: '' };
  }
  if (route.difficulty === 'explicit') {
    return { route, systemMessage: buildExplicitMessage(route, convId, cwd) };
  }
  if (route.difficulty === 'speed') {
    return { route, systemMessage: buildSpeedMessage(route, convId, cwd) };
  }
  return { route, systemMessage: buildNeutralMessage(state) };
}

/* ------------------------------------------------------------------ Turn handler */

export function routeSmartMatrixTurn(payload, state, opts = {}) {
  const input = payload && typeof payload === 'object' ? payload : {};
  const event = String(input.hookEventName || 'PreInvocation').trim();
  const convId = String(input.conversationId || '').trim();
  const cwd = String(input.cwd || (Array.isArray(input.workspacePaths) ? input.workspacePaths[0] : '') || '').trim();
  const storePath = opts.dedupPath || getSmartMatrixDedupPath();
  const store = readTurnStore(storePath);
  const now = Date.now();

  if (event === 'Stop') {
    if (!input.continuationActive && convId && store[convId]) {
      delete store[convId];
      writeTurnStore(storePath, store);
    }
    return { route: null, systemMessage: '' };
  }

  if (event === 'PreToolUse') {
    return { decision: 'allow' };
  }
  if (event === 'PostToolUse') {
    return {};
  }
  if (event !== 'PreInvocation' && input.hookEventName) {
    return { route: null, systemMessage: '' };
  }

  const prompt = String(input.lastUserInput || input.prompt || input.userPrompt || '').trim();
  const promptHash = prompt ? sha24(prompt) : '__empty__';

  let turn = convId && store[convId] && typeof store[convId] === 'object' ? store[convId] : null;
  if (turn && turn.updatedAt && now - Number(turn.updatedAt) > TURN_TTL_MS) turn = null;

  if (!opts.skipDedup && turn && turn.turnHash === promptHash) {
    return { route: null, systemMessage: '' };
  }

  const built = buildSmartMatrixInstruction(prompt, state, { convId, cwd });

  if (convId && !opts.skipDedup) {
    store[convId] = { turnHash: promptHash, difficulty: built.route.difficulty, updatedAt: now };
    writeTurnStore(storePath, store);
  }

  return built;
}
