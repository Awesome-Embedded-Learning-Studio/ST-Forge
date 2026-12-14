<script setup lang="ts">
import { inject, computed, unref, type Ref } from 'vue'

type Variant = 'main' | 'sub'
const props = defineProps<{ num?: string | number, href: string, desc?: string, variant?: Variant }>()
if (/\.md\s*$/.test(props.href)) {
  throw new Error(`ChapterLink 的地址不应带 .md 后缀：${props.href}`)
}
const parent = inject<Ref<Variant> | Variant>('chapterNavVariant', 'main')
const variant = computed(() => props.variant ?? unref(parent))
</script>

<template>
  <a :href="href" class="chapter-link" :class="`chapter-link--${variant}`">
    <span class="number" aria-hidden="true">{{ num == null ? '' : String(num).padStart(2, '0') }}</span>
    <span>
      <strong><slot /></strong>
      <span v-if="desc" class="description">{{ desc }}</span>
    </span>
    <span aria-hidden="true">→</span>
  </a>
</template>

<style scoped>
.vp-doc a.chapter-link {
  counter-increment: chapter;
  display: grid;
  grid-template-columns: 2em minmax(0, 1fr) auto;
  align-items: baseline;
  gap: .65em;
  padding: 1em .35em;
  font-weight: 400;
  line-height: 1.65;
  text-decoration: none;
}
.chapter-link + .chapter-link { border-top: 1px solid var(--vp-c-divider); }
.number { font: 500 .95em var(--vp-font-family-mono); }
.number:empty::before { content: counter(chapter, decimal-leading-zero); }
strong { color: var(--vp-c-text-1); font-weight: 600; }
.description { display: block; margin-top: .25em; font-size: .9em; color: var(--vp-c-text-2); }
.chapter-link:is(:hover, :focus-visible) { background: var(--vp-c-bg-soft); }
.chapter-link:is(:hover, :focus-visible) strong { color: var(--vp-c-brand-1); }
</style>
