import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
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

// Lean theme extended: chapter navigation, reference cards, mermaid diagrams
// and lightboxes on top of the default theme. Usage of the layout slots is
// limited to the two lightbox modals, which must live at layout level.
export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'layout-top': () => [h(MermaidLightbox), h(ImageLightbox)],
    })
  },
  setup() {
    setupMermaid()
    setupDocImageZoom()
  },
  enhanceApp({ app }) {
    const componentMap = {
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
