import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
function transcode(binary, source, output, duration, signal, progress) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [source, output, String(duration)], { stdio: ['ignore', 'pipe', 'ignore'], signal });
    let failure;
    // Abort raises 'error' before the encoder exits. Wait for 'close' before deleting its directory.
    child.once('error', error => { failure = error; });
    createInterface({ input: child.stdout }).on('line', line => {
      if (/^\d+$/.test(line)) progress({ stage: 'prepare', percent: Math.min(99, Number(line)) });
    });
    child.once('close', code => {
      if (signal?.aborted) return reject(signal.reason);
      if (failure || code !== 0) {
        const reason = failure ? '本地音频提取程序无法启动，请重启或更新应用' : ({
          2: '音轨超过 3 小时，请先分段',
          3: '视频中没有音轨',
          4: '无法读取此音轨的格式或编码',
          5: 'macOS 未能完成音频导出',
          6: '导出的文件没有有效的独立音轨',
          7: '导出音频的时长与播放时长和源音轨均不符，可能存在截断',
        })[code] || '无法提取音频';
        return reject(new Error(reason + '，未发送。'));
      }
      resolve();
    });
  });
}

export async function extractAudio(binary, source, duration, signal, progress, format = 'aac') {
  const directory = await mkdtemp(path.join(tmpdir(), 'mirro-audio-'));
  try {
    const output = path.join(directory, `audio.${format}`);
    await transcode(binary, source, output, duration, signal, progress);
    const { size } = await stat(output);
    if (4 * Math.ceil(size / 3) >= 10_000_000) {
      throw new Error('音频编码后达到 10 MB 提交上限，请先将视频分段，未发送。');
    }
    const data = await readFile(output, { signal, encoding: 'base64' });
    if (!data) throw new Error('音轨为空，未发送。');
    return format === 'wav' ? data : 'data:audio/aac;base64,' + data;
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => progress({ warning: '临时音频清理失败。' }));
  }
}
