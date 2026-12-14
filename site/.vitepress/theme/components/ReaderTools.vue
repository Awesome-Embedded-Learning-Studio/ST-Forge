<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useData, useRouter } from 'vitepress'
import {
  addBookmark, articlePath, bookmarks, changeSize, currentSpot, lastRead,
  readingSize, removeBookmark, resumeReading, storageUnavailable, type ReadingSpot,
} from '../reader'

const props = defineProps<{ mobile?: boolean }>()
const { page } = useData()
const router = useRouter()
const closeScreen = inject<() => void>('close-screen', () => {})
const root = ref<HTMLElement>()
const toggle = ref<HTMLButtonElement>()
const open = ref(false)
const path = computed(() => articlePath(page.value))
const marked = computed(() => bookmarks.value.some(mark => mark.path === path.value))

function toggleBookmark() {
  if (marked.value) removeBookmark(path.value)
  else addBookmark(currentSpot(page.value))
}

function visit(spot: ReadingSpot) {
  open.value = false
  if (props.mobile) closeScreen()
  void resumeReading(router, spot)
}

function escape() {
  if (!open.value) return
  open.value = false
  toggle.value?.focus()
}

watch(() => page.value.relativePath, () => { open.value = false })
watch(open, (visible, _, cleanup) => {
  if (!visible) return
  const dismiss = (event: Event) => {
    if (event.target instanceof Node && !root.value?.contains(event.target)) open.value = false
  }
  const small = window.matchMedia('(max-width: 767px)')
  const close = () => { open.value = false }
  document.addEventListener('pointerdown', dismiss)
  document.addEventListener('focusin', dismiss)
  small.addEventListener('change', close)
  cleanup(() => {
    document.removeEventListener('pointerdown', dismiss)
    document.removeEventListener('focusin', dismiss)
    small.removeEventListener('change', close)
  })
})
</script>

<template>
  <div ref="root" class="reader-tools" :class="{ mobile }" @keydown.esc="escape">
    <button v-if="!mobile" ref="toggle" type="button" class="reader-toggle"
      aria-label="阅读工具" title="阅读工具" aria-controls="forge-reader-panel"
      :aria-expanded="open" @click="open = !open">Aa</button>
    <section v-if="mobile || open" :id="mobile ? undefined : 'forge-reader-panel'"
      class="reader-panel" aria-label="阅读工具">
      <div class="size-row">
        <span>正文字号</span>
        <div class="size-buttons">
          <button type="button" aria-label="减小字号" :disabled="readingSize <= 14"
            @click="changeSize(readingSize - 1)">−</button>
          <button type="button" class="size-value" :aria-label="`当前 ${readingSize} 像素，恢复默认字号`"
            title="恢复默认字号" @click="changeSize(16)"><span aria-live="polite">{{ readingSize }} px</span></button>
          <button type="button" aria-label="增大字号" :disabled="readingSize >= 22"
            @click="changeSize(readingSize + 1)">+</button>
        </div>
      </div>
      <button v-if="path" type="button" class="bookmark-toggle" :aria-pressed="marked" @click="toggleBookmark">
        <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" :fill="marked ? 'currentColor' : 'none'"
          stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
          <path d="M4 3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v15l-6-4-6 4Z" />
        </svg>
        {{ marked ? '移除本页书签' : '在此处添加书签' }}
      </button>
      <div v-if="lastRead" class="reader-group">
        <div class="group-title">继续阅读</div>
        <button type="button" class="visit" @click="visit(lastRead)">
          <span>{{ lastRead.title }}</span>
          <span class="percent">{{ Math.round(lastRead.progress * 100) }}%</span>
        </button>
      </div>
      <div class="reader-group">
        <div class="group-title">我的书签</div>
        <p v-if="!bookmarks.length" class="hint">阅读教程时，可以在这里收藏当前段落。</p>
        <ul v-else>
          <li v-for="mark in bookmarks" :key="mark.path">
            <button type="button" class="visit" @click="visit(mark)">
              <span>{{ mark.title }}</span>
              <span class="percent">{{ Math.round(mark.progress * 100) }}%</span>
            </button>
            <button type="button" class="remove" title="移除书签" :aria-label="`移除书签：${mark.title}`"
              @click="removeBookmark(mark.path)">×</button>
          </li>
        </ul>
      </div>
      <p v-if="storageUnavailable" role="status" class="hint">浏览器无法保存设置和阅读记录，本次打开期间仍可使用。</p>
    </section>
  </div>
</template>

<style scoped>
.reader-tools {
  position: relative;
  margin-left: 12px;
  color: var(--vp-c-text-1);
  font-size: 14px;
  line-height: 1.5;
  white-space: normal;
}
.reader-tools button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  border-radius: 5px;
  color: inherit;
}
.reader-tools button:hover:not(:disabled), .reader-toggle[aria-expanded=true] {
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-brand-1);
}
.reader-tools button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}
.reader-tools button:disabled { opacity: .4; cursor: default; }
.reader-toggle { width: 36px; font-size: 16px; font-weight: 600; }
.reader-panel {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  width: 316px;
  max-height: calc(100dvh - var(--vp-nav-height) - 24px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-elv);
  box-shadow: var(--vp-shadow-2);
}
.size-row, .size-buttons, li { display: flex; align-items: center; }
.size-row { justify-content: space-between; padding-left: 6px; font-weight: 500; }
.size-buttons { border: 1px solid var(--vp-c-divider); border-radius: 6px; }
.size-buttons button, .remove { width: 34px; font-size: 18px; }
.size-buttons .size-value { width: 54px; font-size: 13px; font-variant-numeric: tabular-nums; }
.reader-tools .bookmark-toggle { gap: 6px; padding: 0 6px; margin-top: 8px; color: var(--vp-c-brand-1); }
.reader-group { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--vp-c-divider); }
.group-title, .hint, .percent, .reader-tools .remove { color: var(--vp-c-text-2); }
.group-title, .hint { margin: 0 6px 4px; font-size: 13px; }
.hint { margin-top: 8px; }
.reader-tools .visit {
  width: 100%;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  overflow-wrap: anywhere;
  padding: 7px 6px;
}
.percent { flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.remove { flex: none; }
.mobile { margin: 18px 0 0; }
.mobile .reader-panel {
  position: static;
  width: auto;
  max-height: none;
  padding: 14px 0 0;
  border: 0;
  border-top: 1px solid var(--vp-c-divider);
  border-radius: 0;
  overflow: visible;
  background: none;
  box-shadow: none;
}
.mobile button { min-height: 44px; }
.mobile .size-buttons button:not(.size-value), .mobile .remove { width: 44px; }
@media (max-width: 767px) {
  .reader-tools:not(.mobile) { display: none; }
}
</style>
