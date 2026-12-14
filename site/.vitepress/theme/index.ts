import DefaultTheme from 'vitepress/theme'
import { defineAsyncComponent, h } from 'vue'
import ReaderLayout from './components/ReaderLayout.vue'
import ReaderTools from './components/ReaderTools.vue'
import ArticleTopics from './components/ArticleTopics.vue'
import type { Theme } from 'vitepress'
import ChapterNav from './components/ChapterNav.vue'
import ChapterLink from './components/ChapterLink.vue'
import RefLink from './components/RefLink.vue'
import ReferenceCard from './components/ReferenceCard.vue'
import ReferenceItem from './components/ReferenceItem.vue'
import MermaidLightbox from './components/MermaidLightbox.vue'
import ImageLightbox from './components/ImageLightbox.vue'
import { setupMermaid } from './mermaid-client'
import { setupDocImageZoom } from './image-client'
import { REGISTERED_COMPONENTS } from './component-names'
import './custom.css'
import './article-code.css'
import './article-quote.css'
import './article-table.css'
import './article-list.css'
import './lightbox.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'layout-top': () => [h(ReaderLayout), h(MermaidLightbox), h(ImageLightbox)],
      'nav-bar-content-after': () => h(ReaderTools),
      'nav-screen-content-after': () => h(ReaderTools, { mobile: true }),
      'doc-footer-before': () => h(ArticleTopics),
    })
  },
  setup() {
    setupMermaid()
    setupDocImageZoom()
  },
  enhanceApp({ app }) {
    const componentMap = {
      ForgeHome: defineAsyncComponent(() => import('./components/ForgeHome.vue')),
      TopicIndex: defineAsyncComponent(() => import('./components/TopicIndex.vue')),
      ChapterNav,
      ChapterLink,
      RefLink,
      ReferenceCard,
      ReferenceItem,
    } as const
    for (const name of REGISTERED_COMPONENTS) {
      app.component(name, componentMap[name])
    }
  },
} satisfies Theme
