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
    '不要外派，你自己来',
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

test('selectDifficulty: opt-out 与实时代理链路 → 完全静默', () => {
  assert.equal(selectDifficulty('不用 dsh'), 'opt-out');
  assert.equal(selectDifficulty('不要用外部子代理'), 'opt-out');
  assert.equal(selectDifficulty('把 FlClash 规则加到美国节点'), 'opt-out');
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

test('PreInvocation: speed 仍强制难度×需求判定', () => {
  withStore((store) => {
    const out = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-speed', lastUserInput: '快速批量改这批配置' },
      baseState,
      { dedupPath: store },
    );
    assert.match(out.systemMessage, /仍需做难度×需求判定/);
    assert.match(out.systemMessage, /【派单】/);
    assert.match(out.systemMessage, /核心难点/);
    assert.match(out.systemMessage, /关键词命中不等于可以外派/);
    assert.match(out.systemMessage, /"role_id":"coder"/);
  });
});

test('PreInvocation: explicit 注入「必须外派」', () => {
  withStore((store) => {
    const out = routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-exp', lastUserInput: '派给 dsh 跑一下' },
      baseState,
      { dedupPath: store },
    );
    assert.match(out.systemMessage, /本轮必须外派/);
  });
});

test('PreInvocation: neutral 强制 LLM 判定并声明', () => {
  withStore((store) => {
    for (const p of ['dsh 插件是干嘛的？', '这个和那个有什么区别？', '帮我写个提示词', '随便聊聊']) {
      const out = routeSmartMatrixTurn(
        { hookEventName: 'PreInvocation', conversationId: `c-n-${p.length}-${Math.random()}`, lastUserInput: p },
        baseState,
        { dedupPath: store },
      );
      const msg = out.systemMessage;
      assert.ok(msg.length > 0, `neutral 应强制判定: ${p}`);
      assert.match(msg, /本轮必须做难度×需求判定/);
      assert.match(msg, /【派单】核心难点=/);
      assert.match(msg, /外围执行[\s\S]*核心难点/);
      assert.match(msg, /外围调研/);
      assert.match(msg, /四项全勾才算/);
      assert.match(msg, /三项全勾才算/);
      assert.match(msg, /少勾一项 → 不派/);
      assert.match(msg, /方法论已写进 worker-task\.md/);
      assert.match(msg, /要质量[\s\S]*要速度/);
      assert.match(msg, /判定必须由主模型做/);
    }
  });
});

test('PreInvocation: continuity 与 opt-out 零注入', () => {
  withStore((store) => {
    for (const p of ['要高质量，不要断', '继续刚才那个的收尾', '不用 dsh', '把 FlClash 规则加到美国节点']) {
      const out = routeSmartMatrixTurn(
        { hookEventName: 'PreInvocation', conversationId: `c-${p.length}-${Math.random()}`, lastUserInput: p },
        baseState,
        { dedupPath: store },
      );
      assert.equal(out.systemMessage, '', `continuity/opt-out 不应注入: ${p}`);
    }
  });
});

test('PreInvocation: 同一轮同 prompt 不重复注入', () => {
  withStore((store) => {
    const p = { hookEventName: 'PreInvocation', conversationId: 'c-dedupe', lastUserInput: '快速批量改这批配置' };
    assert.ok(routeSmartMatrixTurn(p, baseState, { dedupPath: store }).systemMessage.length > 0);
    assert.equal(routeSmartMatrixTurn(p, baseState, { dedupPath: store }).systemMessage, '');
  });
});

test('PreToolUse 永不 deny，且显式返回 decision=allow', () => {
  withStore((store) => {
    const out = routeSmartMatrixTurn(
      { hookEventName: 'PreToolUse', conversationId: 'c-nodeny', toolCall: { name: 'run_command', arguments: {} } },
      baseState,
      { dedupPath: store },
    );
    assert.deepEqual(out, { decision: 'allow' });
  });
});

test('PostToolUse 返回空对象', () => {
  withStore((store) => {
    const out = routeSmartMatrixTurn(
      { hookEventName: 'PostToolUse', conversationId: 'c-post', toolCall: { name: 'dsh_run' } },
      baseState,
      { dedupPath: store },
    );
    assert.deepEqual(out, {});
  });
});

test('Stop 清理本轮状态，且 continuationActive 时保留', () => {
  withStore((store) => {
    routeSmartMatrixTurn(
      { hookEventName: 'PreInvocation', conversationId: 'c-stop', lastUserInput: '快速批量改' },
      baseState,
      { dedupPath: store },
    );
    assert.ok(fs.existsSync(store));
    assert.ok(JSON.parse(fs.readFileSync(store, 'utf8'))['c-stop']);

    routeSmartMatrixTurn({ hookEventName: 'Stop', conversationId: 'c-stop', continuationActive: true }, baseState, { dedupPath: store });
    assert.ok(JSON.parse(fs.readFileSync(store, 'utf8'))['c-stop'], '续跑中不应清理');

    routeSmartMatrixTurn({ hookEventName: 'Stop', conversationId: 'c-stop', continuationActive: false }, baseState, { dedupPath: store });
    assert.equal(JSON.parse(fs.readFileSync(store, 'utf8'))['c-stop'], undefined, 'Stop 应清掉本轮状态');
  });
});
