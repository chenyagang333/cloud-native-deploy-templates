import { categories, ICONS, type CategoryDefinition } from './categories'

export interface HomeFooterResource {
  text: string
  iconUrl: string
  link: string
}

export interface HomeLocaleContent {
  heroTitle: string
  heroSubtitle: string
  searchPlaceholder: string
  searchButton: string
  sectionHeading: string
  categories: CategoryDefinition[]
  footer: {
    resourcesTitle: string
    resources: HomeFooterResource[]
    socialTitle: string
    copyright: string
  }
}

export const homeContent: Record<'en-us' | 'zh-cn', HomeLocaleContent> = {
  'en-us': {
    heroTitle: 'Deploy templates from source to VM',
    heroSubtitle:
      'Explore reusable Docker and VM deployment templates for .NET, React, and future application stacks.',
    searchPlaceholder: 'Search deployment templates...',
    searchButton: 'Search',
    sectionHeading: 'All templates',
    categories: categories['en-us'],
    footer: {
      resourcesTitle: 'Related resource',
      resources: [
        {
          text: 'Learn',
          iconUrl: ICONS.logo,
          link: 'https://learn.zzxwzj.com/',
        },
      ],
      socialTitle: 'Social',
      copyright: '© 2026-present Cloud Native Deploy Templates.',
    },
  },
  'zh-cn': {
    heroTitle: '从源码到虚拟机部署模板',
    heroSubtitle:
      '浏览可复用的 Docker 与虚拟机部署模板，覆盖 .NET、React 和未来应用栈。',
    searchPlaceholder: '搜索部署模板...',
    searchButton: '搜索',
    sectionHeading: '全部模板',
    categories: categories['zh-cn'],
    footer: {
      resourcesTitle: '相关资源',
      resources: [
        {
          text: 'Learn',
          iconUrl: ICONS.logo,
          link: 'https://learn.zzxwzj.com/',
        },
      ],
      socialTitle: '社交链接',
      copyright: '© 2026-present Cloud Native Deploy Templates.',
    },
  },
}
