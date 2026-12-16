import { readFile, stat } from 'node:fs/promises';

// Base64 encodes each group of up to three bytes as four characters.
function checkSize(bytes) {
  if (4 * Math.ceil(bytes / 3) >= 10_000_000) {
    throw new Error('原视频编码后达到或超过 10 MB，未发送。请在「选项与说明」填写同一原视频的 HTTPS 公网链接。');
  }
}

export async function inlineVideoUrl(filePath, signal) {
  checkSize((await stat(filePath)).size);
  const video = await readFile(filePath, { signal });
  checkSize(video.length);
  const mime = filePath.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';
  return `data:${mime};base64,${video.toString('base64')}`;
}
