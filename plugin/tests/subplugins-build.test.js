import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { dependencyGaps } from '../scripts/build-subplugins.mjs';

test('reports bundle dependencies missing from the packaged source', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-build-'));
  try {
    const source = path.join(root, 'comet');
    await mkdir(path.join(source, 'node_modules', '@rpamis', 'comet'), { recursive: true });
    await writeFile(path.join(source, 'node_modules', '@rpamis', 'comet', 'package.json'), '{"name":"@rpamis/comet","version":"0.5.7"}');
    const pkg = { dependencies: { '@rpamis/comet': '0.5.7', '@deepseek-ai/dsh-hooks-claude-code': '0.2.2-rc.1' } };
    assert.deepEqual(dependencyGaps(source, pkg), ['@deepseek-ai/dsh-hooks-claude-code']);
    await mkdir(path.join(source, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code'), { recursive: true });
    await writeFile(path.join(source, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code', 'package.json'), '{}');
    assert.deepEqual(dependencyGaps(source, pkg), []);
    assert.deepEqual(dependencyGaps(source, {}), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
