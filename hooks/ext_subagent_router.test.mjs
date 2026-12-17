import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  resolveSmartMatrixRoute,
  routeSmartMatrixTurn,
  selectDifficulty,
} from './ext_subagent_router.mjs';

const baseState = {
  moduleEnabled: true,
  globalEnabled: true,
  sessionOverrides: {},
  orchestrationMode: 'smart-matrix',
  permissionMode: 'danger-full-access',
};

function withStore(fn) {
  const tmpStore = path.join(os.tmpdir(), `agy-smart-matrix-test-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  try {
    fn(tmpStore);
  } finally {
    try { fs.unlinkSync(tmpStore); } catch {}
  }
}

test('selectDifficulty: 质量优先 / 高连续性任务 → continuity（不外派）', () => {
  for (const p of [
    '这个要高质量，不要断',
    '仔细点，一气呵成做完',
    '继续刚才那个配置的收尾',
    '逐字节对拍一下',
    '两个插件配置冲突，帮我理清依赖关系',
    '要严谨，零误差',
    '你亲自把控',
  ]) {
    assert.equal(selectDifficulty(p), 'continuity', `应判为 continuity: ${p}`);
  }
});

test('selectDifficulty: 速度优先 / 已有清晰大纲 → speed（可自由外派）', () => {
  for (const p of [
    '快速把这两个文件批量替换',
    '按这个大纲改，任务书我写好了',
    '跑一下全量测试',
    '全仓扫一遍找出所有 TODO',
    '下载后校验哈希',
    '批量重命名这批文件',
  ]) {
    assert.equal(selectDifficulty(p), 'speed', `应判为 speed: ${p}`);
  }
});

test('selectDifficulty: 质量优先压过速度优先（同时命中时以连续性为准）', () => {
  assert.equal(selectDifficulty('快速做完，但要高质量不要断'), 'continuity');
  assert.equal(selectDifficulty('批量改，但仔细点别回归'), 'continuity');
});

test('selectDifficulty: 显式点名外派最高优先', () => {
  assert.equal(selectDifficulty('派给 dsh 跑'), 'explicit');
  assert.equal(selectDifficulty('用 dsh 帮我查一遍'), 'explicit');
  assert.equal(selectDifficulty('派给 dsh，要高质量'), 'explicit');
});

test('selectDifficulty: opt-out 中英文拒绝外派 → 完全静默', () => {
  assert.equal(selectDifficulty('不用 dsh'), 'opt-out');
  assert.equal(selectDifficulty('不要用外部子代理'), 'opt-out');
  assert.equal(selectDifficulty('不要外派'), 'opt-out');
});

test('selectDifficulty: 纯提问 / 元问题 / 视觉类 / 空 → neutral（注入自检判据）', () => {
  assert.equal(selectDifficulty('dsh 插件是干嘛的？'), 'neutral');
  assert.equal(selectDifficulty('这个和那个有什么区别？'), 'neutral');
  assert.equal(selectDifficulty('帮我写个提示词'), 'neutral');
  assert.equal(selectDifficulty(''), 'neutral');
  assert.equal(selectDifficulty('/some-command'), 'neutral');
});

test('selectDifficulty: DSH 自身坏了 → speed（值得派 debugger 诊断）', () => {
  assert.equal(selectDifficulty('你做的 dsh 插件完全没起作用'), 'speed');
});

test('resolveSmartMatrixRoute: 只读任务 → research/debugger + read-only', () => {
  const r = resolveSmartMatrixRoute('快速排查这个报错根因', baseState);
  assert.equal(r.difficulty, 'speed');
  assert.equal(r.role, 'debugger');
  assert.equal(r.perm, 'read-only');
});

test('resolveSmartMatrixRoute: 写任务 → coder/tester + workspace-write', () => {
  const r = resolveSmartMatrixRoute('快速批量改这批配置', baseState);
  assert.equal(r.difficulty, 'speed');
  assert.equal(r.role, 'coder');
  assert.equal(r.perm, 'workspace-write');

  const t = resolveSmartMatrixRoute('快速跑一下单测', baseState);
  assert.equal(t.role, 'tester');
});

test('resolveSmartMatrixRoute: continuity / opt-out / neutral → 不给 role/perm 推荐', () => {
  for (const p of ['要高质量不要断', '不用 dsh', 'dsh 是干嘛的？']) {
    const r = resolveSmartMatrixRoute(p, baseState);
    assert.equal(r.role, null, `不应给 role: ${p}`);
    assert.equal(r.perm, null, `不应给 perm: ${p}`);
  }
});

test('resolveSmartMatrixRoute: read-only ceiling 强制降级为只读', () => {
  const r = resolveSmartMatrixRoute('快速批量改这批配置', { ...baseState, permissionMode: 'read-only' });
  assert.equal(r.perm, 'read-only');
});

test('PreInvocation (invocationNum): 仅 invocationNum=0 注入且零落盘，续调 >0 静默，下一轮可重复触发', () => {
  withStore((store) => {
    const turn1 = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-inv', invocationNum: 0, lastUserInput: '快速批量改这批配置' },
      baseState,
      { dedupPath: store },
    );
    assert.match(turn1.systemMessage, /仍需做难度×需求判定/);
    assert.match(turn1.systemMessage, /【派单】/);
    assert.match(turn1.systemMessage, /"role_id":"coder"/);
    assert.equal(fs.existsSync(store), false, 'invocationNum 路径不应写盘，也无需 Stop hook');

    const followUp = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-inv', invocationNum: 1, lastUserInput: '快速批量改这批配置' },
      baseState,
      { dedupPath: store },
    );
    assert.equal(followUp.systemMessage, '');

    const turn2SamePrompt = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-inv', invocationNum: 0, lastUserInput: '快速批量改这批配置' },
      baseState,
      { dedupPath: store },
    );
    assert.match(turn2SamePrompt.systemMessage, /仍需做难度×需求判定/);

    const turn3EmptyPrompt = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-inv', invocationNum: 0 },
      baseState,
      { dedupPath: store },
    );
    assert.match(turn3EmptyPrompt.systemMessage, /本轮必须做难度×需求判定/);
  });
});

test('PreInvocation: explicit 指明外派意愿，仍受权限限制', () => {
  const out = routeSmartMatrixTurn(
    { hookEventName: 'PreInvocation', conversationId: 'c-exp', invocationNum: 0, lastUserInput: '派给 dsh 跑一下' },
    baseState,
  );
  assert.match(out.systemMessage, /显式指定外部子代理/);
});

test('PreInvocation: neutral 强制 LLM 判定并声明', () => {
  for (const p of ['dsh 插件是干嘛的？', '这个和那个有什么区别？', '帮我写个提示词', '随便聊聊']) {
    const out = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: `c-n-${p.length}`, invocationNum: 0, lastUserInput: p },
      baseState,
    );
    const msg = out.systemMessage;
    assert.ok(msg.length > 0, `neutral 应强制判定: ${p}`);
    assert.match(msg, /本轮必须做难度×需求判定/);
    assert.match(msg, /【派单】核心难点=/);
    assert.match(msg, /外围执行/);
    assert.match(msg, /核心难点与高连续性工作留在主模型/);
    assert.match(msg, /外围调研/);
    assert.match(msg, /四项全勾才算/);
    assert.match(msg, /三项全勾才算/);
    assert.match(msg, /少勾一项 → 不派/);
    assert.match(msg, /明确的执行计划/);
    assert.match(msg, /要质量[\s\S]*要速度/);
    assert.match(msg, /判定必须由主模型做/);
  }
});

test('PreInvocation: continuity 与 opt-out 零注入', () => {
  for (const p of ['要高质量，不要断', '继续刚才那个的收尾', '不用 dsh', '不要外派']) {
    const out = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: `c-q-${p.length}`, invocationNum: 0, lastUserInput: p },
      baseState,
    );
    assert.equal(out.systemMessage, '', `continuity/opt-out 不应注入: ${p}`);
  }
});

test('PreInvocation (fallback 无 invocationNum): 同一步同 prompt 去重，换 prompt 立即生效', () => {
  withStore((store) => {
    const p1 = { hookEventName: 'PreInvocation', conversationId: 'c-dedupe', initialNumSteps: 1, lastUserInput: '快速批量改这批配置' };
    assert.ok(routeSmartMatrixTurn(p1, baseState, { dedupPath: store }).systemMessage.length > 0);
    assert.equal(routeSmartMatrixTurn(p1, baseState, { dedupPath: store }).systemMessage, '');

    const p2 = { hookEventName: 'PreInvocation', conversationId: 'c-dedupe', initialNumSteps: 1, lastUserInput: '跑一下全量测试' };
    assert.ok(routeSmartMatrixTurn(p2, baseState, { dedupPath: store }).systemMessage.length > 0);
  });
});

test('PreInvocation (fallback 无 invocationNum 且缺 lastUserInput): 空输入不吞后续轮次', () => {
  withStore((store) => {
    const emptyTurn1 = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-empty-no-inv' },
      baseState,
      { dedupPath: store },
    );
    const emptyTurn2 = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-empty-no-inv' },
      baseState,
      { dedupPath: store },
    );
    assert.match(emptyTurn1.systemMessage, /本轮必须做难度×需求判定/);
    assert.match(emptyTurn2.systemMessage, /本轮必须做难度×需求判定/, '缺 lastUserInput 时绝不能吞掉后续轮次');
    assert.equal(fs.existsSync(store), false, '缺 prompt 且无 initialNumSteps 时不应污染去重文件');

    const s1 = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-empty-steps', initialNumSteps: 0 },
      baseState,
      { dedupPath: store },
    );
    const s1Dup = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-empty-steps', initialNumSteps: 0 },
      baseState,
      { dedupPath: store },
    );
    const s2 = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-empty-steps', initialNumSteps: 4 },
      baseState,
      { dedupPath: store },
    );
    assert.ok(s1.systemMessage.length > 0);
    assert.equal(s1Dup.systemMessage, '');
    assert.ok(s2.systemMessage.length > 0);
  });
});

test('非 PreInvocation 事件由 ext_subagent_hook 统一承接，router 直接返回空结果', () => {
  for (const hookEventName of ['PreToolUse', 'PostToolUse', 'Stop', 'SessionStart']) {
    const out = routeSmartMatrixTurn({ hookEventName, conversationId: 'c-other' }, baseState);
    assert.deepEqual(out, { route: null, systemMessage: '' });
  }
});

test('PreInvocation: legacy steps identify replays, never a whole turn or a prompt', () => {
  withStore(dedupPath => {
    const input = { hookEventName: 'PreInvocation', conversationId: 'repeat', lastUserInput: '继续' };
    const send = extra => routeSmartMatrixTurn({ ...input, ...extra }, baseState, { dedupPath }).systemMessage;
    assert.ok(send({}));
    assert.ok(send({}));
    assert.equal(fs.existsSync(dedupPath), false);
    assert.ok(send({ initialNumSteps: 0 }));
    assert.equal(send({ initialNumSteps: 0 }), '');
    assert.ok(send({ initialNumSteps: 5 }));
    assert.ok(send({ initialNumSteps: 5, conversationId: 'child' }));
    assert.ok(send({ initialNumSteps: 5, lastUserInput: '再试一次' }));
    assert.doesNotMatch(fs.readFileSync(dedupPath, 'utf8'), /继续|再试一次/);
    fs.writeFileSync(dedupPath, '[]');
    assert.ok(send({ initialNumSteps: 8 }));
    assert.equal(send({ initialNumSteps: 8 }), '');
  });
});

test('PreInvocation: missing event, blank common input and malformed counters', () => {
  withStore(dedupPath => {
    const send = extra => routeSmartMatrixTurn({
      conversationId: 'nested', hookEventName: 'PreInvocation', initialNumSteps: 1,
      lastUserInput: '', prompt: '派给 dsh 改代码', ...extra,
    }, baseState, { dedupPath });
    assert.equal(send({ hookEventName: undefined }).systemMessage, '');
    assert.equal(send({ invocationNum: 0 }).route.difficulty, 'neutral');
    assert.equal(send({ invocationNum: 2 }).systemMessage, '');
    assert.equal(fs.existsSync(dedupPath), false);
    assert.ok(send({ invocationNum: -1 }).systemMessage);
    assert.equal(send({ invocationNum: null }).systemMessage, '');
  });
});

test('Recommendations respect explicit read-only intent and the permission ceiling', () => {
  for (const prompt of ['快速只读审查这批测试，禁止修改', 'quickly review tests, read-only', '全仓扫描所有日志']) {
    const route = resolveSmartMatrixRoute(prompt, baseState);
    assert.equal(route.perm, 'read-only', prompt);
  }
  assert.equal(resolveSmartMatrixRoute('快速改代码', { permissionMode: 'unknown' }).perm, 'read-only');
  assert.equal(selectDifficulty('Do not use dsh_run. Run tests locally.'), 'opt-out');
  assert.equal(selectDifficulty('不要外派，dsh_run 要怎么用？'), 'opt-out');
  assert.equal(selectDifficulty('What is dsh_run?'), 'neutral');
  assert.equal(selectDifficulty('怎么用 dsh_run？'), 'neutral');
  assert.equal(selectDifficulty('quickly build with strict continuity'), 'continuity');
});

test('Routing hints use the common MCP tool without forcing a provider or raw path', () => {
  for (const backend of ['deepseek-harness', 'codex-cli', 'openai-api']) {
    for (const lastUserInput of ['快速批量改代码', '派给外部子代理排查', '继续']) {
      const out = routeSmartMatrixTurn({
        hookEventName: 'PreInvocation', invocationNum: 0, lastUserInput,
        cwd: 'quoted"workspace', conversationId: 'quoted"conversation',
      }, { ...baseState, backend });
      assert.match(out.systemMessage, /dsh_run/);
      assert.doesNotMatch(out.systemMessage, /\bdsh\b(?!-route)|quoted"|\.md\b|必须外派/i);
      const args = JSON.parse(out.systemMessage.split('建议参数：').at(-1));
      assert.equal(args.conversation_id, 'quoted"conversation');
      assert.equal(args.cwd, 'quoted"workspace');
      assert.ok(['research', 'coder', 'debugger', 'tester'].includes(args.role_id));
    }
  }
});
