import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileScript, parse } from 'vue/compiler-sfc';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { createRenderer, nextTick } from 'vue';

// Render the real parent template, with child views and Electron isolated.
async function videoView() {
  const filename = 'src/components/VideoNotes.vue';
  const { descriptor } = parse(await readFile(filename, 'utf8'), { filename });
  const { content } = compileScript(descriptor, { id: 'video-notes', inlineTemplate: true });
  const { outputFiles } = await build({
    stdin: { contents: content, resolveDir: 'src/components' },
    bundle: true, write: false, format: 'cjs', external: ['vue'],
    plugins: [{ name: 'child-views', setup(builder) {
      builder.onLoad({ filter: /\.vue$/ }, () => ({ contents: 'export default { render: () => null }' }));
    } }],
  });
  const mod = {};
  new Function('module', 'require', outputFiles[0].text)(mod, createRequire(import.meta.url));
  return mod.exports.default;
}

const renderer = createRenderer({
  createElement: tag => ({ tag, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} }), createText: text => ({ text }), createComment: () => ({}),
  insert() {}, remove() {}, patchProp() {}, setElementText() {}, setText() {},
  parentNode: () => null, nextSibling: () => null,
});
function* nodes(vnode) {
  yield vnode;
  if (Array.isArray(vnode.children)) for (const child of vnode.children) yield* nodes(child);
}

test('video metadata arriving before open completes renders duration and clears loading', async t => {
  const view = await videoView();
  const video = { path: '/test.mp4', name: 'test.mp4' };
  const opened = Promise.withResolvers();
  globalThis.window = { electronAPI: {
    onAIProgress: () => () => {},
    ai: action => action === 'settings'
      ? { success: true, data: { model: 'qwen-audio-3.1-understanding', hasKey: true } }
      : opened.promise,
  } };
  const app = renderer.createApp(view, { video });
  t.after(() => { app.unmount(); delete globalThis.window; });
  const vm = app.mount({});
  const tree = () => [...nodes(vm.$.subTree)];
  tree().find(node => node.type === 'video').props.onLoadedmetadata({ target: { duration: 125.8 } });
  await nextTick();
  assert.ok(tree().some(node => node.children === '正在加载视频信息…'));
  opened.resolve({ success: true, data: { ...video, id: 'test', sizeBytes: 1000 } });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(tree().some(node => node.children === ' · 2:05'));
  assert.ok(!tree().some(node => node.children === '正在加载视频信息…'));
});
