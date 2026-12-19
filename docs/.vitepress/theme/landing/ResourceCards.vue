<script setup lang="ts">
import { computed } from 'vue'
import type { CategoryDefinition } from '../../../_data/categories'
import InfoCard from '../components/InfoCard.vue'

const props = defineProps<{
  heading: string
  categories: CategoryDefinition[]
}>()

const categoryCards = computed(() =>
  props.categories.map((cat) => ({
    iconUrl: cat.iconUrl,
    title: cat.title,
    subtitle: cat.description,
    link: cat.link,
  })),
)
</script>

<template>
  <section class="learn-section">
    <h2 class="learn-section-heading">{{ heading }}</h2>
    <div class="learn-cards-grid">
      <InfoCard
        v-for="card in categoryCards"
        :key="card.link"
        :card="card"
      />
    </div>
  </section>
</template>

<style scoped>
.learn-section {
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
  padding: 48px var(--learn-content-gutter) 56px;
}

@media (min-width: 768px) {
  .learn-section {
    padding: 48px var(--learn-content-gutter) 64px;
  }
}

.learn-section-heading {
  text-align: center;
  font-size: 1.65rem;
  font-weight: 700;
  color: var(--vp-c-text-1);
  margin: 0 0 32px;
}

.learn-cards-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}

@media (max-width: 960px) {
  .learn-cards-grid {
    grid-template-columns: 1fr;
  }
}
</style>
