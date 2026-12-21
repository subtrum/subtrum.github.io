import { defineConfig } from 'vitepress';
import { dddStrictSidebar } from './sidebars/ddd-strict.mts';
import { mybatisStrictSidebar } from './sidebars/mybatis-strict.mts';
import { enDddStrictSidebar } from './sidebars/en/ddd-strict.mts';
import { enMybatisStrictSidebar } from './sidebars/en/mybatis-strict.mts';

export default defineConfig({
  title: 'Subtrum',
  base: '/',
  cleanUrls: true,

  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      description: 'Subtrum —— 隐于业务之下，显于契约之中',
      themeConfig: {
        nav: [
          { text: '首页', link: '/' },
          {
            text: '项目',
            items: [
              { text: 'MyBatis Strict', link: '/mybatis-strict/' },
              { text: 'DDD Strict（规划中）', link: '/ddd-strict/' },
            ],
          },
          { text: '关于', link: '/about' },
        ],
        sidebar: {
          '/mybatis-strict/': mybatisStrictSidebar,
          '/ddd-strict/': dddStrictSidebar,
        },
        outline: {
          label: '本页目录',
          level: [2, 3],
        },
        docFooter: {
          prev: '上一页',
          next: '下一页',
        },
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        darkModeSwitchLabel: '外观',
        langMenuLabel: '切换语言',
      },
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      description: 'Subtrum — Beneath business logic, explicit in contracts',
      themeConfig: {
        nav: [
          { text: 'Home', link: '/en/' },
          {
            text: 'Projects',
            items: [
              { text: 'MyBatis Strict', link: '/en/mybatis-strict/' },
              { text: 'DDD Strict (Planned)', link: '/en/ddd-strict/' },
            ],
          },
          { text: 'About', link: '/en/about' },
        ],
        sidebar: {
          '/en/mybatis-strict/': enMybatisStrictSidebar,
          '/en/ddd-strict/': enDddStrictSidebar,
        },
        outline: {
          label: 'On this page',
          level: [2, 3],
        },
        docFooter: {
          prev: 'Previous',
          next: 'Next',
        },
        returnToTopLabel: 'Back to top',
        sidebarMenuLabel: 'Menu',
        darkModeSwitchLabel: 'Appearance',
        langMenuLabel: 'Language',
      },
    },
  },

  themeConfig: {
    siteTitle: false,
    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: {
                buttonText: '搜索文档 / 错误码',
                buttonAriaLabel: '搜索文档',
              },
              modal: {
                noResultsText: '未找到相关内容',
                resetButtonTitle: '清除搜索条件',
                footer: {
                  selectText: '选择',
                  navigateText: '切换',
                  closeText: '关闭',
                },
              },
            },
          },
          en: {
            translations: {
              button: {
                buttonText: 'Search docs / error codes',
                buttonAriaLabel: 'Search documentation',
              },
              modal: {
                noResultsText: 'No results found',
                resetButtonTitle: 'Reset search',
                footer: {
                  selectText: 'to select',
                  navigateText: 'to navigate',
                  closeText: 'to close',
                },
              },
            },
          },
        },
      },
    },
    footer: {
      message: 'Released under the MIT + NO CLAUDE License (MITNC-1.0).',
      copyright: 'Copyright © 2026 Subtrum',
    },
  },
});
