import { randomUUID } from 'node:crypto';
import { markdown } from './core.mjs';

export function reportMaterial(record, reportId) {
  const report = record?.reports.find(item => item.id === reportId && item.schemaVersion === 2);
  if (!report) throw new Error('找不到被引用的分析版本。');
  return { videoId: record.id, reportId, name: record.name, title: report.title, text: markdown(report).slice(0, 24000) };
}

export function subtitleMaterial(record) {
  if (!record?.originalSubtitle) throw new Error('选中的视频暂无原字幕。');
  return { videoId: record.id, name: record.name, text: record.originalSubtitle };
}

export function sourceReferences(materials) {
  return materials.map(({ text, ...reference }) => reference);
}

export function chatTurn({ id = randomUUID(), question, sources, mode }, answer) {
  return { id, question, answer, sources, ...(mode && { mode }) };
}

export function videoChats(database, videos, projects) {
  const sessions = () => database.get('videoChats', []);
  const history = videoId => sessions().find(item => item.videoId === videoId)?.turns || [];
  const recentHistory = videoId => history(videoId).slice(-8);
  const video = id => videos().find(item => item.id === id);
  function requireVideo(videoId) {
    const record = video(videoId);
    if (!record) throw new Error('找不到视频记录。');
    return record;
  }
  return {
    recentHistory,
    open(videoId) {
      requireVideo(videoId);
      return {
        turns: history(videoId),
        recordings: projects.describe(projects.forVideo(videoId))?.recordings || [],
      };
    },
    context({ videoId, reportId, comparisonVideoId, comparisonReportId, subtitleVideoIds = [], question }) {
      const current = requireVideo(videoId);
      const project = projects.forVideo(videoId);
      const isComparison = id => id !== videoId && project?.recordings.some(item => item.videoId === id);
      if (comparisonVideoId && !isComparison(comparisonVideoId)) throw new Error('该视频无法用于这次对比。');
      if (!Array.isArray(subtitleVideoIds) || new Set(subtitleVideoIds).size !== subtitleVideoIds.length
          || subtitleVideoIds.some(id => id !== videoId && !isComparison(id))) {
        throw new Error('选择的原字幕无效。');
      }
      if (!reportId && !subtitleVideoIds.includes(videoId)) throw new Error('请先为当前视频生成笔记或添加原字幕。');
      if (typeof question !== 'string' || !question.trim() || question.trim().length > 4000) {
        throw new Error('问题不能为空，最多 4000 字。');
      }
      const reports = reportId ? [reportMaterial(current, reportId)] : [];
      if (comparisonVideoId) reports.push(reportMaterial(video(comparisonVideoId), comparisonReportId));
      const subtitles = subtitleVideoIds.map(id => subtitleMaterial(video(id)));
      return {
        question: question.trim(),
        context: {
          currentVideo: { videoId, name: current.name },
          reports,
          ...(subtitles.length && { subtitles }),
        },
        history: recentHistory(videoId),
        sources: {
          reports: sourceReferences(reports),
          ...(subtitles.length && { subtitles: sourceReferences(subtitles) }),
        },
      };
    },
    saveTurn(videoId, data, answer) {
      const saved = sessions();
      let session = saved.find(item => item.videoId === videoId);
      if (!session) {
        session = { videoId, turns: [] };
        saved.push(session);
      }
      session.turns.push(chatTurn(data, answer));
      database.set('videoChats', saved);
      return session.turns;
    },
  };
}
