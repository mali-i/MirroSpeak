import test from 'node:test';
import assert from 'node:assert/strict';
import { videoInputIssue } from '../src/ai/video-input.mjs';
import { DEFAULT_MODEL as model } from '../src/ai/endpoint.mjs';

test('audio duration and platform determine availability regardless of original video size', () => {
  assert.equal(videoInputIssue({ model, duration: 600, bytes: 3 * 1024 ** 3 }), '');
  assert.match(videoInputIssue({ model, duration: 10800.1 }), /3 小时/);
  assert.match(videoInputIssue({ model, duration: 20, nativeAudio: false }), /macOS/);
});
