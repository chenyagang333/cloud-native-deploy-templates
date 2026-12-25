<script setup lang="ts">
import { computed } from "vue";
import { useData } from "vitepress";
import { categories, type CategoryKey } from "../../../_data/categories";
import InfoCard from "./InfoCard.vue";
import LazyIcon from "./LazyIcon.vue";
import AmbientHeader from "./AmbientHeader.vue";

const props = defineProps<{
  category: CategoryKey;
}>();

const { lang } = useData();

const activeCategory = computed(() => {
  const list = lang.value.startsWith("zh") ? categories['zh-cn'] : categories['en-us'];
  return list.find((c) => c.id === props.category) ?? list[0];
});
</script>

<template>
  <div class="learn-directory">
    <AmbientHeader
      :ambient-url="activeCategory.iconUrl"
    >
        <div class="learn-directory-title-row">
          <LazyIcon
            :icon-url="activeCategory.iconUrl"
            :fallback="activeCategory.title.slice(0, 1).toUpperCase()"
            :size="42"
          />
          <h1 class="learn-directory-title">{{ activeCategory.title }}</h1>
        </div>
        <p class="learn-directory-desc">{{ activeCategory.description }}</p>
    </AmbientHeader>

    <div class="learn-directory-body">
      <div v-if="activeCategory.products.length" class="learn-directory-grid">
        <InfoCard
          v-for="item in activeCategory.products"
          :key="item.link"
          :card="item"
        />
      </div>
      <p v-else class="learn-directory-empty">{{ activeCategory.emptyText }}</p>
    </div>
  </div>
</template>

<style scoped>
.learn-directory {
  width: 100%;
}

.learn-directory-title-row {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 12px;
}

.learn-directory-title {
  margin: 0;
  font-size: clamp(2rem, 3.2vw, 2.5rem);
  font-weight: 700;
  line-height: 1.2;
  color: var(--vp-c-text-1);
}

.learn-directory-desc {
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.6;
  color: var(--vp-c-text-2);
  max-width: 680px;
}

.learn-directory-body {
  width: 100%;
  padding: 40px var(--learn-content-gutter) 64px;
}

.learn-directory-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}

@media (max-width: 960px) {
  .learn-directory-grid {
    grid-template-columns: 1fr;
  }
}

.learn-directory-empty {
  margin: 0;
  color: var(--vp-c-text-3);
  font-size: 0.95rem;
}
</style>
