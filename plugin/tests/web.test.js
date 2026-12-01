import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { startArcVistaWeb } from '../lib/web.js';

async function fixtureRoot() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-web-'));
  await mkdir(path.join(root, 'web'), { recursive: true });
  await writeFile(path.join(root, 'web/index.html'), '<!doctype html><div id="root"></div>');
  await writeFile(path.join(root, 'client.js'), 'window.__ModuleLoader__.load({id:"dsh-arcvista",factory(){return {}}});');
  await writeFile(path.join(root, 'web/shell.js'), 'window.__shell = true;');
  await writeFile(path.join(root, 'web/render.js'), 'window.__render = true;');
  await writeFile(path.join(root, 'web/standalone.css'), 'html,body{height:100%}');
  return root;
}

test('web server serves static shell and protects API with a token', async () => {
  const root = await fixtureRoot();
  const handler = (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url }));
  };
  const web = await startArcVistaWeb({ root, getHandler: () => handler });
  try {
    const index = await fetch(web.url);
    assert.equal(index.status, 200);
    assert.match(await index.text(), /id="root"/);

    const shell = await fetch(`${web.url}arcvista/web/shell.js`);
    assert.equal(shell.status, 200);

    const unauthorized = await fetch(`${web.url}arcvista/api/projects`);
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${web.url}arcvista/api/projects`, {
      headers: { 'x-arcvista-token': web.token },
    });
    assert.equal(authorized.status, 200);
    assert.match(await authorized.text(), /\/arcvista\/api\/projects/);

    const traversal = await fetch(`${web.url}..%2Fpackage.json`);
    assert.equal(traversal.status, 404);

    const deep = new URL(web.urlFor({ projectId: 'acme', tab: 'modules', theme: 'day' }));
    assert.equal(deep.searchParams.get('token'), web.token);
    assert.equal(deep.searchParams.get('project'), 'acme');
    assert.equal(deep.searchParams.get('tab'), 'modules');
    assert.equal(deep.searchParams.get('theme'), 'day');
  } finally {
    await web.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('packaged web shell assets are served from the real root', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const web = await startArcVistaWeb({ root, getHandler: () => null });
  try {
    for (const asset of [
      'arcvista/web/shell.js',
      'arcvista/web/render.js',
      'arcvista/web/client.js',
      'arcvista/web/standalone.css',
      'arcvista/web/vendor/react.production.min.js',
      'arcvista/web/vendor/react-dom.production.min.js',
    ]) {
      const response = await fetch(`${web.url}${asset}`);
      assert.equal(response.status, 200, asset);
      assert.ok((await response.text()).length > 100, asset);
    }
    const index = await fetch(web.url);
    assert.match(await index.text(), /arcvista\/web\/shell\.js/);
  } finally {
    await web.close();
  }
});
