import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import SidebarCategoryLink from './components/SidebarCategoryLink.vue'
import Footer from './landing/Footer.vue'
import './styles.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'sidebar-nav-before': () => h(SidebarCategoryLink),
      'layout-bottom': () => h(Footer),
    })
  },
}
