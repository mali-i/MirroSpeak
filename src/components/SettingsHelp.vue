<template>
  <button type="button" class="help" :popovertarget="id" :aria-label="label">?</button>
  <span :id="id" popover="auto" class="tip"><slot /></span>
</template>

<script setup>
import { useId } from 'vue';
defineProps({ label: { type: String, required: true } });
const id = useId();
</script>

<style scoped>
.help {
  width: 17px; height: 17px; padding: 0; margin-left: 6px; vertical-align: middle;
  border: 1px solid var(--field-border); border-radius: 50%; color: var(--accent); background: white;
  font: 600 12px/15px system-ui; cursor: pointer;
}
.help:hover, .help:focus-visible { background: var(--accent-soft); border-color: var(--accent); }
.tip {
  position: fixed; inset: auto; margin: 8px 0; position-area: bottom span-right;
  position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  width: min(300px, 70vw); padding: 12px 14px; border: 0; border-radius: 10px;
  color: var(--surface); background: var(--ink); box-shadow: 0 6px 20px #0002;
  font: 400 13px/1.7 system-ui; text-align: left;
}
</style>
