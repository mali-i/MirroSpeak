import { randomUUID } from 'node:crypto';
import { markdown } from './core.mjs';

function requiredText(value, limit, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
    throw new Error(`${label}不能为空，最多 ${limit} 字。`);
  }
  return value.trim();
}

export function speakingProjects(database, videos) {
  const all = () => database.get('speakingProjects', []);
  const forVideo = videoId => all().find(project => project.recordings.some(item => item.videoId === videoId));
  const get = id => {
    const project = all().find(item => item.id === id);
    if (!project) throw new Error('找不到这条口播。');
    return project;
  };
  const save = project => {
    const projects = all();
    const index = projects.findIndex(item => item.id === project.id);
    if (index < 0) projects.push(project);
    else projects[index] = project;
    database.set('speakingProjects', projects);
    return describe(project);
  };
  const video = id => videos().find(item => item.id === id);
  const describe = project => {
    if (!project) return null;
    const byId = new Map(videos().map(item => [item.id, item]));
    return {
      ...project,
      recordings: project.recordings.map(item => {
        const record = byId.get(item.videoId);
        const report = record?.reports.filter(report => report.schemaVersion === 2).at(-1);
        return {
          ...item, name: record?.name || '视频',
          ...(report && { reportId: report.id, reportTitle: report.title }),
          subtitleReportId: record?.originalSubtitles?.at(-1)?.reportId,
        };
      }),
    };
  };
  function attach(project, videoId, scriptVersionId) {
    const record = video(videoId);
    if (!record) throw new Error('找不到视频记录。');
    const existing = forVideo(videoId);
    if (existing?.id === project.id) return describe(existing);
    if (existing) throw new Error('此视频已属于另一条口播，请先解除关联。');
    const recording = { videoId, recordedAt: record.recordedAt || new Date().toISOString() };
    if (scriptVersionId) recording.scriptVersionId = scriptVersionId;
    project.recordings.push(recording);
    project.recordings.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    return save(project);
  }
  function script(project, scriptVersionId) {
    const version = project.scripts.find(item => item.id === scriptVersionId);
    if (!version) throw new Error('找不到这版脚本。');
    return version;
  }
  return {
    get, forVideo, describe, script, attach,
    list: () => all().map(({ id, title }) => ({ id, title })),
    galleryIndex() {
      const byId = new Map(videos().map(item => [item.id, item]));
      return Object.fromEntries(all().flatMap(({ title, recordings }) => recordings.flatMap(({ videoId }) => {
        const record = byId.get(videoId);
        return record?.path ? [[record.path, title]] : [];
      })));
    },
    create(videoId, title) {
      return attach({
        id: randomUUID(), title: requiredText(title, 120, '口播名称'),
        recordings: [], scripts: [], turns: [],
      }, videoId);
    },
    remove(id, videoId) {
      const project = get(id);
      project.recordings = project.recordings.filter(item => item.videoId !== videoId);
      save(project);
      return null;
    },
    saveScript(id, text) {
      const project = get(id);
      text = requiredText(text, 16000, '脚本');
      if (project.scripts.at(-1)?.text === text) return describe(project);
      project.scripts.push({ id: randomUUID(), text, createdAt: new Date().toISOString() });
      return save(project);
    },
    chatContext({ id, videoId, reportId, comparisonVideoId, comparisonReportId, subtitleRefs = [], scriptVersionId, question }) {
      const project = get(id);
      const refs = [{ videoId, reportId }];
      if (comparisonVideoId && comparisonVideoId !== videoId) {
        refs.push({ videoId: comparisonVideoId, reportId: comparisonReportId });
      }
      const reports = refs.flatMap(ref => {
        if (!project.recordings.some(item => item.videoId === ref.videoId)) throw new Error('引用的视频不在这条口播中。');
        if (!ref.reportId) return [];
        const record = video(ref.videoId);
        const report = record?.reports.find(item => item.id === ref.reportId && item.schemaVersion === 2);
        if (!report) throw new Error('找不到被引用的分析版本。');
        return [{ ...ref, name: record.name, title: report.title, text: markdown(report).slice(0, 24000) }];
      });
      if (!Array.isArray(subtitleRefs) || subtitleRefs.length > project.recordings.length) throw new Error('选择的原字幕无效。');
      const selectedVideos = new Set();
      const subtitles = subtitleRefs.map(ref => {
        if (!ref || typeof ref.reportId !== 'string' || selectedVideos.has(ref.videoId)) throw new Error('选择的原字幕无效。');
        if (!project.recordings.some(item => item.videoId === ref.videoId)) throw new Error('引用的视频不在这条口播中。');
        const record = video(ref.videoId);
        const subtitle = record?.originalSubtitles?.find(item => item.reportId === ref.reportId);
        if (!subtitle) throw new Error('找不到选中视频的原字幕，请重新选择。');
        selectedVideos.add(ref.videoId);
        return { videoId: ref.videoId, reportId: subtitle.reportId, name: record.name, text: subtitle.text };
      });
      const version = scriptVersionId ? script(project, scriptVersionId) : null;
      if (!reports.length && !subtitles.length && !version) throw new Error('请先分析一段录制，或选择原字幕或脚本版本。');
      return {
        question: requiredText(question, 4000, '问题'),
        context: { title: project.title, reports, ...(subtitles.length && { subtitles }), script: version?.text },
        history: project.turns.slice(-8),
        sources: {
          reports: reports.map(({ text, ...ref }) => ref),
          ...(subtitles.length && { subtitles: subtitles.map(({ text, ...ref }) => ref) }),
          scriptVersionId: version?.id,
        },
      };
    },
    saveTurn(id, input, answer) {
      const project = get(id);
      project.turns.push({
        id: randomUUID(), question: input.question, answer, sources: input.sources,
      });
      return save(project);
    },
  };
}
