import type { DefaultTheme } from 'vitepress'
import { categories } from './categories.ts'

function buildNav(locale: 'en-us' | 'zh-cn'): DefaultTheme.NavItem[] {
  const templates = categories[locale]
  return [
    {
      text: locale === 'zh-cn' ? '模板' : 'Templates',
      items: templates.map((cat) => ({
        text: cat.title,
        link: cat.link,
        activeMatch: cat.link,
      })),
    },
  ]
}

function getItemPrefix(link: string): string {
  const match = link.match(/^(\/(?:en-us\/|zh-cn\/)?[^/]+\/[^/]+\/)/)
  return match ? match[1] : link
}

function buildSidebar(locale: 'en-us' | 'zh-cn'): DefaultTheme.Sidebar {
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

export const enNav: DefaultTheme.NavItem[] = buildNav('en-us')
export const zhNav: DefaultTheme.NavItem[] = buildNav('zh-cn')

export const enSidebar: DefaultTheme.Sidebar = buildSidebar('en-us')
export const zhSidebar: DefaultTheme.Sidebar = buildSidebar('zh-cn')
