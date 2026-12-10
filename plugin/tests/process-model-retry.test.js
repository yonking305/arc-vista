import assert from 'node:assert/strict';
import test from 'node:test';
import { callModelWithBudget } from '../lib/process/jobs.js';

test('a prose reply is retried once before the job fails', async () => {
  let calls = 0;
  const run = async () => {
    calls += 1;
    return calls === 1
      ? { ok: false, parsed: null, meta: { error: 'model returned no JSON object' } }
      : { ok: true, parsed: { nodes: [] }, meta: { used: true, status: 'ok' } };
  };
  const { result, attempts } = await callModelWithBudget(null, { prompt: 'p', system: 's', maxTokens: 1000, run });
  assert.equal(result.ok, true);
  assert.equal(attempts, 2);
  assert.equal(calls, 2);
});

test('a truncation retry doubles the budget and keeps the attempt count', async () => {
  const budgets = [];
  const run = async (_llm, { maxTokens }) => {
    budgets.push(maxTokens);
    return budgets.length === 1
      ? { ok: false, parsed: null, meta: { error: 'model finished with max-tokens' } }
      : { ok: true, parsed: { nodes: [] }, meta: { used: true, status: 'ok' } };
  };
  const { result, attempts, budget } = await callModelWithBudget(null, { prompt: 'p', system: 's', maxTokens: 2000, run });
  assert.equal(result.ok, true);
  assert.equal(attempts, 2);
  assert.equal(budget, 4000);
  assert.deepEqual(budgets, [2000, 4000]);
});
