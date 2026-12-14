import { nextTick, ref } from 'vue'
import { withBase, type PageData, type Router } from 'vitepress'

export interface ReadingSpot {
  path: string
  title: string
  progress: number
}

const keys = {
  last: 'st-forge:reader:last:v1',
  bookmarks: 'st-forge:reader:bookmarks:v1',
  size: 'st-forge:reader:size:v1',
  width: 'st-forge:reader:sidebar:v1',
}

// 两个导航插槽和首页共用状态。只在 ReaderLayout 挂载后读写浏览器数据。
export const lastRead = ref<ReadingSpot | null>(null)
export const bookmarks = ref<ReadingSpot[]>([])
export const readingSize = ref(16)
export const storageUnavailable = ref(false)

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch (error) {
    if (!(error instanceof SyntaxError)) storageUnavailable.value = true
    return null
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    storageUnavailable.value = true
  }
}

function isSpot(value: unknown): value is ReadingSpot {
  if (!value || typeof value !== 'object') return false
  const spot = value as Partial<ReadingSpot>
  return typeof spot.path === 'string' && /^\/tutorial\/[\w/-]*$/.test(spot.path)
    && typeof spot.title === 'string' && typeof spot.progress === 'number'
    && spot.progress >= 0 && spot.progress <= 1
}

export function articlePath(page: PageData) {
  if (page.isNotFound || !page.relativePath.startsWith('tutorial/')) return ''
  return '/' + page.relativePath.replace(/(\/index)?\.md$/, suffix => suffix === '.md' ? '' : '/')
}

export function measureProgress() {
  const range = document.documentElement.scrollHeight - window.innerHeight
  return range > 0 ? Math.max(0, Math.min(window.scrollY / range, 1)) : 0
}

export function currentSpot(page: PageData): ReadingSpot {
  return { path: articlePath(page), title: page.title, progress: measureProgress() }
}

export function remember(spot: ReadingSpot) {
  if (!isSpot(spot)) return
  lastRead.value = spot
  save(keys.last, spot)
}

export function removeBookmark(path: string) {
  bookmarks.value = bookmarks.value.filter(mark => mark.path !== path)
  save(keys.bookmarks, bookmarks.value)
}

export function addBookmark(spot: ReadingSpot) {
  if (!isSpot(spot)) return
  bookmarks.value = [spot, ...bookmarks.value.filter(mark => mark.path !== spot.path)]
  save(keys.bookmarks, bookmarks.value)
}

function applySize(size: number) {
  readingSize.value = size
  document.documentElement.style.setProperty('--forge-reading-size', `${size}px`)
}

export function changeSize(size: number) {
  applySize(Math.min(22, Math.max(14, size)))
  save(keys.size, readingSize.value)
}

export function saveSidebarWidth(width: number | null) {
  save(keys.width, width)
}

export function loadReaderSettings() {
  const last = read(keys.last)
  const marks = read(keys.bookmarks)
  const size = read(keys.size)
  const width = read(keys.width)
  lastRead.value = isSpot(last) ? last : null
  bookmarks.value = Array.isArray(marks) ? marks.filter(isSpot) : []
  applySize(typeof size === 'number' && Number.isInteger(size) && size >= 14 && size <= 22 ? size : 16)
  return typeof width === 'number' && Number.isFinite(width) ? width : null
}

// 只有明确点击「继续阅读」或书签才调用。正常打开页面时让 VitePress 处理锚点和前进后退。
export async function resumeReading(router: Router, spot: ReadingSpot) {
  if (!isSpot(spot) || typeof window === 'undefined') return
  if (articlePath(router.route.data) !== spot.path) await router.go(withBase(spot.path))
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  if (articlePath(router.route.data) !== spot.path || !document.querySelector('.VPDoc .vp-doc')) return
  const range = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
  window.scrollTo({ top: Math.round(spot.progress * range), behavior: 'instant' })
  remember(spot)
}
