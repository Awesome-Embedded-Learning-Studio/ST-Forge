import type { PluginSimple } from 'markdown-it'

/**
 * 代码块右上角语言标签改写：只把 `output` 围栏的显示文本换成「运行结果」，
 * 其余语言标签保持 VitePress/Shiki 的原样。不改 DOM 结构，
 * VitePress 的复制按钮 / lang / pre 兄弟链原封不动。
 */
export const codeLabelPlugin: PluginSimple = (md) => {
  const fence = md.renderer.rules.fence
  if (!fence) return
  md.renderer.rules.fence = (...args) => {
    const html = fence(...args)
    return html.replace(/(<span class="lang">)output(<\/span>)/g, '$1运行结果$2')
  }
}
