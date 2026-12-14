import type MarkdownIt from 'markdown-it'
import type { ProjectConfig } from '../config/schema'
import { cppTemplateEscapePlugin } from './escape-cpp-templates'
import { kbdPlugin } from './kbd-plugin'
import { languageAliasPlugin } from './language-aliases'
import { mermaidPlugin } from './mermaid-plugin'
import { codeFoldPlugin } from './code-fold-plugin'
import { codeLabelPlugin } from './code-label-plugin'
import { tableWrapPlugin } from './table-wrap-plugin'

export function resolvePlugins(md: MarkdownIt, config: ProjectConfig): void {
  md.use(languageAliasPlugin)
  if (config.plugins.cppTemplateEscape) {
    cppTemplateEscapePlugin(md)
  }
  if (config.plugins.kbd) {
    md.use(kbdPlugin)
  }
  // mermaid 折叠须在 codeFold 之前：mermaidPlugin 把 mermaid fence 改型为
  // mermaid_diagram，codeFoldPlugin 就不会再把图表当普通代码块折叠。
  if (config.plugins.mermaid) {
    md.use(mermaidPlugin)
  }
  if (config.plugins.codeFold) {
    codeFoldPlugin(md)
  }
  if (config.plugins.codeLabel) {
    md.use(codeLabelPlugin)
  }
  if (config.plugins.tableWrap) {
    tableWrapPlugin(md)
  }
}
