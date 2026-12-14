<script setup lang="ts">
import { provide, toRef } from 'vue'

const props = withDefaults(defineProps<{ variant?: 'main' | 'sub' }>(), { variant: 'main' })
provide('chapterNavVariant', toRef(props, 'variant'))
</script>

<template>
  <nav class="chapter-nav" aria-label="章节目录">
    <slot />
  </nav>
</template>

<style scoped>
.chapter-nav {
  counter-reset: chapter;
  margin: 1.5em 0;
  border-block: 1px solid var(--vp-c-border);
}
</style>
