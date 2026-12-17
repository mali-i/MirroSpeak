import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileScript, parse } from 'vue/compiler-sfc';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { createRenderer, nextTick } from 'vue';

// Render the real parent template, with child views and Electron isolated.
async function compileView(filename = 'src/components/VideoNotes.vue') {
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
  createElement: tag => ({ tag, style: {}, options: [], showModal() { this.open = true; }, close() { this.open = false; }, addEventListener() {}, removeEventListener() {}, setAttribute() {} }), createText: text => ({ text }), createComment: () => ({}),
  insert(child, parent, anchor) {
    child.parent = parent;
    const siblings = parent.nodes ||= [];
    siblings.splice(anchor ? siblings.indexOf(anchor) : siblings.length, 0, child);
  },
  remove(child) {
    const siblings = child.parent.nodes;
    siblings.splice(siblings.indexOf(child), 1);
  },
  patchProp() {}, setElementText() {}, setText() {},
  parentNode: node => node.parent,
  nextSibling(node) {
    const siblings = node.parent.nodes;
    return siblings[siblings.indexOf(node) + 1] ?? null;
  },
});
function* nodes(vnode) {
  yield vnode;
  if (Array.isArray(vnode.children)) for (const child of vnode.children) yield* nodes(child);
}

test('video metadata arriving before open completes renders duration and clears loading', async t => {
  const view = await compileView();
  const video = { path: '/test.mp4', name: 'test.mp4' };
  const opened = Promise.withResolvers();
  globalThis.window = { electronAPI: {
    onAIProgress: () => () => {},
    ai: action => action === 'settings'
      ? { success: true, data: { model: 'qwen3.8-omni-flash', hasKey: true } }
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

test('unconfigured video details offer optional generation without vendor or other entry points', async t => {
  const view = await compileView();
  const video = { path: '/local.mp4', name: 'local.mp4' };
  const actions = [];
  globalThis.window = { electronAPI: {
    onAIProgress: () => () => {},
    ai: action => {
      actions.push(action);
      return { success: true, data: action === 'settings'
        ? { provider: '', model: '', hasKey: false }
        : { ...video, id: 'local' } };
    },
  } };
  const app = renderer.createApp(view, { video });
  t.after(() => { app.unmount(); delete globalThis.window; });
  const vm = app.mount({});
  await new Promise(resolve => setImmediate(resolve));
  const labels = [...nodes(vm.$.subTree)].map(node => node.children).filter(value => typeof value === 'string').join(' ');
  assert.match(labels, /使用 AI 生成正文/);
  assert.doesNotMatch(labels, /通义|百炼|问答|导入字幕|手动添加|开始配置/);
  assert.deepEqual(actions, ['settings', 'open']);
});

test('setup requires provider choice and resets credentials and model on provider switch', async t => {
  const view = await compileView('src/components/AISetupDialog.vue');
  const calls = [];
  globalThis.window = { electronAPI: {
    ai: (action, payload) => {
      calls.push({ action, payload });
      return { success: true, data: action === 'settings'
        ? { provider: '', hasKey: false, baseUrl: '', model: '' }
        : [{ id: 'custom', recognized: false }] };
    },
  } };
  globalThis.document = { activeElement: null };
  t.after(() => { delete globalThis.document; });
  const app = renderer.createApp(view);
  t.after(() => { app.unmount(); delete globalThis.window; });
  const vm = app.mount({});
  const tree = () => [...nodes(app._instance.subTree)];
  const field = id => tree().find(node => node.props?.id === id);
  const switchTo = async value => {
    field('ai-provider').props.onChange({ target: { value } });
    await nextTick();
  };
  await vm.open();
  await nextTick();
  assert.equal(field('ai-provider').props.value, '');
  assert.equal(field('ai-key'), undefined);
  await switchTo('compatible');
  field('ai-base').props['onUpdate:modelValue']('https://service.example/v1');
  field('ai-key').props['onUpdate:modelValue']('temporary');
  await nextTick();
  await tree().find(node => node.children === '读取模型列表').props.onClick();
  assert.equal(calls.at(-1).payload.provider, 'compatible');
  field('ai-model').props['onUpdate:modelValue']('custom');
  await nextTick();
  assert.ok(tree().find(node => node.props?.type === 'checkbox'));
  assert.ok(tree().find(node => node.children === '验证并保存').props.disabled);
  await switchTo('bailian');
  assert.equal(field('ai-base').el.value, '');
  assert.equal(field('ai-key').el.value, '');
  assert.ok(tree().find(node => node.children === '验证并保存').props.disabled);
  assert.deepEqual(calls.map(call => call.action), ['settings', 'list-models']);
});
