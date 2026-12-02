import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'zh-CN',
  title: 'Subtrum',
  description: 'Subtrum Documentation',
  base: '/',
  cleanUrls: true,

  themeConfig: {
    siteTitle: 'Subtrum',
    nav: [
      { text: '首页', link: '/' },
    ],
    socialLinks: [
      { icon: 'github', link: 'https://github.com/subtrum' },
    ],
  },
});
