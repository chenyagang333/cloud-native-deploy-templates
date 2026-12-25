import { defineConfig } from 'vitepress'
import llmstxt from 'vitepress-plugin-llms'
import { enNav, enSidebar, zhNav, zhSidebar } from '../_data/navigation.ts'

const ogTitle = 'Cloud Native Deploy Templates'
const ogDescription =
  'Production-oriented deployment templates for Docker, VM, Kubernetes, .NET, and React'
const ogUrl = 'https://cloud-native-deploy-templates.zzxwzj.com'

export default defineConfig({
  title: 'Cloud Native Deploy Templates',
  description: ogDescription,
  cleanUrls: true,

  sitemap: {
    hostname: `${ogUrl}/`,
  },

  head: [
    ['link', { rel: 'icon', type: 'image/webp', href: '/logo.webp' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: ogTitle }],
    ['meta', { property: 'og:url', content: ogUrl }],
    ['meta', { property: 'og:description', content: ogDescription }],
    ['meta', { property: 'og:site_name', content: 'Cloud Native Deploy Templates' }],
    ['meta', { name: 'theme-color', content: '#6b1eb9' }],
  ],

  themeConfig: {
    logo: '/logo.webp',
    editLink: {
      pattern: 'https://github.com/chenyagang333/cloud-native-deploy-templates/edit/main/docs/:path',
      text: 'Suggest changes to this page',
    },
    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: {
                buttonText: 'Search',
                buttonAriaLabel: 'Search',
              },
            },
          },
          'zh-cn': {
            translations: {
              button: {
                buttonText: '搜索',
                buttonAriaLabel: '搜索文档',
              },
              modal: {
                displayDetails: '显示详细列表',
                resetButtonTitle: '重置搜索',
                backButtonTitle: '关闭搜索',
                noResultsText: '没有找到相关结果',
                footer: {
                  selectText: '选择',
                  selectKeyAriaLabel: '输入',
                  navigateText: '切换',
                  navigateUpKeyAriaLabel: '上方向键',
                  navigateDownKeyAriaLabel: '下方向键',
                  closeText: '关闭',
                  closeKeyAriaLabel: 'esc',
                },
              },
            },
          },
        },
      },
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/chenyagang333/cloud-native-deploy-templates' },
    ],
    outline: {
      level: [2, 3],
    },
  },

  locales: {
    root: {
      label: 'English',
      lang: 'en-US',
      link: '/en-us/',
      themeConfig: {
        nav: enNav,
        sidebar: enSidebar,
      },
    },
    'zh-cn': {
      label: '简体中文',
      lang: 'zh-CN',
      link: '/zh-cn/',
      title: '云原生部署模板',
      description: '产品文档、技术学习记录、培训与常见问题',
      themeConfig: {
        nav: zhNav,
        sidebar: zhSidebar,
        editLink: {
          pattern: 'https://github.com/chenyagang333/cloud-native-deploy-templates/edit/main/docs/:path',
          text: '在 GitHub 上编辑此页',
        },
        outline: {
          level: [2, 3],
          label: '页面导航',
        },
        docFooter: {
          prev: '上一页',
          next: '下一页',
        },
        lastUpdated: {
          text: '最后更新于',
        },
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        darkModeSwitchLabel: '主题',
      },
    },
  },

  transformHead(ctx) {
    const pagePath = ctx.page
      .replace(/(^|\/)index\.md$/, '$1')
      .replace(/\.md$/, '')

    if (ctx.page === '404.md') {
      ctx.head.push([
        'script',
        {},
        `(() => {
          const path = window.location.pathname
          let target

          if (path === '/zh' || path.startsWith('/zh/')) {
            target = path.replace(/^\\/zh(?=\\/|$)/, '/zh-cn')
          } else if (path === '/en' || path.startsWith('/en/')) {
            target = path.replace(/^\\/en(?=\\/|$)/, '/en-us')
          } else if (!path.startsWith('/en-us/') && path !== '/en-us' && !path.startsWith('/zh-cn/') && path !== '/zh-cn') {
            target = '/en-us' + (path.startsWith('/') ? path : '/' + path)
          }

          if (target) {
            window.location.replace(target + window.location.search + window.location.hash)
          }
        })()`,
      ])
    }

    if (pagePath !== '404') {
      const canonicalUrl = pagePath ? `${ogUrl}/${pagePath}` : `${ogUrl}/`
      ctx.head.push(
        ['link', { rel: 'canonical', href: canonicalUrl }],
        ['meta', { property: 'og:title', content: ctx.pageData.title }],
      )
    }
  },

  vite: {
    plugins: [
      llmstxt({
        ignoreFiles: ['404.md', 'index.md', 'en-us/index.md', 'zh-cn/index.md'],
        description: ogDescription,
      }),
    ],
  },
})
