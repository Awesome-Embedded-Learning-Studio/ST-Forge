<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import BluePill from './BluePill.vue'

const parts = {
  led: { name: 'PC13', title: '为什么写 0 才亮？', path: '08-peripherals/01-gpio-and-led/01-led-circuit' },
  chip: { name: 'STM32F103C8T6', title: '认识板上的主控芯片', path: '00-foundations/02-know-the-chip' },
  crystal: { name: '8 MHz 晶振', title: '时钟信号从哪儿来？', path: '05-boot-and-clock/02-clock-tree/01-clock-sources' },
  reset: { name: '复位按键', title: '复位后从哪条指令开始？', path: '05-boot-and-clock/01-from-reset-to-main/01-what-reset-sets' },
  swd: { name: 'SWD 调试口', title: '调试器怎样和芯片通信？', path: '07-debug/01-debug-port/01-swd-protocol' },
}
type Part = keyof typeof parts
const selected = ref<Part>('led')
const part = computed(() => parts[selected.value])
const lit = ref(true)
function select(key: Part) {
  selected.value = key
  if (key === 'led') lit.value = !lit.value
}
</script>

<template>
  <figure>
    <div class="drawing">
      <div class="plate"><span>FIG. 01</span> Blue Pill</div>
      <span class="note">交互示意</span>
      <BluePill class="board" :lit="lit" @select="select" />
      <span class="hint">点一下芯片或晶振，看看它有什么用</span>
    </div>
    <figcaption>
      <div class="controls">
        <button :aria-pressed="lit" aria-label="切换 PC13 电平，控制板载 LED" @click="select('led')">
          <i aria-hidden="true"></i>PC13 = {{ lit ? '0' : '1' }}
        </button>
        <span class="led" :class="{ lit }" aria-live="polite">LED {{ lit ? '亮' : '灭' }}</span>
      </div>
      <div class="detail" aria-live="polite">
        <span v-if="selected !== 'led'">{{ part.name }}</span>
        <a :href="withBase('/tutorial/' + part.path)">{{ part.title }} <span aria-hidden="true">→</span></a>
      </div>
    </figcaption>
  </figure>
</template>

<style scoped>
figure { margin: 0; min-width: 0; --line: color-mix(in srgb, var(--vp-c-brand-1) 12%, transparent); }
.drawing {
  position: relative;
  isolation: isolate;
  display: flex;
  justify-content: center;
  align-items: center;
  aspect-ratio: 1.85;
  background: color-mix(in srgb, var(--vp-c-brand-1) 3%, var(--vp-c-bg));
  background-image: linear-gradient(var(--line) 1px,transparent 1px), linear-gradient(90deg,var(--line) 1px,transparent 1px);
  background-size: 22px 22px;
  background-position: center;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
}
.board { width: 84%; height: auto; filter: drop-shadow(0 9px 7px rgb(12 42 80 / 21%)); }
.plate, .hint, .note { position: absolute; color: var(--vp-c-text-2); font-size: 12px; line-height: 18px; }
.plate { top: 12px; left: 16px; font: 600 13px/18px var(--vp-font-family-mono); }
.plate span { margin-right: 6px; color: var(--vp-c-brand-1); }
.note { top: 12px; right: 16px; }
.hint { bottom: 10px; right: 16px; }
figcaption, .controls, button, .led { display: flex; align-items: center; }
figcaption { justify-content: space-between; gap: 12px; padding: 14px 2px 0; font-size: 14px; min-height: 58px; }
.controls { flex-shrink: 0; gap: 18px; }
button { font: 600 14px/1.5 var(--vp-font-family-mono); gap: 10px; min-height: 40px; }
button i { display: block; width: 38px; height: 22px; border-radius: 15px; background: var(--vp-c-text-3); padding: 3px; }
button i::after { content: ''; display: block; width: 16px; height: 16px; border-radius: 50%; background: white; }
button[aria-pressed=true] i { background: var(--vp-c-brand-3); }
button[aria-pressed=true] i::after { transform: translateX(16px); }
.led { gap: 8px; font-size: 13px; color: var(--vp-c-text-2); }
.led::before { content: ''; display: block; width: 8px; height: 8px; border-radius: 50%; background: var(--vp-c-text-3); }
.lit::before { background: #0fa96f; box-shadow: 0 0 0 4px #0fa96f1c; }
.detail { text-align: right; line-height: 1.5; }
.detail > span { display: block; font-size: 12px; color: var(--vp-c-text-2); }
a { color: var(--vp-c-brand-1); font-weight: 550; }
a:hover { text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 990px) {
  .drawing { aspect-ratio: 1.7; }
  .hint { bottom: 6px; }
  .plate, .note { top: 7px; }
  .controls { gap: 12px; }
}
@media (max-width: 520px) {
  .drawing { aspect-ratio: 1.58; background-size: 16px 16px; }
  .board { width: 92%; }
  .plate, .hint, .note { font-size: 11px; }
  .hint, .note { right: 10px; }
  .plate { left: 10px; }
  figcaption { padding-top: 6px; gap: 6px; font-size: 12px; min-height: 48px; }
  button { font-size: 12px; gap: 6px; min-height: 44px; }
  .led { font-size: 12px; gap: 5px; }
}
@media (max-width: 370px) {
  figcaption { flex-wrap: wrap; }
  .detail { text-align: left; }
}
</style>
