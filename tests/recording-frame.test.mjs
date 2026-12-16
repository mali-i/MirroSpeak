import test from 'node:test';
import assert from 'node:assert/strict';
import { recordingFrame, ratios } from '../src/recording-frame.mjs';

test('each preset preserves proportions and stays inside the camera frame', () => {
  for (const [w, h] of [[1920, 1080], [640, 480], [720, 1280]]) {
    for (const ratio of ratios) {
      for (const position of [0, 0.5, 1]) {
        const frame = recordingFrame(w, h, ratio, position);
        const cropWidth = frame.cropWidth ?? w;
        const cropHeight = frame.cropHeight ?? h;
        assert.equal(frame.width % 2 + frame.height % 2, 0);
        assert.ok(Math.abs(cropWidth / cropHeight - frame.width / frame.height) < 1e-8);
        assert.ok(frame.x >= 0 && frame.x + cropWidth <= w);
        assert.ok(frame.y >= 0 && frame.y + cropHeight <= h);
        assert.equal(frame.x, (w - cropWidth) * position);
        assert.equal(frame.y, (h - cropHeight) * position);
        if (ratio === 'original') assert.deepEqual([frame.width, frame.height], [w, h]);
        else {
          const [a, b] = ratio.split(':').map(Number);
          assert.equal(frame.width * b, frame.height * a);
        }
      }
    }
  }
});

test('matching camera and original mode bypass cropping', () => {
  for (const ratio of ['16:9', 'original']) {
    assert.equal(recordingFrame(1280, 720, ratio).cropWidth, undefined);
  }
  assert.equal(recordingFrame(1280, 720, '1:1').x, 280);
  assert.equal(recordingFrame(640, 480, '16:9', 1).y, 120);
});
