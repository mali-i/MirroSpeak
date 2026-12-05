export function subtitleText(record) {
  if (typeof record?.originalSubtitle === 'string' && record.originalSubtitle.trim()) return record.originalSubtitle;
  if (!Array.isArray(record?.originalSubtitles)) return '';
  return record.originalSubtitles.findLast(item => typeof item?.text === 'string' && item.text.trim())?.text || '';
}
