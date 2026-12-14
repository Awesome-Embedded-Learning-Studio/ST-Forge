import { defineConfig } from 'vitepress'
import type { DefaultTheme } from 'vitepress'
import withDrawio from '@dhlx/vitepress-plugin-drawio'
import { buildSidebar } from './sidebar'
import { resolvePlugins } from '../plugins'
import type { ProjectConfig } from './schema'
import { resolve } from 'path'
import { readdirSync } from 'node:fs'

// ── Load project config ──────────────────────────────────
// This file is the VitePress entry point. It reads the user's
// project.config.ts and generates the full VitePress config.
//
// Usage: user creates project.config.ts at project root, and
// this file is imported as the VitePress site config.

// Import the project config from the project root.
// The path is relative to this file's location at:
//   site/.vitepress/config/index.ts
// So ../../../project.config reaches the project root.
import projectConfig from '../../../project.config'

const primaryLocale = projectConfig.locales.find(l => l.default)!
const defaultTitle = projectConfig.title[primaryLocale.code]
const defaultDesc = projectConfig.description[primaryLocale.code]
const githubUrl = `https://github.com/${projectConfig.github.owner}/${projectConfig.github.repo}`
const editPatternBase = `${githubUrl}/edit/${projectConfig.github.branch}/${projectConfig.github.documentsPath}`

// Resolve docsRoot relative to this file (site/.vitepress/config/)
const docsRoot = new URL(`../../../${projectConfig.documentsDir}`, import.meta.url).pathname.replace(/\/$/, '')

// Build locales config
function buildLocales(): Record<string, any> {
  const locales: Record<string, any> = {}

  for (const locale of projectConfig.locales) {
    const locKey = locale.default ? 'root' : (locale.prefix?.replace(/\//g, '') || locale.code)
    const title = projectConfig.title[locale.code]
    const desc = projectConfig.description[locale.code]

    const baseConfig: any = {
      label: locale.label,
      lang: locale.code,
      title,
      description: desc,
    }

    if (!locale.default && locale.prefix) {
      baseConfig.link = locale.prefix
    }

    // Add locale-specific theme config (edit link, nav)
    if (!locale.default) {
      baseConfig.themeConfig = {
        nav: projectConfig.nav[locale.code] || [],
        editLink: {
          pattern: `${editPatternBase}${locale.dir ? `/${locale.dir}` : ''}/:path`,
          text: `Edit this page on GitHub`,
        },
      }
    }

    locales[locKey] = baseConfig
  }

  return locales
}

const baseConfig = defineConfig({
  srcDir: `../${projectConfig.documentsDir}`,
  title: defaultTitle,
  description: defaultDesc,
  lang: primaryLocale.code,
  base: projectConfig.base,
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: false,

  vue: {
    template: {
      compilerOptions: {
        isCustomElement: (tag: string) => tag.includes('-') || tag.includes('.'),
      },
    },
  },

  locales: buildLocales(),

  head: [
    ['link', { rel: 'icon', href: projectConfig.favicon || `${projectConfig.base}forge.svg` }],
  ],

  markdown: {
    lineNumbers: true,
    // 运行输出保留独立的代码块标签，按纯文本显示。
    languages: [{ name: 'output', scopeName: 'text.output', patterns: [] }],
    math: projectConfig.plugins.math ?? false,
    theme: {
      light: 'github-light',
      dark: 'github-dark',
    },
    config(md) {
      resolvePlugins(md, projectConfig)
    },
  },

  vite: {
    plugins: [{
      // VitePress 1.6.4 卸载右侧目录后，滚动监听器的 100ms 延时回调仍会执行。
      // 快速从正文切回首页或主题索引时，目录和标记元素此时都已不存在。
      name: 'forge:guard-unmounted-outline',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/vitepress/dist/client/theme-default/composables/outline.js')) return
        return code.replace('function setActiveLink() {',
          'function setActiveLink() {\n        if (!container.value || !marker.value) return;')
      },
    }],
    publicDir: resolve(__dirname, '../public'),
    build: {
      chunkSizeWarningLimit: 5000,
    },
    ssr: {
      // mermaid / @panzoom/panzoom 都只在客户端 onMounted 后动态 import 求值，
      // SSR 构建阶段不能也不应打包求值（mermaid 访问 document、panzoom 访问 DOM）。
      external: ['mermaid', '@panzoom/panzoom'],
    },
    assetsInclude: projectConfig.plugins.drawio ? ['**/*.drawio'] : undefined,
  },

  themeConfig: {
    nav: projectConfig.nav[primaryLocale.code] || [],
    sidebar: buildSidebar(docsRoot, projectConfig),

    logo: '/forge.svg',
    outline: { label: '本页目录', level: [2, 3] },
    sidebarMenuLabel: '课程目录',
    returnToTopLabel: '回到顶部',
    darkModeSwitchLabel: '切换主题',
    darkModeSwitchTitle: '切换到深色模式',
    lightModeSwitchTitle: '切换到浅色模式',
    lastUpdated: { text: '最近更新' },
    docFooter: { prev: '上一篇', next: '下一篇' },
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索教程', buttonAriaLabel: '搜索教程' },
          modal: {
            displayDetails: '显示摘要', resetButtonTitle: '清空',
            noResultsText: '没找到相关内容', backButtonTitle: '返回',
            footer: { selectText: '打开', navigateText: '选择', closeText: '关闭' },
          },
        },
      },
    },

    editLink: {
      pattern: `${editPatternBase}/:path`,
      text: '在 GitHub 上编辑此页',
    },

    footer: {
      message: `<a href="${projectConfig.base}todo/">课程待办</a> · 使用 VitePress 构建`,
      copyright: projectConfig.copyright,
    },

    socialLinks: [
      { icon: 'github', link: githubUrl },
    ],
  } satisfies DefaultTheme.Config,
})

// drawio 支持：把 .drawio 文件当图片嵌进 Markdown（![描述](./xxx.drawio)）。
// 不传 zoom —— 插件会把它翻译成每张图的 toolbar 配置，GraphViewer 渲染的
// 悬浮工具条滚动后会飘到图外压正文（ModernCPP 2026-09-05 事故结论）。
// 避免没有 Draw.io 图纸时，所有页面都向第三方站点请求查看器。
const needsDrawio = projectConfig.plugins.drawio && readdirSync(docsRoot, { recursive: true })
  .some(file => file.endsWith('.drawio'))
export default needsDrawio
  ? withDrawio(baseConfig, {
      width: '100%',
      height: '600px',
      darkMode: 'auto',
      resize: true,
    })
  : baseConfig
