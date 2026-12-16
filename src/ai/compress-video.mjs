import { spawn } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { inlineVideoUrl } from './inline-video.mjs';
import { exceedsInlineLimit } from './video-input.mjs';

function transcode(binary, source, output, budget, duration, signal, progress) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [source, output, String(budget), String(duration)], { stdio: ['ignore', 'pipe', 'ignore'], signal });
    let failure;
    // Abort raises 'error' before the encoder exits. Wait for 'close' before deleting its directory.
    child.once('error', error => { failure = error; });
    createInterface({ input: child.stdout }).on('line', line => {
      if (/^\d+$/.test(line)) progress({ stage: 'prepare', percent: Math.min(99, Number(line)) });
    });
    child.once('close', code => {
      if (signal?.aborted) return reject(signal.reason);
      if (failure || code !== 0) {
        if (failure) return reject(new Error('本地压缩程序无法启动，未发送。请重启或更新应用。'));
        const reason = ({
          2: '视频过长，无法在体积限制内保留足够的音画质量',
          3: '压缩副本的时长或音视频轨道与原片不符',
          4: '系统不支持此视频的格式或编码',
          5: '压缩时音视频读写失败',
        })[code] || '系统无法压缩此视频';
        return reject(new Error(reason + '，未发送。请填写原视频的 HTTPS 公网链接。'));
      }
      resolve();
    });
  });
}

export async function compressedVideoUrl({ binary, source, duration, signal, progress }) {
  const directory = await mkdtemp(path.join(tmpdir(), 'mirro-video-'));
  try {
    for (const budget of [6_600_000, 5_300_000]) {
      const output = path.join(directory, budget + '.mp4');
      progress({ stage: 'prepare', percent: 0, message: budget === 6_600_000
        ? '正在用 macOS 压缩临时副本，原视频保持不变…' : '副本仍然过大，正在降低码率重试…' });
      await transcode(binary, source, output, budget, duration, signal, progress);
      const { size } = await stat(output);
      if (size && !exceedsInlineLimit(size)) return await inlineVideoUrl(output, signal);
      await rm(output);
    }
    throw new Error('压缩后仍超过直传限制，未发送。请填写原视频的 HTTPS 公网链接。');
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => progress({ warning: '临时视频副本清理失败。' }));
  }
}
