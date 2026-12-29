import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  buildAppleScript,
  buildWindowsPickerScript,
  decodeWindowsPickerOutput,
  escapeAppleScriptString,
  pickNativeDirectory,
} from '../lib/native-picker.js';
import { createArcVistaHandler } from '../lib/http.js';

test('decodes a UTF-8 Windows path from the native picker base64 payload', () => {
  const selected = 'D:\\project\\中文目录\\kg';
  const raw = Buffer.from(selected, 'utf8').toString('base64');
  assert.equal(decodeWindowsPickerOutput(raw), selected);
});

test('treats an empty picker payload as cancelled', () => {
  assert.equal(decodeWindowsPickerOutput(''), null);
  assert.equal(decodeWindowsPickerOutput('   \r\n'), null);
});

test('does not return a partial path for a malformed payload', () => {
  assert.equal(decodeWindowsPickerOutput('!!!not-base64!!!'), null);
});


test('AppleScript prompt escapes quotes and backslashes', () => {
  assert.equal(escapeAppleScriptString('A "quoted"\\path'), 'A \\"quoted\\"\\\\path');
  assert.match(buildAppleScript('选择 ArcVista 项目目录'), /^POSIX path of \(choose folder with prompt "选择 ArcVista 项目目录"\)$/);
});

test('macOS uses the native choose folder dialog and trims the POSIX path', async () => {
  const calls = [];
  const result = await pickNativeDirectory('选择 ArcVista 项目目录', {
    platform: 'darwin',
    runCommand: async (command, args) => {
      calls.push({ command, args });
      return { error: null, stdout: '/Users/me/projects/demo/\n', stderr: '' };
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'osascript');
  assert.deepEqual(calls[0].args.slice(0, 1), ['-e']);
  assert.match(calls[0].args[1], /choose folder with prompt "选择 ArcVista 项目目录"/);
  assert.equal(result.path, '/Users/me/projects/demo/');
  assert.equal(result.cancelled, false);
  assert.equal(result.available, true);
});

test('macOS cancel is reported as a quiet cancellation', async () => {
  const cancel = Object.assign(new Error('osascript exited with code 1'), { code: 1 });
  const result = await pickNativeDirectory('选择目录', {
    platform: 'darwin',
    runCommand: async () => ({ error: cancel, stdout: '', stderr: 'execution error: User canceled. (-128)' }),
  });
  assert.equal(result.cancelled, true);
  assert.equal(result.path, null);
  assert.equal(result.available, true);
  assert.equal(result.error, null);
});

test('macOS non-cancel errors are surfaced as unavailable', async () => {
  const failure = Object.assign(new Error('not allowed'), { code: 1 });
  const result = await pickNativeDirectory('选择目录', {
    platform: 'darwin',
    runCommand: async () => ({ error: failure, stdout: '', stderr: 'Not authorized to send Apple events' }),
  });
  assert.equal(result.available, false);
  assert.equal(result.cancelled, false);
  assert.match(result.error, /Not authorized/);
});

test('Windows uses PowerShell STA with the folder-mode IFileOpenDialog script', async () => {
  let captured = null;
  const result = await pickNativeDirectory('选择 ArcVista 项目目录', {
    platform: 'win32',
    runCommand: async (command, args, options) => {
      captured = { command, args, options };
      return { error: null, stdout: Buffer.from('D:\\project\\中文目录\\demo', 'utf8').toString('base64'), stderr: '' };
    },
  });
  assert.equal(captured.command, 'powershell.exe');
  assert.deepEqual(captured.args.slice(0, 3), ['-NoProfile', '-Sta', '-EncodedCommand']);
  assert.equal(captured.options.windowsHide, true);
  const script = Buffer.from(captured.args[3], 'base64').toString('utf16le');
  assert.match(script, /IFileOpenDialog/);
  assert.match(script, /SetOptions\(options \| 0x20u \| 0x40u \| 0x800u \| 0x8u\)/);
  assert.match(script, /选择 ArcVista 项目目录/);
  assert.match(script, /Base64/);
  assert.equal(result.path, 'D:\\project\\中文目录\\demo');
  assert.equal(result.cancelled, false);
  assert.equal(result.available, true);
});

test('Windows cancel returns an empty payload as cancelled and failures as unavailable', async () => {
  const cancelled = await pickNativeDirectory('选择目录', {
    platform: 'win32',
    runCommand: async () => ({ error: null, stdout: '', stderr: '' }),
  });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.path, null);

  const failed = await pickNativeDirectory('选择目录', {
    platform: 'win32',
    runCommand: async () => ({ error: Object.assign(new Error('exit 2'), { code: 2 }), stdout: '', stderr: 'Add-Type failed' }),
  });
  assert.equal(failed.available, false);
  assert.equal(failed.cancelled, false);
  assert.match(failed.error, /Add-Type failed/);
});

test('Windows script escapes single quotes in prompt and button labels', () => {
  const script = buildWindowsPickerScript("Bob's project", "It's here");
  assert.match(script, /'Bob''s project'/);
  assert.match(script, /'It''s here'/);
});

test('Linux tries zenity, then kdialog, then reports unavailable without either', async () => {
  const missing = Object.assign(new Error('spawn zenity ENOENT'), { code: 'ENOENT' });
  const result = await pickNativeDirectory('选择目录', {
    platform: 'linux',
    runCommand: async (command) => {
      if (command === 'kdialog') return { error: null, stdout: '/home/me/demo', stderr: '' };
      return { error: missing, stdout: '', stderr: '' };
    },
  });
  assert.equal(result.path, '/home/me/demo');
  const unavailable = await pickNativeDirectory('选择目录', {
    platform: 'linux',
    runCommand: async () => ({ error: missing, stdout: '', stderr: '' }),
  });
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.path, null);
});

test('native directory endpoint opens the OS picker even when DSH offers an in-app browser', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-native-pick-'));
  const calls = [];
  const handler = createArcVistaHandler({
    registry: null,
    llm: null,
    dataDir: dir,
    picker: { kind: 'browse', list: async () => ({ path: dir, entries: [] }) },
    pickDirectory: async (prompt, options) => {
      calls.push({ prompt, options });
      return { path: dir, cancelled: false, available: true, error: null };
    },
  });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const response = await fetch(`${base}/api/directory/native?lang=en`);
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.kind, 'native');
    assert.equal(data.path, dir);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].prompt, 'Choose an ArcVista project directory');
    assert.equal(calls[0].options.okLabel, 'Select this folder');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('native directory endpoint keeps the DSH browser as a fallback when no OS picker exists', async () => {
  const handler = createArcVistaHandler({
    registry: null,
    llm: null,
    dataDir: os.tmpdir(),
    picker: { kind: 'browse', list: async () => ({ path: os.tmpdir(), entries: [] }) },
    pickDirectory: async () => ({ path: null, cancelled: false, available: false, error: null }),
  });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const response = await fetch(`${base}/api/directory/native`);
    const data = await response.json();
    assert.equal(response.status, 409);
    assert.equal(data.error, 'native_picker');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
