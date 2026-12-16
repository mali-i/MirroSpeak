import { normalizeVideoUrl } from './endpoint.mjs';
import { getModelProfile } from './models.mjs';

// Base64 encodes each group of up to three bytes as four characters.
export const needsVideoLink = bytes => 4 * Math.ceil(bytes / 3) >= 10_000_000;

export function videoLimitIssue({ model, duration, bytes }) {
  if (bytes > 2 * 1024 ** 3) return '本地视频超过 2 GB，请先分段。';
  const { maxVideoHours } = getModelProfile(model);
  if (duration > maxVideoHours * 3600) {
    const suggestion = duration <= 7200 ? '可在设置中切换到 Qwen3.8-Omni-Flash。' : '请先分段。';
    return `当前模型最长支持 ${maxVideoHours} 小时视频。${suggestion}`;
  }
  return '';
}

export function videoInputIssue(input) {
  const limit = videoLimitIssue(input);
  if (limit) return limit;
  const { videoUrl = '', bytes } = input;
  if (videoUrl.trim()) {
    try { normalizeVideoUrl(videoUrl); } catch (error) { return error.message; }
  } else if (needsVideoLink(bytes)) {
    return '原视频编码后达到或超过 10 MB，无法直传。请填写同一视频的 HTTPS 公网链接。';
  }
  return '';
}
