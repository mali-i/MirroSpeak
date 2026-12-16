import { readFile, stat } from 'node:fs/promises';
import { exceedsInlineLimit } from './video-input.mjs';

function checkSize(bytes) {
  if (exceedsInlineLimit(bytes)) {
    throw new Error('原视频编码后达到或超过 10 MB，未发送。请填写同一原视频的 HTTPS 公网链接。');
  }
}

export async function inlineVideoUrl(filePath, signal) {
  checkSize((await stat(filePath)).size);
  const video = await readFile(filePath, { signal });
  checkSize(video.length);
  const mime = filePath.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';
  return `data:${mime};base64,${video.toString('base64')}`;
}
