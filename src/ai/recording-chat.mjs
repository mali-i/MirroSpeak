import { randomUUID } from 'node:crypto';

export function subtitleMaterial(record) {
  if (!record?.originalSubtitle) throw new Error('当前视频暂无正文。');
  return { videoId: record.id, name: record.name, text: record.originalSubtitle };
}

export function sourceReferences(materials) {
  return materials.map(({ text, ...reference }) => reference);
}

function chatTurn({ id = randomUUID(), question, sources, mode }, answer) {
  return { id, question, answer, sources, ...(mode && { mode }) };
}

export function videoChats(database, videos) {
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
      return { turns: history(videoId) };
    },
    context({ videoId, subtitleVideoIds = [], question }) {
      const current = requireVideo(videoId);
      if (!Array.isArray(subtitleVideoIds) || new Set(subtitleVideoIds).size !== subtitleVideoIds.length
          || subtitleVideoIds.some(id => id !== videoId)) {
        throw new Error('选择的视频正文无效。');
      }
      if (!subtitleVideoIds.includes(videoId)) throw new Error('请先为当前视频生成正文。');
      if (typeof question !== 'string' || !question.trim() || question.trim().length > 4000) {
        throw new Error('问题不能为空，最多 4000 字。');
      }
      const subtitles = [subtitleMaterial(current)];
      return {
        question: question.trim(),
        context: {
          currentVideo: { videoId, name: current.name },
          subtitles,
        },
        history: recentHistory(videoId),
        sources: {
          subtitles: sourceReferences(subtitles),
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
