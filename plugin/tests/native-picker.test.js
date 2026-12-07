import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeWindowsPickerOutput } from '../lib/native-picker.js';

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
