# 模块与分层架构

`mybatis-strict` 的内部结构同样遵守“窄边界、强约束”的原则：模块之间单向依赖，核心包零 Spring、零 Lombok，内部实现按严格无环 DAG 分层，再配上自动化构建门禁防止架构随迭代腐化。

## 模块划分与依赖边界

整个仓库按依赖边界拆为 **7 个发布模块**（1 个 BOM + 6 个 JAR）和 **2 个非发布模块**（测试与示例）：

<div class="subtrum-diagram">
<svg viewBox="0 0 820 370" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="MyBatis Strict 模块依赖架构图">
  <defs>
    <marker id="arr-mod" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>
  <!-- BOM banner -->
  <rect x="20" y="14" width="780" height="48" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="410" y="35" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-bom（统一版本管理，零运行期依赖）</text>
  <text x="410" y="53" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-3)">统一管理全部 6 个发布 JAR 的版本与依赖对齐</text>

  <!-- Starters -->
  <rect x="30" y="84" width="360" height="56" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="210" y="107" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-brand-1)">mybatis-strict-spring-boot3-starter</text>
  <text x="210" y="128" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">Spring Boot 3.5.x 零源码聚合 Starter</text>

  <rect x="430" y="84" width="360" height="56" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="610" y="107" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-brand-1)">mybatis-strict-spring-boot4-starter</text>
  <text x="610" y="128" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">Spring Boot 4.2.x 零源码聚合 Starter</text>

  <!-- Autoconfigure -->
  <rect x="180" y="164" width="460" height="52" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1.2"/>
  <text x="410" y="186" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-spring-boot-autoconfigure</text>
  <text x="410" y="205" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">共享 StrictAutoConfiguration（零自定义配置属性）</text>

  <!-- Spring -->
  <rect x="180" y="236" width="460" height="48" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1.2"/>
  <text x="410" y="257" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-spring</text>
  <text x="410" y="275" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">SpringTransactionGuard + StrictSpring 装配入口</text>

  <!-- Core & Annotation -->
  <rect x="30" y="306" width="370" height="52" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="215" y="328" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-brand-1)">mybatis-strict-core</text>
  <text x="215" y="347" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">公开 API / SPI / internal 执行引擎（零 Spring）</text>

  <rect x="440" y="306" width="350" height="52" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="615" y="328" text-anchor="middle" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-annotation</text>
  <text x="615" y="347" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">@DbTable / @DbId / 9 个列注解（JDK 17）</text>

  <!-- Arrows -->
  <line x1="210" y1="140" x2="320" y2="164" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="610" y1="140" x2="500" y2="164" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="410" y1="216" x2="410" y2="236" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="320" y1="284" x2="240" y2="306" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="400" y1="332" x2="440" y2="332" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
</svg>
</div>

各模块的职责和依赖约束如下：

| 模块 | 职责 | 依赖边界 |
|---|---|---|
| `mybatis-strict-bom` | 统一管理全部发布模块版本 | 无运行期依赖 |
| `mybatis-strict-annotation` | `@DbTable`、`@DbId`、`@DbPartitionKey`、`IdStrategy` 及 9 个强类型列注解 | 零第三方依赖（纯 JDK 17），方便领域/公共契约包单独引入 |
| `mybatis-strict-core` | 公开 API、SPI 与 `internal.*` 严格执行引擎 | 仅依赖原生 MyBatis 与 Jakarta Validation API，**零 Spring、零 Lombok** |
| `mybatis-strict-spring` | `SpringTransactionGuard` 与 `StrictSpring` 编程式装配入口 | 依赖 `core` + Spring JDBC / TX |
| `mybatis-strict-spring-boot-autoconfigure` | 共享 `StrictAutoConfiguration`（零自定义 YAML 配置项） | 依赖 `spring`，Boot 与 MyBatis-Spring-Boot 为 `provided` |
| `mybatis-strict-spring-boot3-starter` | Spring Boot 3.5.x 聚合 Starter（不含自动配置逻辑） | 依赖 `autoconfigure` + Boot 3 版 `mybatis-spring-boot-starter` |
| `mybatis-strict-spring-boot4-starter` | Spring Boot 4.2.x 聚合 Starter（不含自动配置逻辑） | 依赖 `autoconfigure` + Boot 4 版 `mybatis-spring-boot-starter` |
| `mybatis-strict-tests` | 跨 MySQL / PostgreSQL / H2 契约、架构与文档一致性测试 | 仅测试期使用，不发布 |
| `mybatis-strict-sample` | 可执行的 Spring Boot 4 示例工程 | 演示用，不发布 |

所有发布 JAR 都在 `META-INF/MANIFEST.MF` 中声明了稳定的 JPMS `Automatic-Module-Name`。把 `annotation` 单独拆成纯 JDK 模块，是为了在多模块 DDD 项目里，Entity 定义包或契约包不需要把 MyBatis 或 Spring 拖进依赖树；把 Boot 3 / Boot 4 Starter 做成零源码聚合包，则让两代 Spring Boot 共享同一份自动配置逻辑。

## `mybatis-strict-core` 分包架构（严格无环 DAG）

对外公开包收口为根入口 `StrictMybatis` + 5 个业务包 + `spi`，所有框架内部实现统一放进 `io.github.subtrum.mybatisstrict.internal.*`，并严格按 5 层自上而下单向依赖，不允许跨层回指或循环依赖：

<div class="subtrum-diagram">
<svg viewBox="0 0 820 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="mybatis-strict-core 五层无环 DAG 分包图">
  <defs>
    <marker id="arr-dag" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>

  <!-- Public API Layer -->
  <rect x="20" y="14" width="780" height="64" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="38" y="36" font-size="14" font-weight="700" fill="var(--vp-c-brand-1)">公开包（业务 API &amp; SPI）</text>
  <text x="38" y="60" font-size="13.5" fill="var(--vp-c-text-1)">StrictMybatis · annotation · exception · mapper · page · wrapper · spi</text>

  <!-- Internal Container -->
  <rect x="20" y="98" width="780" height="356" rx="10" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="38" y="120" font-size="13" font-weight="600" fill="var(--vp-c-text-3)">internal.*（严格无环 DAG，仅允许自上而下单向依赖）</text>

  <!-- Layer 5 -->
  <rect x="38" y="134" width="744" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="155" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 5 层 · internal.mybatis</text>
  <text x="54" y="174" font-size="12.5" fill="var(--vp-c-text-2)">仅公开 StrictEngine；拦截器、契约注册与执行器包内私有</text>

  <!-- Layer 4 -->
  <rect x="38" y="198" width="468" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="219" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 4 层 · internal.validation</text>
  <text x="54" y="238" font-size="12.5" fill="var(--vp-c-text-2)">入参边界、读结果约束与连库 Schema 对账校验器</text>

  <rect x="522" y="198" width="260" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="538" y="219" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 4 层 · internal.sql</text>
  <text x="538" y="238" font-size="12.5" fill="var(--vp-c-text-2)">SqlRenderer（参数化 SQL 渲染）</text>

  <!-- Layer 3 -->
  <rect x="38" y="262" width="744" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="283" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 3 层 · internal.query</text>
  <text x="54" y="302" font-size="12.5" fill="var(--vp-c-text-2)">QuerySpec / UpdateSpec / RowMapping / PartitionPolicy / QueryAccess</text>

  <!-- Layer 2 -->
  <rect x="38" y="326" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="347" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 2 层 · internal.metadata</text>
  <text x="54" y="366" font-size="12.5" fill="var(--vp-c-text-2)">EntityMetadata / FieldMetadata / ColumnSpec</text>

  <rect x="418" y="326" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="434" y="347" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 2 层 · internal.dialect</text>
  <text x="434" y="366" font-size="12.5" fill="var(--vp-c-text-2)">MySQL / PostgreSQL / H2 内置方言</text>

  <!-- Layer 1 & 0 -->
  <rect x="38" y="390" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="411" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 1 层 · internal.lambda</text>
  <text x="54" y="430" font-size="12.5" fill="var(--vp-c-text-2)">LambdaResolver（Getter 方法引用解析）</text>

  <rect x="418" y="390" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="434" y="411" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">第 0 层 · internal.error（零依赖底座）</text>
  <text x="434" y="430" font-size="12.5" fill="var(--vp-c-text-2)">StrictErrorCode（统一 9 位错误码表）</text>

  <!-- Vertical flow indicators -->
  <line x1="410" y1="78" x2="410" y2="134" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-dag)"/>
  <line x1="272" y1="182" x2="272" y2="198" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="652" y1="182" x2="652" y2="198" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="272" y1="246" x2="272" y2="262" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="652" y1="246" x2="652" y2="262" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="220" y1="310" x2="220" y2="326" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="600" y1="310" x2="600" y2="326" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="220" y1="374" x2="220" y2="390" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="600" y1="374" x2="600" y2="390" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
</svg>
</div>

公开包与内部包的边界非常克制：

- **`StrictMybatis`**：原生 MyBatis 场景下唯一的启动入口（`register` / `validate`）。
- **`exception` / `mapper` / `page` / `wrapper` / `spi`**：业务代码唯一需要接触的公开类型，所有方法签名零 `internal.*` 类型泄露。
- **`internal.mybatis`**：虽然是内部最上层，但只对外暴露 `StrictEngine` 一个 `public` 类，拦截器、契约注册、XML 校验、切片执行器全部收在包内私有，防止业务代码绕过公开 API 直接耦合内部实现。

## 自动化架构与质量门禁

这套分层不是靠团队自觉维持的。无论是人类开发者还是 AI Agent 提交改动，Maven 构建在 `validate` 和 `test` 阶段都会跑五道构建门禁，违背规则直接构建失败：

1. **Maven Enforcer（`validate` 阶段）**：锁定 JDK 17+ 与 Maven 3.9+ 基线。
2. **Spotless（`validate` 阶段）**：强制 Palantir Java Format（120 列宽、4 空格缩进）并清理无用导入。
3. **Checkstyle（`validate` 阶段）**：禁止三元运算符（`AvoidInlineConditionals`）、禁止通配符导入（`AvoidStarImport`）、强制代码块大括号（`NeedBraces`）。
4. **ArchUnit（`ArchitectureGuardTest`）**：
   - 全包精确无环（Exact-Package Acyclic DAG）以及 `internal.*` 五层单向依赖；
   - `mybatis-strict-core` 零 `org.springframework..` 依赖；
   - 公开包方法签名零 `internal.*` 泄露，`internal.mybatis` 仅暴露 `StrictEngine`；
   - 所有接口只声明纯抽象契约，不允许在接口里塞 `default` 实现。
5. **文档一致性测试（`DocumentationIntegrityTest`）**：自动扫描仓库内 Markdown、`llms.txt` 和 Agent `SKILL.md`，确认文档里提到的每一个 `io.github.subtrum.mybatisstrict.*` 类名真实存在，并拦截历史废弃符号回流。
