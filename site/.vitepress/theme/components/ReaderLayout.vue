<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'
import {
  articlePath, currentSpot, lastRead, loadReaderSettings, measureProgress,
  remember, saveSidebarWidth, type ReadingSpot,
} from '../reader'

const { page } = useData()
const progress = ref(0)
const sideEdge = ref(0)
const width = ref(272)
const minWidth = 240
const maxWidth = ref(440)
const dragging = ref(false)
let preferredWidth: number | null = null
let originalWidth = ''
let originalSize = ''
let dragStart: { pointer: number, x: number, width: number } | null = null
let sidebar: HTMLElement | null = null
let observer: ResizeObserver | undefined
let frame = 0
let timer = 0
let pending: ReadingSpot | null = null
let reading = false

function flush() {
  clearTimeout(timer)
  if (pending) remember(pending)
  pending = null
}

function onScroll() {
  if (!reading) return
  pending = currentSpot(page.value)
  lastRead.value = pending
  progress.value = pending.progress
  clearTimeout(timer)
  timer = window.setTimeout(flush, 350)
}

function onVisibility() {
  if (document.visibilityState === 'hidden') flush()
}

function measure() {
  if (reading) progress.value = measureProgress()
  sideEdge.value = sidebar ? sidebar.offsetLeft + sidebar.offsetWidth : 0
}

// 只滚动目录。scrollIntoView 也可能移动正文，覆盖 VitePress 的锚点定位。
function revealCurrent() {
  const item = sidebar?.querySelector<HTMLElement>('.VPSidebarItem.is-active > .item')
  if (!sidebar || !item) return
  const bounds = sidebar.getBoundingClientRect()
  const top = bounds.top + (sidebar.querySelector('.curtain')?.clientHeight ?? 0)
  const active = item.getBoundingClientRect()
  if (active.top < top + 12 || active.bottom > bounds.bottom - 12) {
    sidebar.scrollTop += (active.top + active.bottom - top - bounds.bottom) / 2
  }
}

function enterPage() {
  flush()
  reading = false
  progress.value = 0
  cancelAnimationFrame(frame)
  observer?.disconnect()
  // 等默认主题展开当前目录，并完成路由切换时的滚动。
  frame = requestAnimationFrame(() => {
    sidebar = document.querySelector<HTMLElement>('.VPSidebar')
    const doc = document.querySelector<HTMLElement>('.VPDoc .vp-doc')
    if (doc) observer?.observe(doc)
    if (sidebar) observer?.observe(sidebar)
    reading = !!doc && !!articlePath(page.value)
    measure()
    revealCurrent()
    // 再次打开同一页时保留原位置，直到读者开始滚动。
    if (reading && (progress.value > 0 || lastRead.value?.path !== articlePath(page.value))) {
      remember(currentSpot(page.value))
    }
  })
}

function clamp(value: number) {
  return Math.min(maxWidth.value, Math.max(minWidth, Math.round(value)))
}

function applyWidth() {
  const root = document.documentElement
  maxWidth.value = Math.min(440, Math.floor(window.innerWidth * 0.34))
  if (preferredWidth === null || window.innerWidth < 960) {
    root.style.setProperty('--vp-sidebar-width', originalWidth)
    width.value = parseInt(getComputedStyle(root).getPropertyValue('--vp-sidebar-width'), 10) || 272
  } else {
    width.value = clamp(preferredWidth)
    root.style.setProperty('--vp-sidebar-width', `${width.value}px`)
  }
  measure()
}

function startDrag(event: PointerEvent) {
  if (event.button !== 0 || dragStart) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  dragStart = { pointer: event.pointerId, x: event.clientX, width: width.value }
  dragging.value = true
}

function moveDrag(event: PointerEvent) {
  if (dragStart?.pointer !== event.pointerId) return
  preferredWidth = clamp(dragStart.width + event.clientX - dragStart.x)
  applyWidth()
}

function finishDrag() {
  if (!dragStart) return
  dragStart = null
  dragging.value = false
  saveSidebarWidth(preferredWidth)
  revealCurrent()
}

function setWidth(value: number | null) {
  preferredWidth = value === null ? null : clamp(value)
  applyWidth()
  saveSidebarWidth(preferredWidth)
  revealCurrent()
}

function resize() {
  applyWidth()
  revealCurrent()
}

watch(() => page.value.relativePath, enterPage, { flush: 'post' })
onMounted(() => {
  const root = document.documentElement
  originalWidth = root.style.getPropertyValue('--vp-sidebar-width')
  originalSize = root.style.getPropertyValue('--forge-reading-size')
  preferredWidth = loadReaderSettings()
  applyWidth()
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(measure)
  enterPage()
  window.addEventListener('resize', resize)
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', onVisibility)
})

onBeforeUnmount(() => {
  flush()
  cancelAnimationFrame(frame)
  observer?.disconnect()
  window.removeEventListener('resize', resize)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('pagehide', flush)
  document.removeEventListener('visibilitychange', onVisibility)
  document.documentElement.style.setProperty('--vp-sidebar-width', originalWidth)
  document.documentElement.style.setProperty('--forge-reading-size', originalSize)
})
</script>

<template>
  <div v-if="articlePath(page)" class="reader-progress" role="progressbar" aria-label="本页阅读进度"
    :aria-valuenow="Math.round(progress * 100)" :style="{ transform: `scaleX(${progress})` }" />
  <div v-if="sideEdge" class="reader-divider" :class="{ dragging }" :style="{ left: `${sideEdge}px` }"
    role="separator" tabindex="0" aria-label="调整目录宽度，左右键调节，回车恢复默认值"
    aria-orientation="vertical" aria-controls="VPSidebarNav" :aria-valuemin="minWidth" :aria-valuemax="maxWidth"
    :aria-valuenow="width" :aria-valuetext="`${width} 像素`" title="拖动调整目录宽度，双击恢复默认值"
    @pointerdown="startDrag" @pointermove="moveDrag" @lostpointercapture="finishDrag"
    @dblclick="setWidth(null)" @keydown.enter.prevent="setWidth(null)"
    @keydown.left.prevent="setWidth(width - 12)" @keydown.right.prevent="setWidth(width + 12)"
    @keydown.home.prevent="setWidth(minWidth)" @keydown.end.prevent="setWidth(maxWidth)" />
</template>

<style scoped>
:global(:root) { --forge-reading-size: 16px; }
.reader-progress {
  position: fixed;
  top: var(--vp-layout-top-height, 0px);
  inset-inline: 0;
  height: 2px;
  z-index: calc(var(--vp-z-index-nav) + 1);
  background: var(--vp-c-brand-1);
  transform-origin: left;
  pointer-events: none;
}
.reader-divider { display: none; }
@media (min-width: 960px) {
  .reader-divider, .reader-progress {
    top: calc(var(--vp-layout-top-height, 0px) + var(--vp-nav-height));
  }
  .reader-divider {
    display: grid;
    position: fixed;
    bottom: 0;
    width: 12px;
    transform: translateX(-50%);
    z-index: calc(var(--vp-z-index-sidebar) + 1);
    cursor: col-resize;
    touch-action: none;
    user-select: none;
    outline: none;
  }
  .reader-divider::after {
    content: '';
    place-self: center;
    width: 3px;
    height: 38px;
    border-radius: 2px;
    background: var(--vp-c-divider);
  }
  .reader-divider:is(:hover, :focus-visible, .dragging)::after {
    background: var(--vp-c-brand-1);
    height: 100%;
  }
}
</style>
