<script setup lang="ts">
import { onMounted } from 'vue'
import { useData, useRouter, withBase } from 'vitepress'
import type { DefaultTheme } from 'vitepress'
import { lastRead, resumeReading } from '../reader'
import BoardFigure from './BoardFigure.vue'

const router = useRouter()
// 路由查找锚点时，异步加载的首页可能还没有挂载。
onMounted(() => {
  if (location.hash === '#courses') document.getElementById('courses')?.scrollIntoView()
})
const { theme } = useData<DefaultTheme.Config>()
const sidebar = theme.value.sidebar as Record<string, DefaultTheme.SidebarItem[]>
const stations = sidebar['/tutorial/'].filter(s => s.link !== '/tutorial/')
function pageCount(item: DefaultTheme.SidebarItem): number {
  return Number(!!item.link) + (item.items ?? []).reduce((sum, child) => sum + pageCount(child), 0)
}

// 首页只补充导读和分组，标题、顺序、链接与页数都来自目录。
const introductions: Record<string, string> = {
  '00-foundations': '认一认手里的板子，读懂点灯程序。',
  '01-toolchain': '在 Windows 或 WSL 下编译、烧录第一个工程。',
  '02-processor': '跟着一条指令，看看寄存器和流水线怎样工作。',
  '03-memory': '沿着地址找出 Flash、SRAM 和外设的位置。',
  '04-exceptions': '中断来了，处理器怎样保存现场？',
  '05-boot-and-clock': '从复位向量跟到 main，算一算时钟频率。',
  '06-linking-and-runtime': '翻开链接脚本，找出全局变量的初值。',
  '07-debug': '用断点和观察点追查一次意外的写入。',
  '08-peripherals': '让定时器计时，让串口发出第一个字节。',
  '09-rtos': '读一遍移植代码，看任务怎样切换。',
  '10-capstone': '自己选一个控制需求，交付一份裸机工程。',
}
const groups = [
  { title: '准备开发环境', start: '00-foundations', icon: 'M3 4h18v13H3zM8 21h8M12 17v4M7 8l3 2-3 2m6 0h4' },
  { title: '认识 Cortex-M3', start: '02-processor', icon: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3' },
  { title: '从复位到 main', start: '05-boot-and-clock', icon: 'M2 18h4V6h6v12h6V6h4' },
  { title: '调试与外设', start: '07-debug', icon: 'M3 3h18v15H3zM7 21h10M5 11h3l2-5 4 9 2-4h3' },
  { title: '任务切换与结业', start: '09-rtos', icon: 'M5 21V4m0 0c5-5 9 4 15 0v11c-6 4-10-5-15 0' },
].map(group => ({ ...group, rows: [] as { title: string, url: string, num: string, pages: number, desc: string }[] }))
let group = groups[0]
stations.forEach((s, i) => {
  const key = s.link!.split('/')[2]
  group = groups.find(g => g.start === key) ?? group
  group.rows.push({ title: s.text!, url: withBase(s.link!), num: String(i + 1).padStart(2, '0'), pages: pageCount(s), desc: introductions[key] })
})
</script>

<template>
  <main class="forge-home">
    <section class="cover">
      <div class="intro">
        <p class="platform"><svg viewBox="0 0 42 14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M0 12h8V2h10v10h10V2h10v10h4"/></svg> ARM CORTEX-M3</p>
        <h1>ST-<span>Forge</span><small>STM32 裸机开发工坊</small></h1>
        <p class="summary">从点亮 Blue Pill 上的第一盏灯开始，<wbr>跟着一段 C 程序，看看 STM32 是怎样工作的。</p>
        <div class="actions">
          <a class="start" :href="withBase('/tutorial/00-foundations/')">开始阅读 <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M2 10h15m-6-6 6 6-6 6"/></svg></a>
          <a :href="withBase('/tutorial/01-toolchain/')"><svg aria-hidden="true" viewBox="0 0 20 20"><rect x="1.5" y="3" width="17" height="14" rx="2"/><path d="m5 7 3 3-3 3m6 0h4"/></svg>搭建环境</a>
        </div>
        <button v-if="lastRead" class="resume" @click="resumeReading(router, lastRead)">继续阅读 · {{ lastRead.title }}</button>
      </div>
      <BoardFigure />
    </section>

    <section id="courses" aria-labelledby="course-title">
      <header>
        <h2 id="course-title">课程目录</h2>
        <span>{{ stations.length }} 站 · {{ stations.reduce((n, s) => n + pageCount(s), 0) }} 页</span>
        <a :href="withBase('/tutorial/')">课程导读 <span aria-hidden="true">→</span></a>
      </header>
      <div v-for="section in groups" :key="section.start" class="part">
        <h3><svg aria-hidden="true" viewBox="0 0 24 24"><path :d="section.icon"/></svg>{{ section.title }}</h3>
        <div>
          <a v-for="row in section.rows" :key="row.url" class="row" :href="row.url">
            <span class="num">{{ row.num }}</span>
            <strong>{{ row.title }}</strong>
            <span class="description">{{ row.desc }}</span>
            <span class="pages">{{ row.pages }} 页</span>
            <svg aria-hidden="true" viewBox="0 0 20 20"><path d="m7 4 6 6-6 6"/></svg>
          </a>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.forge-home {
  --ink: var(--vp-c-text-1);
  --blue: var(--vp-c-brand-1);
  max-width: 1248px;
  padding: 0 48px;
  margin: 0 auto;
  color: var(--ink);
}
.cover {
  display: grid;
  grid-template-columns: 42% 55%;
  gap: 3%;
  align-items: center;
  padding: clamp(40px, 4.8vw, 74px) 0 clamp(44px, 5vw, 76px);
}
.intro { min-width: 0; position: relative; }
.platform {
  display: flex;
  align-items: center;
  gap: 12px;
  font: 600 13px/1.5 var(--vp-font-family-mono);
  color: var(--blue);
  letter-spacing: .12em;
}
.platform svg { width: 38px; }
h1 { margin: 16px 0 22px; font-size: clamp(58px, 6.55vw, 88px); font-weight: 750; line-height: 1.08; letter-spacing: -.058em; }
h1 span { color: var(--blue); }
h1 small { display: block; margin-top: 10px; font-size: clamp(26px, 2.75vw, 37px); font-weight: 700; line-height: 1.35; letter-spacing: -.02em; }
.summary { max-width: 24em; font-size: 17px; line-height: 1.85; color: var(--vp-c-text-2); text-wrap: balance; }
.actions { display: flex; gap: 14px; margin-top: 30px; }
.actions a {
  display: inline-flex; align-items: center; justify-content: center; gap: 10px;
  font-size: 15px; font-weight: 550; padding: 11px 21px; border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg); border-radius: 7px;
}
.actions svg, .part svg { width: 18px; fill: none; stroke: currentColor; stroke-width: 1.65; stroke-linecap: round; stroke-linejoin: round; }
.actions .start { background: var(--vp-c-brand-3); border-color: var(--vp-c-brand-3); color: white; }
.actions .start:hover { background: var(--vp-c-brand-2); }
.actions a:not(.start):hover { border-color: var(--blue); color: var(--blue); }
.resume { margin-top: 16px; color: var(--blue); font-size: 14px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.resume:hover, header a:hover { text-decoration: underline; text-underline-offset: 4px; }
#courses { scroll-margin-top: 90px; }
header { display: flex; align-items: baseline; gap: 16px; padding-bottom: 20px; border-bottom: 2px solid var(--ink); }
h2 { font-size: 28px; font-weight: 700; line-height: 1.35; }
header > span { color: var(--vp-c-text-2); font-size: 14px; }
header a { margin-left: auto; font-size: 15px; font-weight: 550; color: var(--blue); }
.part { display: grid; grid-template-columns: 24% 1fr; border-bottom: 1px solid var(--vp-c-border); }
h3 { display: flex; gap: 12px; align-items: center; font-weight: 600; font-size: 17px; align-self: start; margin: 26px 0; }
h3 svg { color: var(--blue); width: 23px; }
.row { display: grid; grid-template-columns: 38px minmax(150px, 22%) 1fr 45px 16px; align-items: center; min-height: 76px; gap: 12px; padding: 12px 6px; }
.row + .row { border-top: 1px solid var(--vp-c-divider); }
.row:is(:hover, :focus-visible) { background: var(--vp-c-bg-soft); color: var(--blue); }
.num { font: 500 17px/1.5 var(--vp-font-family-mono); color: var(--blue); }
strong { font-size: 16px; font-weight: 600; }
.description, .pages { font-size: 14px; color: var(--vp-c-text-2); }
.pages { font-variant-numeric: tabular-nums; text-align: right; }
.row svg { width: 15px; color: var(--vp-c-text-2); }
@media (max-width: 1080px) {
  .forge-home { padding: 0 32px; }
  .row { grid-template-columns: 32px 1fr 44px 15px; gap: 4px 12px; }
  .description { grid-column: 2; grid-row: 2; }
  .pages, .row svg, .num { grid-row: 1 / 3; }
  .pages { grid-column: 3; }
  .row svg { grid-column: 4; }
  .summary { font-size: 16px; }
}
@media (max-width: 800px) {
  .forge-home { max-width: 640px; padding: 0 24px; }
  .cover { display: flex; flex-direction: column; align-items: stretch; gap: 32px; padding: 34px 0 38px; }
  .summary { max-width: 28em; }
  .part { display: block; padding: 22px 0 8px; }
  h3 { margin: 0 0 6px; font-size: 16px; }
  h3 svg { width: 20px; }
  .row { padding: 14px 0; }
}
@media (max-width: 540px) {
  h1 { font-size: 52px; margin: 10px 0 14px; }
  h1 small { font-size: 24px; margin-top: 6px; }
  .platform { font-size: 11px; }
  .actions { margin-top: 20px; gap: 10px; }
  .actions a { font-size: 14px; padding: 9px 14px; gap: 7px; }
  header { gap: 10px; padding-bottom: 14px; }
  header > span { font-size: 12px; }
  header a { font-size: 13px; }
  h2 { font-size: 22px; }
  .row { grid-template-columns: 24px 1fr 38px 12px; gap: 4px 8px; }
  .num { font-size: 14px; grid-row: 1; }
  .pages { font-size: 12px; grid-row: 1; }
  .description { grid-column: 2 / 4; font-size: 13px; line-height: 1.65; }
  .row svg { grid-row: 1; }
  strong { font-size: 15px; }
}
</style>
