import type { DefaultTheme } from 'vitepress';

export const enMybatisStrictSidebar: DefaultTheme.SidebarItem[] = [
  {
    text: 'Getting Started',
    items: [
      { text: 'What Is MyBatis Strict?', link: '/en/mybatis-strict/' },
      { text: 'Support & Limitations', link: '/en/mybatis-strict/why/boundaries' },
      { text: 'Spring Boot Quick Start', link: '/en/mybatis-strict/getting-started/spring-boot' },
    ],
  },
  {
    text: 'Design Journey',
    items: [
      { text: 'What Problems Did We Hit?', link: '/en/mybatis-strict/why/background' },
      { text: 'Why Build a New Extension Framework?', link: '/en/mybatis-strict/why/reflection' },
      { text: 'What I Wanted to Build', link: '/en/mybatis-strict/why/design' },
      { text: 'Core Design & Trade-Offs', link: '/en/mybatis-strict/why/decisions' },
    ],
  },
  {
    text: 'Core Usage',
    items: [
      { text: 'Entities & Column Annotations', link: '/en/mybatis-strict/guide/entity-annotations' },
      { text: 'Mappers & Partitioned Tables', link: '/en/mybatis-strict/guide/partition-table' },
      { text: 'Wrapper API & Projections', link: '/en/mybatis-strict/guide/query-and-projection' },
      { text: 'Inserts, Updates & Deletes', link: '/en/mybatis-strict/guide/write-update-delete' },
      { text: 'Custom XML & Pagination', link: '/en/mybatis-strict/guide/xml-and-pagination' },
    ],
  },
  {
    text: 'Production & Troubleshooting',
    items: [
      { text: 'Schema Reconciliation & Rollout Order', link: '/en/mybatis-strict/architecture/startup-and-schema' },
      { text: 'Error Codes & Exception Handling', link: '/en/mybatis-strict/reference/error-codes' },
      { text: 'Built-in Snowflake ID Generator', link: '/en/mybatis-strict/guide/id-and-snowflake' },
    ],
  },
  {
    text: 'Team Collaboration',
    items: [
      { text: 'AI-Assisted Development', link: '/en/mybatis-strict/ai/overview' },
    ],
  },
  {
    text: 'Internal Architecture',
    items: [
      { text: 'Modules & Layered Architecture', link: '/en/mybatis-strict/architecture/overview' },
      { text: 'Runtime Execution Pipeline & Guardrails', link: '/en/mybatis-strict/architecture/runtime-execution' },
    ],
  },
];
