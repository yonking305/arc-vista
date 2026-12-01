import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { generateCompareReport, listCompareReports, readCompareReport, saveCompareReport } from '../lib/compare-report.js';

function fakeLlm(report) {
  return {
    async resolveSelection() { return { provider: 'test', model: 'fake-model' }; },
    async *stream() {
      yield { type: 'text-delta', text: '```json\n' + JSON.stringify(report) + '\n```' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
}

test('generates, normalizes and caches a comparison report', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-compare-'));
  try {
    const generated = await generateCompareReport({
      llm: fakeLlm({
        title: '订单版本变化',
        verdict: '改善',
        summary: '接口增加，模块边界更清晰。',
        highlights: ['新增订单接口'],
        changes: [{ area: '接口', title: '新增订单查询', detail: '订单域增加查询能力。', impact: 'positive' }],
        risks: ['覆盖度仍需提升'],
        recommendation: '发布前补充契约测试。',
      }),
      project: { name: 'Acme' },
      from: { version: '#1', createdAt: '2026-01-01T00:00:00.000Z' },
      to: { version: '#2', createdAt: '2026-01-02T00:00:00.000Z' },
      diff: { delta: { health: 1 }, changes: { endpoints: { added: [{ method: 'GET', path: '/orders' }], removed: [], changed: [] } } },
    });
    assert.equal(generated.status, 'ready');
    assert.equal(generated.model.model, 'fake-model');
    assert.equal(generated.report.title, '订单版本变化');
    assert.equal(generated.report.verdict, '改善');
    assert.equal(generated.report.changes[0].impact, 'positive');

    await saveCompareReport(root, generated);
    const cached = await readCompareReport(root, '#1', '#2');
    assert.equal(cached.report.title, '订单版本变化');
    assert.equal(cached.from, '#1');
    const list = await listCompareReports(root);
    assert.equal(list.length, 1);
    assert.equal(list[0].report.title, '订单版本变化');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
