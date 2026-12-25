import type { ProductDefinition } from './types'

export type CategoryKey = 'dotnet-webapi' | 'react-spa'

export interface CategoryDefinition {
  id: CategoryKey
  title: string
  description: string
  iconUrl?: string
  officialUrl: string
  link: string
  emptyText: string
  products: ProductDefinition[]
}

export const ICONS = {
  logo: '/logo.webp',
} as const

export const categories: Record<'en-us' | 'zh-cn', CategoryDefinition[]> = {
  'en-us': [
    {
      id: 'dotnet-webapi',
      title: '.NET WebAPI',
      description: 'Standalone Docker and VM deployment with Nginx reverse proxy.',
      iconUrl: undefined,
      officialUrl: 'https://github.com/chenyagang333/cloud-native-deploy-templates',
      link: '/en-us/dotnet-webapi/',
      emptyText: 'No .NET WebAPI template items yet.',
      products: [
        {
          iconUrl: undefined,
          title: '.NET WebAPI',
          subtitle: 'Architecture, configuration, Docker, Nginx, GitHub Actions, and VM deployment.',
          link: '/en-us/dotnet-webapi/',
          pages: [
            { title: 'Overview', link: '/en-us/dotnet-webapi/' },
            { title: 'Deployment Files', link: '/en-us/dotnet-webapi/deployment-files' },
            { title: 'Pipeline Guide', link: '/en-us/dotnet-webapi/pipeline' },
            { title: 'Configuration Guide', link: '/en-us/dotnet-webapi/configuration' },
          ],
        },
      ],
    },
    {
      id: 'react-spa',
      title: 'React SPA',
      description: 'Standalone React and Nginx Docker deployment for Linux VMs.',
      iconUrl: undefined,
      officialUrl: 'https://github.com/chenyagang333/cloud-native-deploy-templates',
      link: '/en-us/react-spa/',
      emptyText: 'No React SPA template items yet.',
      products: [
        {
          iconUrl: undefined,
          title: 'React SPA',
          subtitle: 'Architecture, configuration, Docker, GitHub Actions, and VM deployment.',
          link: '/en-us/react-spa/',
          pages: [
            { title: 'Overview', link: '/en-us/react-spa/' },
            { title: 'Deployment Files', link: '/en-us/react-spa/deployment-files' },
            { title: 'Pipeline Guide', link: '/en-us/react-spa/pipeline' },
            { title: 'Configuration Guide', link: '/en-us/react-spa/configuration' },
          ],
        },
      ],
    },
  ],
  'zh-cn': [
    {
      id: 'dotnet-webapi',
      title: '.NET WebAPI',
      description: '独立的 Docker 与 Linux 虚拟机部署模板，包含 Nginx 反向代理。',
      iconUrl: undefined,
      officialUrl: 'https://github.com/chenyagang333/cloud-native-deploy-templates',
      link: '/zh-cn/dotnet-webapi/',
      emptyText: '暂无 .NET WebAPI 模板内容。',
      products: [
        {
          iconUrl: undefined,
          title: '.NET WebAPI',
          subtitle: '架构、配置、Docker、Nginx、GitHub Actions 与虚拟机部署。',
          link: '/zh-cn/dotnet-webapi/',
          pages: [
            { title: '模板概览', link: '/zh-cn/dotnet-webapi/' },
            { title: '部署文件讲解', link: '/zh-cn/dotnet-webapi/deployment-files' },
            { title: '流水线讲解', link: '/zh-cn/dotnet-webapi/pipeline' },
            { title: '配置指南', link: '/zh-cn/dotnet-webapi/configuration' },
          ],
        },
      ],
    },
    {
      id: 'react-spa',
      title: 'React SPA',
      description: '独立的 React 与 Nginx Docker Linux 虚拟机部署模板。',
      iconUrl: undefined,
      officialUrl: 'https://github.com/chenyagang333/cloud-native-deploy-templates',
      link: '/zh-cn/react-spa/',
      emptyText: '暂无 React SPA 模板内容。',
      products: [
        {
          iconUrl: undefined,
          title: 'React SPA',
          subtitle: '架构、配置、Docker、GitHub Actions 与虚拟机部署。',
          link: '/zh-cn/react-spa/',
          pages: [
            { title: '模板概览', link: '/zh-cn/react-spa/' },
            { title: '部署文件讲解', link: '/zh-cn/react-spa/deployment-files' },
            { title: '流水线讲解', link: '/zh-cn/react-spa/pipeline' },
            { title: '配置指南', link: '/zh-cn/react-spa/configuration' },
          ],
        },
      ],
    },
  ],
}
