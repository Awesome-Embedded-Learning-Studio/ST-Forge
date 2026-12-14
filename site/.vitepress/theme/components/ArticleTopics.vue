<script setup lang="ts">
import { useData, withBase } from 'vitepress'
const { frontmatter } = useData()
</script>

<template>
  <nav v-if="frontmatter.tags?.length" class="article-topics" aria-label="本文主题">
    <a v-for="tag in frontmatter.tags" :key="tag" :href="withBase('/topics#' + encodeURIComponent(tag))"># {{ tag }}</a>
  </nav>
</template>

<style scoped>
.article-topics { display: flex; flex-wrap: wrap; gap: 8px 20px; margin-top: 40px; font: 14px/1.8 var(--vp-font-family-mono); color: var(--vp-c-brand-1); }
a:hover { text-decoration: underline; }
</style>
