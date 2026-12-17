import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractAudio } from '../src/ai/extract-audio.mjs';

test('missing audio rejects and cleans the temporary directory', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mirro-extract-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const binary = path.join(dir, 'extractor');
  const trace = path.join(dir, 'trace');
  await fs.writeFile(binary, '#!/bin/sh\necho "$2" > "$1"\nexit 3\n', { mode: 0o700 });
  await assert.rejects(extractAudio(binary, trace, 10, undefined, () => {}), /没有音轨/);
  const output = (await fs.readFile(trace, 'utf8')).trim();
  await assert.rejects(fs.stat(path.dirname(output)), { code: 'ENOENT' });
});
