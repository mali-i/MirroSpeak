import test from 'node:test';
import assert from 'node:assert/strict';
import { videoInputIssue } from '../src/ai/video-input.mjs';

const base = { model: 'qwen3.8-omni-flash', duration: 7200, bytes: 7_499_997 };
const large = { ...base, bytes: 7_499_998 };
const linked = { ...large, videoUrl: 'https://example.com/movie.mp4?signature=123' };

test('require a valid HTTPS link only beyond the inline limit', () => {
  assert.equal(videoInputIssue(base), '');
  assert.match(videoInputIssue(large), /公网链接/);
  assert.match(videoInputIssue({ ...base, videoUrl: 'http://example.com/video' }), /HTTPS/);
  assert.equal(videoInputIssue(linked), '');
  assert.match(videoInputIssue({ ...linked, bytes: 2 * 1024 ** 3 + 1 }), /2 GB/);
});

test('duration limits apply to both direct and linked video', () => {
  for (const input of [base, linked]) {
    assert.match(videoInputIssue({ ...input, duration: 7201 }), /分段/);
    for (const model of ['qwen3.5-omni-plus', 'qwen3.5-omni-flash']) {
      assert.equal(videoInputIssue({ ...input, model, duration: 3600 }), '');
      assert.match(videoInputIssue({ ...input, model, duration: 3601 }), /3.8-Omni/);
    }
  }
});

test('macOS can prepare oversized local recordings within the compression budget', () => {
  const recording = { ...large, duration: 120, nativeCompression: true };
  assert.equal(videoInputIssue(recording), '');
  assert.match(videoInputIssue({ ...recording, duration: 1101 }), /公网链接/);
  assert.equal(videoInputIssue({ ...linked, nativeCompression: true }), '');
});
