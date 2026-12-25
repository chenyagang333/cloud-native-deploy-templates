<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import { Icon } from '@iconify/vue'
import { homeContent } from '../../../_data/home'
import LazyIcon from '../components/LazyIcon.vue'

const { lang } = useData()

const footer = computed(() =>
  lang.value.startsWith('zh') ? homeContent['zh-cn'].footer : homeContent['en-us'].footer,
)
</script>

<template>
  <footer class="learn-footer">
    <div class="learn-footer-main">
      <div class="learn-footer-col">
        <p class="learn-footer-heading">{{ footer.resourcesTitle }}</p>
        <ul class="learn-footer-list">
          <li v-for="item in footer.resources" :key="item.link">
            <a
              :href="item.link"
              class="learn-footer-link learn-footer-resource"
              target="_blank"
              rel="noopener noreferrer"
            >
              <LazyIcon
                :icon-url="item.iconUrl"
                :fallback="item.text.slice(0, 1).toUpperCase()"
                :size="20"
              />
              <span>{{ item.text }}</span>
            </a>
          </li>
        </ul>
      </div>

      <div class="learn-footer-col">
        <p class="learn-footer-heading">{{ footer.socialTitle }}</p>
        <ul class="learn-footer-list">
          <li>
            <a
              href="https://github.com/chenyagang333/cloud-native-deploy-templates"
              class="learn-footer-link learn-footer-social"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon icon="simple-icons:github" class="learn-footer-gh-icon" aria-label="GitHub" />
              <span>GitHub</span>
            </a>
          </li>
        </ul>
      </div>

    </div>

    <div class="learn-footer-bottom">
      <p class="learn-footer-copy">{{ footer.copyright }}</p>
    </div>
  </footer>
</template>

<style scoped>
.learn-footer {
  position: relative;
  z-index: 20;
  border-top: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
}

.learn-footer-main {
  padding: 40px var(--learn-content-gutter) 56px;
  display: flex;
  flex-direction: column;
  gap: 40px;
}

@media (min-width: 768px) {
  .learn-footer-main {
    padding: 56px var(--learn-content-gutter) 72px;
    flex-direction: row;
    justify-content: space-between;
  }
}

.learn-footer-heading {
  margin: 0 0 20px;
  font-size: 12px;
  font-weight: 600;
  font-family: var(--vp-font-family-mono);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--vp-c-text-2);
}

.learn-footer-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.learn-footer-link {
  font-size: 15px;
  line-height: 1.5;
  color: var(--vp-c-text-1);
  text-decoration: none;
  transition: color 0.15s;
}

.learn-footer-link:hover {
  color: var(--learn-accent);
}

.learn-footer-resource,
.learn-footer-social {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.learn-footer-gh-icon {
  width: 18px;
  height: 18px;
  display: inline-block;
}

.learn-footer-bottom {
  border-top: 1px solid var(--vp-c-divider);
  padding: 20px var(--learn-content-gutter);
}

.learn-footer-copy {
  margin: 0;
  font-size: 14px;
  color: var(--vp-c-text-2);
}
</style>
