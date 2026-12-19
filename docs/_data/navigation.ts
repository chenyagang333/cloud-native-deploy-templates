import type { DefaultTheme } from 'vitepress'
import { categories } from './categories.ts'

function buildNav(locale: 'en' | 'zh'): DefaultTheme.NavItem[] {
  const templates = categories[locale]
  const prefix = locale === 'zh' ? '/zh/' : '/'
  return [
    {
      text: locale === 'zh' ? '查看所有模板' : 'View all templates',
      link: `${prefix}templates/`,
      activeMatch: `${prefix}templates/`,
    },
    {
      text: locale === 'zh' ? '模板' : 'Templates',
      items: templates.map((cat) => ({
        text: cat.title,
        link: cat.link,
        activeMatch: cat.link,
      })),
    },
  ]
}

function getItemPrefix(link: string): string {
  const match = link.match(/^(\/(?:zh\/)?[^/]+\/[^/]+\/)/)
  return match ? match[1] : link
}

function buildSidebar(locale: 'en' | 'zh'): DefaultTheme.Sidebar {
  const result: DefaultTheme.Sidebar = {}
  for (const cat of categories[locale]) {
    for (const product of cat.products) {
      const prefix = getItemPrefix(product.link)
      const sidebarItems = product.pages
        .map((item) => ({
          text: item.title,
          link: item.link,
        }))

      if (sidebarItems.length) {
        result[prefix] = sidebarItems
      }
    }
  }
  return result
}

export const enNav: DefaultTheme.NavItem[] = buildNav('en')
export const zhNav: DefaultTheme.NavItem[] = buildNav('zh')

export const enSidebar: DefaultTheme.Sidebar = buildSidebar('en')
export const zhSidebar: DefaultTheme.Sidebar = buildSidebar('zh')
