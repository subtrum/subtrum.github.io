import type { DefaultTheme } from 'vitepress';

export const mybatisStrictSidebar: DefaultTheme.SidebarItem[] = [
  {
    text: '开始使用',
    items: [
      { text: '什么是 MyBatis Strict？', link: '/mybatis-strict/' },
      { text: '支持与限制', link: '/mybatis-strict/why/boundaries' },
      { text: 'Spring Boot 快速开始', link: '/mybatis-strict/getting-started/spring-boot' },
    ],
  },
  {
    text: '发展过程',
    items: [
      { text: '遇到了什么问题？', link: '/mybatis-strict/why/background' },
      { text: '为什么要做一套新的增强框架？', link: '/mybatis-strict/why/reflection' },
      { text: '我预期的增强框架是什么样的？', link: '/mybatis-strict/why/design' },
      { text: '核心设计与取舍', link: '/mybatis-strict/why/decisions' },
    ],
  },
  {
    text: '核心用法',
    items: [
      { text: '实体与对象注解', link: '/mybatis-strict/guide/entity-annotations' },
      { text: 'Mapper 与分区表', link: '/mybatis-strict/guide/partition-table' },
      { text: 'Wrapper 用法详解', link: '/mybatis-strict/guide/query-and-projection' },
      { text: '写入、更新与删除', link: '/mybatis-strict/guide/write-update-delete' },
      { text: '自定义 XML 与分页', link: '/mybatis-strict/guide/xml-and-pagination' },
    ],
  },
  {
    text: '生产与排错',
    items: [
      { text: 'Schema 对账与发布顺序', link: '/mybatis-strict/architecture/startup-and-schema' },
      { text: '错误码与异常处理', link: '/mybatis-strict/reference/error-codes' },
      { text: '自带雪花算法', link: '/mybatis-strict/guide/id-and-snowflake' },
    ],
  },
  {
    text: '团队协作',
    items: [
      { text: 'AI 协作开发', link: '/mybatis-strict/ai/overview' },
    ],
  },
  {
    text: '内部架构',
    items: [
      { text: '模块与分层架构', link: '/mybatis-strict/architecture/overview' },
      { text: '运行期执行链路与护栏', link: '/mybatis-strict/architecture/runtime-execution' },
    ],
  },
];
