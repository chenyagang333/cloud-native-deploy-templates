<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import { homeContent } from '../../../_data/home'
import Hero from './Hero.vue'
import ResourceCards from './ResourceCards.vue'

const { lang } = useData()

const content = computed(() =>
  lang.value.startsWith('zh') ? homeContent['zh-cn'] : homeContent['en-us'],
)
</script>

<template>
  <div class="learn-home">
    <Hero :content="content" />
    <ResourceCards
      :heading="content.sectionHeading"
      :categories="content.categories"
    />
  </div>
</template>
