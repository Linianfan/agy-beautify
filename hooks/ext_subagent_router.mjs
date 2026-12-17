import crypto from 'node:crypto';
import fs from 'node:fs';
import { withStateFileLock } from '../sidecars/beautify_hub/ext_subagent.mjs';

const OPT_OUT_RE = /(?:不要|不用|别|不许|禁止|不).{0,8}(?:外派|派给|交给|子代理|dsh|委派)|\b(?:do not|don't|never|no|without|avoid)\b.{0,24}\b(?:delegat\w*|subagents?|dsh(?:_run)?)\b/i;
const EXPLICIT_DELEGATE_RE = /(?:派给|交给|外派给?|让|叫|使用|调用|用)\s*(?:dsh(?:_run)?\b|deepseek\s*harness|外部子代理)|\b(?:use|call|via|delegate to|run with)\s+(?:dsh(?:_run)?|(?:the )?external subagent)\b/i;
const TOOL_QUESTION_RE = /(?:怎么|如何|何时|为什么).{0,10}(?:dsh|子代理)|(?:dsh|子代理).{0,12}(?:是什么|怎么用|干嘛的)|\b(?:what|how|when|why)\b.{0,32}\bdsh(?:_run)?\b/i;
const CONTINUITY_CRITICAL_RE = new RegExp(
  [
    '高质量|高标准|严谨|严格|精确|零误差|一丝不苟|不要断|不能断|别断|连续性|一气呵成|整体性',
    '仔细|细致|逐步|一步一步|全程跟|跟到底|自己来|亲自|你来把控|把控质量',
    '逐字节|对拍|一致性|回归|不回归|别回归|验收|复核|复核一遍|把关|审计到底',
    '配置冲突|互相打架|共存|依赖关系|调用链|上下文窗口|状态机|并发|时序',
    '接着|继续刚才|上一步|刚才那个|前面那个|刚改完|收尾|最后一步|紧接着',
    '\\b(strict|continuity|high quality|carefully|concurrency)\\b',
  ].join('|'),
  'i',
);

const SPEED_FIRST_RE = new RegExp(
  [
    '快速|快点|赶紧|马上|立刻|尽快|速度|省时间|省token|省 token|赶时间|效率优先',
    '大纲|任务书|执行计划|按这个改|照这个做|按清单|清单如下|步骤如下|计划如下',
    '批量|全部改|统一改|批量替换|批量重命名|机械|重复劳动|照抄|套模板',
    '跑测试|跑单测|全量测试|npm\\s+test|pytest|vitest|lint|构建|编译',
    '下载.{0,8}校验|校验.{0,8}哈希|算.{0,4}哈希|验证.{0,6}sha|sha256',
    '\\b(quickly|quick|batch|build|run (?:the )?tests?|bulk)\\b',
    '全仓|全量扫|扫一遍|遍历|找出所有|找所有|列出所有|统计所有',
  ].join('|'),
  'i',
);

const READ_ONLY_RE = /只读|(?:不要|不许|别|禁止|不得|不).{0,4}(?:改|写|编辑)|\bread[ -]only\b|\b(?:do not|don't|no|without)\s+(?:edit|write|modif|chang)/i;
const WRITE_RE = /改|修复|写入|新增|创建|重构|迁移|编写|实现|批量替换|重命名|更新|构建|编译|跑.{0,5}(?:单测|测试)|重测|复测|打包|发布|\b(edit|write|fix|refactor|migrate|scaffold|build|run (?:the )?tests?|pytest|vitest|npm\s+test)\b/i;
const DEBUG_RE = /bug|error|报错|异常|失败|排错|排查|根因|诊断|不起作用|不生效|没起作用|crash|debug|trace/i;
const TEST_RE = /测试|单测|pytest|vitest|npm\s+test|lint|test|重测|复测/i;

export function selectDifficulty(promptText) {
  const text = String(promptText || '').trim();
  if (!text || text.startsWith('/')) return 'neutral';
  if (OPT_OUT_RE.test(text)) return 'opt-out';
  if (TOOL_QUESTION_RE.test(text)) return 'neutral';
  if (EXPLICIT_DELEGATE_RE.test(text)) return 'explicit';
  if (CONTINUITY_CRITICAL_RE.test(text)) return 'continuity';
  if (SPEED_FIRST_RE.test(text)) return 'speed';
  if (/dsh|外部子代理/i.test(text) && DEBUG_RE.test(text)) return 'speed';
  return 'neutral';
}

export function resolveSmartMatrixRoute(promptText, state) {
  const difficulty = selectDifficulty(promptText);
  if (difficulty !== 'speed' && difficulty !== 'explicit') {
    return { difficulty, role: null, perm: null };
  }
  const canWrite = ['workspace-write', 'danger-full-access'].includes(state?.permissionMode);
  if (!canWrite || READ_ONLY_RE.test(promptText) || !WRITE_RE.test(promptText)) {
    return { difficulty, role: DEBUG_RE.test(promptText) ? 'debugger' : 'research', perm: 'read-only' };
  }
  return { difficulty, role: TEST_RE.test(promptText) ? 'tester' : 'coder', perm: 'workspace-write' };
}

export function buildSmartMatrixInstruction(promptText, state, { convId = '', cwd = '' } = {}) {
  const route = resolveSmartMatrixRoute(promptText, state);
  if (route.difficulty === 'opt-out' || route.difficulty === 'continuity') {
    return { route, systemMessage: '' };
  }
  if (!promptText) {
    return { route, systemMessage: '[dsh-route] 本轮必须做难度×需求判定。缺少用户输入时保留当前任务范围，不主动转派。' };
  }
  const hint = route.difficulty === 'explicit'
    ? '用户显式指定外部子代理，仍须遵守任务范围和权限上限。'
    : route.difficulty === 'speed'
      ? '命中速度或执行计划提示，仍需做难度×需求判定。'
      : '本轮必须做难度×需求判定。';
  const args = {
    role_id: route.role || 'research',
    permission_mode: route.perm || 'read-only',
    ...(convId && { conversation_id: convId }),
    ...(cwd && { cwd }),
  };
  const systemMessage = [
    `[dsh-route] ${hint}判定必须由主模型做，按用户语言简述结果。`,
    '【派单】核心难点=主模型负责｜外围=派给外部子代理或不派｜需求=质量或速度',
    '核心难点与高连续性工作留在主模型。只有具备明确的执行计划，才考虑拆分外围任务。',
    '外围调研只读。外围执行要质量则检查能否保质，要速度则检查能否提速。',
    '保质四项全勾才算：范围与验收明确、无需关键判断、可独立验证、不依赖隐含上下文。',
    '提速三项全勾才算：节省时间超过交接成本、有足够工作量、无法用几条命令直接完成。少勾一项 → 不派。',
    `若决定外派，用 dsh_run，补充具体 task 与验收标准。建议参数：${JSON.stringify(args)}`,
  ].join('\n');
  return { route, systemMessage };
}

function isReplay(storePath, convId, step, prompt) {
  const digest = value => crypto.createHash('sha256').update(value).digest('hex').slice(0, 24);
  const id = digest(convId);
  const fingerprint = digest(JSON.stringify([step, prompt]));
  try {
    return withStateFileLock(storePath, () => {
      let records = {};
      if (fs.existsSync(storePath)) {
        try {
          records = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
        }
      }
      const now = Date.now();
      const recent = Object.entries(records || {}).filter(([, entry]) =>
        Number.isFinite(entry?.time) && entry.time <= now && now - entry.time < 20 * 60_000);
      const store = Object.fromEntries(recent.slice(-80));
      if (store[id]?.fingerprint === fingerprint) return true;
      delete store[id];
      store[id] = { fingerprint, time: now };
      fs.writeFileSync(storePath, JSON.stringify(Object.fromEntries(Object.entries(store).slice(-80))), { mode: 0o600 });
      return false;
    });
  } catch (error) {
    console.error('[smart-matrix] Replay cache unavailable:', error.code || error.name);
    return false;
  }
}

export function routeSmartMatrixTurn(input, state, { dedupPath } = {}) {
  const silent = { route: null, systemMessage: '' };
  if (input?.hookEventName !== 'PreInvocation') return silent;
  const hasInvocation = Number.isSafeInteger(input.invocationNum) && input.invocationNum >= 0;
  if (hasInvocation && input.invocationNum !== 0) return silent;

  const convId = String(input.conversationId || '').trim();
  const cwd = String(input.cwd || (Array.isArray(input.workspacePaths) ? input.workspacePaths[0] : '') || '').trim();
  const raw = input.lastUserInput ?? input.prompt ?? input.userPrompt;
  const prompt = typeof raw === 'string' ? raw.trim() : '';
  const step = input.initialNumSteps;
  if (!hasInvocation && dedupPath && convId && Number.isSafeInteger(step) && step >= 0
      && isReplay(dedupPath, convId, step, prompt)) return silent;
  return buildSmartMatrixInstruction(prompt, state, { convId, cwd });
}
