<script setup lang="ts">
import { computed } from "vue";
import { useData, useRoute, withBase } from "vitepress";
import { categories } from "../../../_data/categories";
import LazyIcon from "./LazyIcon.vue";

const { lang } = useData();
const route = useRoute();

const activeCategory = computed(() => {
  const isZh = lang.value.startsWith("zh");
  const list = isZh ? categories['zh-cn'] : categories['en-us'];
  const currentPath = route.path;

  return (
    list.find((cat) => {
      const catBase = withBase(cat.link);
      return currentPath.startsWith(catBase);
    }) ?? null
  );
});

const activeItem = computed(() => {
  if (!activeCategory.value) return null;

  return (
    activeCategory.value.products.find((product) => {
      const itemUrl = withBase(product.link).replace(/\/$/, "");
      const itemPrefix = itemUrl.replace(/\/[^/]+$/, "") + "/";
      const currentPath = route.path.replace(/\/$/, "") + "/";
      return currentPath.startsWith(itemPrefix);
    }) ?? null
  );
});
</script>

<template>
  <div v-if="activeItem" class="learn-sidebar-context">
    <div class="learn-sidebar-item">
      <LazyIcon
        v-if="activeItem.iconUrl"
        :icon-url="activeItem.iconUrl"
        :fallback="activeItem.title.slice(0, 1).toUpperCase()"
        :size="30"
      />
      <span class="learn-sidebar-item-text">{{ activeItem.title }}</span>
    </div>
  </div>
</template>

<style scoped>
.learn-sidebar-context {
  padding-top: 0.625rem;
}

.learn-sidebar-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  color: var(--vp-c-text-1);
}

.learn-sidebar-item-text {
  font-size: 0.9375rem;
  font-weight: 700;
  line-height: 1.35;
}
</style>
