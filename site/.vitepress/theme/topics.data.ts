import { createContentLoader } from 'vitepress'

interface TopicPage {
  title: string
  url: string
  tags: string[]
}

declare const data: TopicPage[]
export { data }

export default createContentLoader('tutorial/**/*.md', {
  transform(pages): TopicPage[] {
    return pages
      .filter(page => page.frontmatter.tags?.length)
      .map(({ url, frontmatter }) => ({ url, title: frontmatter.title, tags: frontmatter.tags }))
      .sort((a, b) => a.url.localeCompare(b.url, 'en'))
  },
})
