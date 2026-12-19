<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { withBase } from 'vitepress'

const props = withDefaults(
  defineProps<{
    iconUrl?: string
    fallback?: string
    size?: number
  }>(),
  {
    iconUrl: '',
    fallback: '?',
    size: 26,
  },
)

const loaded = ref(false)
const failed = ref(false)
const imgRef = ref<HTMLImageElement | null>(null)

const resolvedUrl = computed(() => {
  if (!props.iconUrl) return ''
  return props.iconUrl.startsWith('/')
    ? withBase(props.iconUrl)
    : props.iconUrl
})

function syncImgState() {
  const img = imgRef.value
  if (img?.complete) {
    if (img.naturalWidth > 0) {
      loaded.value = true
    } else {
      failed.value = true
    }
  }
}

onMounted(syncImgState)

watch(resolvedUrl, async () => {
  loaded.value = false
  failed.value = false
  await nextTick()
  syncImgState()
})
</script>

<template>
  <span
    class="learn-lazy-icon"
    :class="{
      'is-placeholder': !resolvedUrl || !loaded || failed,
      'is-loading': resolvedUrl && !loaded && !failed,
    }"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
    }"
    aria-hidden="true"
  >
    <span v-if="!resolvedUrl || !loaded || failed" class="learn-lazy-fallback">
      {{ fallback }}
    </span>
    <img
      v-if="resolvedUrl && !failed"
      ref="imgRef"
      :src="resolvedUrl"
      alt=""
      :width="size"
      :height="size"
      loading="lazy"
      decoding="async"
      class="learn-lazy-img"
      :class="{ 'is-visible': loaded }"
      @load="loaded = true"
      @error="failed = true"
    />
  </span>
</template>

<style scoped>
.learn-lazy-icon {
  position: relative;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--vp-c-brand-1);
  overflow: hidden;
}

.learn-lazy-icon.is-placeholder {
  background: var(--vp-c-brand-soft);
}

.learn-lazy-icon.is-loading {
  animation: learn-lazy-pulse 1.4s ease-in-out infinite;
}

.learn-lazy-fallback {
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1;
}

.learn-lazy-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0;
  transition: opacity 0.2s ease;
}

.learn-lazy-img.is-visible {
  opacity: 1;
}

@keyframes learn-lazy-pulse {
  0%,
  100% {
    opacity: 0.65;
  }
  50% {
    opacity: 1;
  }
}
</style>
