<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { withBase } from 'vitepress'
import { data } from '../topics.data'

const names: Record<string, string> = {
  'blue-pill': 'Blue Pill', 'cortex-m3': 'Cortex-M3', 'c-language': 'C 语言',
  toolchain: '工具链', memory: '内存', interrupt: '中断', debug: '调试',
  boot: '启动', clock: '时钟', linker: '链接', build: '构建', timer: '定时器',
  power: '电源', systick: 'SysTick', windows: 'Windows', newlib: 'newlib',
}
const tags = [...new Set(data.flatMap(p => p.tags))].map(tag => ({
  tag, name: names[tag] ?? tag.toUpperCase(), count: data.filter(p => p.tags.includes(tag)).length,
})).sort((a, b) => b.count - a.count)
const active = ref('')
const query = ref('')
const matches = computed(() => data.filter(p => (!active.value || p.tags.includes(active.value)) &&
  p.title.toLowerCase().includes(query.value.trim().toLowerCase())))
function readTag() {
  const key = location.hash.slice(1)
  active.value = tags.some(t => t.tag === key) ? key : ''
}
function selectTag(tag: string) {
  active.value = tag
  history.replaceState(history.state, '', location.pathname + (tag && '#' + tag))
}
onMounted(() => {
  readTag()
  window.addEventListener('hashchange', readTag)
})
onUnmounted(() => window.removeEventListener('hashchange', readTag))
</script>

<template>
  <main class="topic-index">
    <h1>主题索引</h1>
    <div class="filters" role="group" aria-label="筛选主题">
      <button :aria-pressed="!active" @click="selectTag('')">全部</button>
      <button v-for="t in tags" :key="t.tag" :aria-pressed="active === t.tag" @click="selectTag(t.tag)">
        {{ t.name }} <small>{{ t.count }}</small>
      </button>
    </div>
    <div class="search">
      <input v-model="query" type="search" placeholder="在当前主题中搜索标题" aria-label="在当前主题中搜索标题">
      <span aria-live="polite">{{ matches.length }} 页</span>
    </div>
    <a v-for="page in matches" :key="page.url" :href="withBase(page.url)">{{ page.title }} <span>→</span></a>
    <p v-if="!matches.length">没找到匹配的标题，试试其他关键词。</p>
  </main>
</template>

<style scoped>
.topic-index { max-width: 960px; margin: 0 auto; padding: 54px 24px 96px; }
h1 { font-size: 32px; line-height: 1.4; font-weight: 700; }
.filters { display: flex; flex-wrap: wrap; gap: 9px; margin: 28px 0 36px; }
button, input { border: 1px solid var(--vp-c-divider); border-radius: 5px; padding: 6px 12px; font-size: 14px; }
small { font-family: var(--vp-font-family-mono); opacity: .8; }
button[aria-pressed=true] { background: var(--vp-c-brand-3); border-color: transparent; color: white; }
button:hover, input:focus { border-color: var(--vp-c-brand-1); }
.search, a { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 0; border-bottom: 1px solid var(--vp-c-divider); }
input { width: min(80%, 360px); background: var(--vp-c-bg-soft); }
span { font-size: 14px; white-space: nowrap; color: var(--vp-c-text-2); }
a:hover, a:hover span { color: var(--vp-c-brand-1); }
p { margin-top: 24px; }
</style>
