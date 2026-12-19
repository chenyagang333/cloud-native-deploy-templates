<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'

const props = defineProps<{
  ambientUrl: string
}>()

const resolvedAmbientUrl = computed(() =>
  props.ambientUrl.startsWith('/')
    ? withBase(props.ambientUrl)
    : props.ambientUrl,
)
</script>

<template>
  <header
    class="learn-ambient-header"
  >
    <div class="learn-ambient-header-bg" aria-hidden="true">
      <img
        :src="resolvedAmbientUrl"
        alt=""
        loading="lazy"
        decoding="async"
        class="learn-ambient-header-img"
      />
      <div class="learn-ambient-header-scrim" />
    </div>

    <div class="learn-ambient-header-inner">
      <slot />
    </div>
  </header>
</template>

<style scoped>
.learn-ambient-header {
  position: relative;
  width: 100%;
  overflow: hidden;
  background: var(--learn-hero-bg);
  border-bottom: 1px solid var(--learn-card-border);
  isolation: isolate;
  contain: paint;
  padding: 48px var(--learn-content-gutter);
}

@media (min-width: 768px) {
  .learn-ambient-header {
    padding: 66px var(--learn-content-gutter);
  }
}

.learn-ambient-header-bg {
  position: absolute;
  inset: -40px;
  z-index: 0;
  pointer-events: none;
  transition: none;
}

.learn-ambient-header-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(56px) saturate(1.9) contrast(1.08);
  opacity: 0.42;
  transform: scale(1.35);
  transition: none;
}

.learn-ambient-header-scrim {
  position: absolute;
  inset: 0;
  background: var(--learn-header-ambient-scrim);
  transition: none;
}

.learn-ambient-header-inner {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
}
</style>
