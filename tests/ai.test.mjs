import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fingerprint, identify } from '../src/ai/core.mjs';

test('renaming and moving preserve identity; changed bytes create a new identity', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'videolog-test-'));
  try {
    const first = path.join(dir, 'original.mp4'), moved = path.join(dir, 'renamed.mp4');
    await fs.writeFile(first, 'original-video');
    const original = identify([], await fingerprint(first), first);
    original.originalSubtitle = '已保存的正文';
    await fs.rename(first, moved);
    const same = identify([original], await fingerprint(moved), moved);
    assert.equal(same.id, original.id);
    assert.equal(same.originalSubtitle, '已保存的正文');
    await fs.writeFile(moved, 'modified-video');
    assert.notEqual(identify([original], await fingerprint(moved), moved).id, original.id);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
