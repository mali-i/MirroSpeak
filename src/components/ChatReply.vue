<template>
  <div class="chat-reply" v-html="content"></div>
</template>

<script setup>
import { computed } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

const props = defineProps({ text: { type: String, required: true } });
const content = computed(() => DOMPurify.sanitize(marked.parse(props.text, { breaks: true }), {
  ALLOWED_TAGS: [
    'p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'del', 'hr',
    'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  ALLOWED_ATTR: ['start'],
  ALLOW_ARIA_ATTR: false,
  ALLOW_DATA_ATTR: false,
}));
</script>

<style scoped>
.chat-reply {
  min-width: 0;
  margin: 9px 0;
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.chat-reply :deep(:is(p, ul, ol, pre, blockquote, table, hr)) { margin: 0 0 .8em; }
.chat-reply :deep(> :last-child) { margin-bottom: 0; }
.chat-reply :deep(:is(h1, h2, h3, h4, h5, h6)) {
  margin: 1em 0 .35em;
  font-weight: 650;
  line-height: 1.35;
}
.chat-reply :deep(:is(h1, h2)) { font-size: 1.22em; }
.chat-reply :deep(h3) { font-size: 1.1em; }
.chat-reply :deep(:is(h4, h5, h6)) { font-size: 1em; }
.chat-reply :deep(> :first-child) { margin-top: 0; }

.chat-reply :deep(ol) { list-style-type: decimal; }
.chat-reply :deep(ul) { list-style-type: disc; }
.chat-reply :deep(:is(ul, ol)) { padding-inline-start: 1.65em; }
.chat-reply :deep(li + li) { margin-block-start: .22em; }
.chat-reply :deep(li > :last-child) { margin-bottom: 0; }
.chat-reply :deep(li > :is(ol, ul)) { margin-top: .2em; }
.chat-reply :deep(blockquote) {
  padding: .15em .7em;
  border-inline-start: 3px solid #ccc;
  color: #525252;
}
.chat-reply :deep(blockquote > :last-child) { margin-bottom: 0; }

.chat-reply :deep(code) {
  padding: .1em .24em;
  border-radius: 4px;
  background: var(--subtle);
  font-size: .92em;
}
.chat-reply :deep(pre) {
  overflow-x: auto;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--canvas);
  line-height: 1.65;
  white-space: pre;
}
.chat-reply :deep(pre code) { padding: 0; background: transparent; overflow-wrap: normal; }
.chat-reply :deep(hr) { border: 0; border-top: 1px solid var(--line); }
.chat-reply :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; }
.chat-reply :deep(:is(th, td)) { min-width: 65px; padding: 5px 8px; border: 1px solid var(--line); }
.chat-reply :deep(th) { background: var(--canvas); text-align: start; font-weight: 650; }
</style>
