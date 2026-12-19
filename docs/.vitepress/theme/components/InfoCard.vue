<script setup lang="ts">
import { withBase } from 'vitepress'
import LazyIcon from './LazyIcon.vue'
import type { InfoCardData } from '../../../_data/types'

defineProps<{
  card: InfoCardData
}>()
</script>

<template>
  <a :href="withBase(card.link)" class="learn-info-card">
    <div class="learn-info-head">
      <LazyIcon
        v-if="card.iconUrl || card.icon"
        :icon-url="card.iconUrl"
        :fallback="card.icon || card.title.slice(0, 1).toUpperCase()"
        :size="32"
      />
      <span class="learn-info-title">
        {{ card.title }}
      </span>
    </div>
    <p class="learn-info-subtitle">{{ card.subtitle }}</p>
  </a>
</template>

<style scoped>
.learn-info-card {
  background: var(--learn-card-bg);
  border-radius: 10px;
  padding: 20px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
  display: flex;
  flex-direction: column;
  gap: 10px;
  text-decoration: none;
  color: inherit;
  cursor: pointer;
}

.learn-info-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.learn-info-title {
  font-size: 1.12rem;
  font-weight: 700;
  line-height: 1.35;
  color: var(--vp-c-brand-1);
}

.learn-info-card:hover .learn-info-title {
  text-decoration: underline;
}

.learn-info-subtitle {
  margin: 0;
  font-size: 0.92rem;
  line-height: 1.55;
  color: var(--vp-c-text-2);
}
</style>
