import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inlineVideoUrl } from '../src/ai/inline-video.mjs';

test('direct upload preserves original bytes up to the strict Base64 limit', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mirro-inline-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'video.webm');
  const bytes = Buffer.alloc(7_499_997, 0xab);
  await fs.writeFile(file, bytes);
  const url = await inlineVideoUrl(file);
  assert.ok(url.startsWith('data:video/webm;base64,'));
  assert.deepEqual(Buffer.from(url.split(',')[1], 'base64'), bytes);
  await fs.appendFile(file, 'x');
  await assert.rejects(inlineVideoUrl(file), /HTTPS/);
});
