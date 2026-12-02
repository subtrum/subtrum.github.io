# Schema 对账与发布顺序

`mybatis-strict` 把能提前暴露的错误全部拦在启动阶段。整个启动流程分成**局部契约检查**和**全局终检 + 连库对账**两个明确阶段，任何不兼容问题都会汇总抛出，直接阻断启动。

## 两阶段启动时序

之所以拆成两阶段，是因为在 Spring Boot 集成 MyBatis 时，Mapper 注册、自定义 `TypeHandler` 加载和 XML 解析并不是一步完成的。把全局 XML 绑定和连库 Schema 对账放到第二阶段，能确保所有 Mapper 和 XML 都已就位后再一次性终检。

<div class="subtrum-diagram">
<svg viewBox="0 0 820 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="MyBatis Strict 启动期两阶段校验时序图">
  <defs>
    <marker id="arr-seq" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-brand-1)"/>
    </marker>
    <marker id="arr-seq-ret" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>

  <!-- Lifelines headers -->
  <rect x="20" y="14" width="156" height="38" rx="6" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)"/>
  <text x="98" y="38" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-brand-1)">应用 / Spring Boot</text>

  <rect x="222" y="14" width="156" height="38" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="300" y="38" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">StrictMybatis</text>

  <rect x="424" y="14" width="172" height="38" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="510" y="38" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">契约 / XML 校验器</text>

  <rect x="642" y="14" width="158" height="38" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="721" y="38" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">目标数据库</text>

  <!-- Lifeline vertical dashed lines -->
  <line x1="98" y1="52" x2="98" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
  <line x1="300" y1="52" x2="300" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
  <line x1="510" y1="52" x2="510" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
  <line x1="721" y1="52" x2="721" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>

  <!-- Phase 1 box -->
  <rect x="14" y="68" width="792" height="132" rx="8" fill="none" stroke="var(--vp-c-brand-1)" stroke-opacity="0.38" stroke-dasharray="5 4"/>
  <text x="28" y="88" font-size="13" font-weight="700" fill="var(--vp-c-brand-1)">阶段 1 · 局部契约注册（register）</text>

  <line x1="98" y1="114" x2="295" y2="114" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="196" y="107" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-1)">1. register(config, mappers)</text>

  <line x1="300" y1="148" x2="716" y2="148" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="510" y="141" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">2. 连库识别 JDBC 产品名，匹配内置方言（MySQL / PG / H2）</text>

  <line x1="300" y1="182" x2="505" y2="182" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="402" y="175" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">3. 安装 StrictInterceptor + 校验 Mapper / Entity</text>

  <!-- Phase 2 box -->
  <rect x="14" y="216" width="792" height="184" rx="8" fill="none" stroke="var(--vp-c-brand-1)" stroke-opacity="0.38" stroke-dasharray="5 4"/>
  <text x="28" y="236" font-size="13" font-weight="700" fill="var(--vp-c-brand-1)">阶段 2 · 全局终检与 Schema 对账（validate）</text>

  <line x1="98" y1="262" x2="295" y2="262" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="196" y="255" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-1)">4. validate(configuration)</text>

  <line x1="300" y1="296" x2="505" y2="296" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="402" y="289" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">5. 补检全量 Mapper + 校验 XML 与自动分页</text>

  <line x1="300" y1="330" x2="716" y2="330" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="510" y="323" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">6. 读取 DatabaseMetaData（表 / 列 / 主键 / 索引 / 默认值）</text>

  <line x1="721" y1="362" x2="305" y2="362" stroke="var(--vp-c-text-3)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#arr-seq-ret)"/>
  <text x="512" y="355" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-2)">7. COMPATIBLE 对账：不兼容抛 MS-B-0001，其余打 WARN</text>

  <line x1="300" y1="390" x2="103" y2="390" stroke="var(--vp-c-text-3)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#arr-seq-ret)"/>
  <text x="201" y="383" text-anchor="middle" font-size="12.5" fill="var(--vp-c-text-1)">8. 全部通过，允许对外提供服务</text>
</svg>
</div>

### 不同接入方式的触发时机

- **Spring Boot Starter（自动装配）**：`StrictAutoConfiguration` 在 `MapperFactoryBean` 初始化后自动完成阶段 1 注册，再在 `SmartInitializingSingleton` 回调阶段逐一为容器中全部 `SqlSessionFactory` 执行阶段 2 终检。多数据源场景下，多个独立的 `SqlSessionFactory` 会各自完成注册、绑定对应的 `SpringTransactionGuard` 并独立对账。
- **纯 Spring（非 Boot）**：通过 `StrictSpring.register(sqlSessionFactory, idGenerator)` 一次性触发注册与终检。

多个 Mapper 存在独立契约错误时，框架不会遇到第一条就中止，而是收集完当前上下文的全部问题后统一封装在 `[MS-B-0001]` 中抛出（逐条明细保留在 `suppressed` 异常里），方便一次修完。

## B 类检查：Schema 对账前的契约与模型检查

在进入 Schema 元数据对账之前，框架先检查 Java 模型、Mapper 接口、XML 绑定与 MyBatis 配置是否自洽（注：`register()` 阶段会先获取数据库连接识别内置 `Dialect`，并自动在目标 `Configuration` 上开启 `returnInstanceForEmptyRow` 与 `callSettersOnNulls`）：

| 检查对象 | 核心拦截规则 |
|---|---|
| **Entity 类与字段** | 必须标 `@DbTable`、为具体可变 JavaBean 且有无参构造；拒绝 `final`/`transient`、子类遮蔽父类字段、重复列名；所有字段须有标准 getter/setter 且类型一致 |
| **主键与分区键** | 恰好一个包装类 `Long` 的 `@DbId`（不能叠加 `@Db*` 列注解）；至多一个 `@DbPartitionKey`，必须与 `@DbId` 不同字段且 `nullable = false`、`dbDefault = false`、`readOnly = false` |
| **列注解与 `TypeHandler`** | 除 `@DbId` 外每列恰好一个 `@Db*` 注解，`readOnly` 与 `dbDefault` 不可同时为 `true`；每列须有可用 `TypeHandler`，`@DbInt` 标在 `Enum` 上时拒绝默认按字符串处理的 `EnumTypeHandler` |
| **Mapper 接口** | 普通表继承 `IdMapper<E>`，分区表继承 `PartitionMapper<E, P>`，禁止直接继承 `EntityMapper`；泛型必须具体化且与实体分区键一致；禁止非抽象方法、重载、覆盖框架方法及 `@Select`/`@Update` 等 SQL 注解 |
| **XML 与自动分页** | 每个业务抽象方法必须有对应 XML statement；自动分页必须声明 `@Param("_page") Paging` 且对应只读 `PREPARED` `SELECT`，`resultMap` 与 `Page<R>` 泛型兼容 |
| **运行配置与约束注解** | 拒绝默认 `ExecutorType.BATCH`，自动开启并要求保持 `returnInstanceForEmptyRow` 和 `callSettersOnNulls` 为 `true`（作用于同工厂全部手写 XML）；Entity 字段仅允许白名单内的 14 个 Jakarta 约束注解，Mapper 参数仅允许 `@NotNull`/`@NotEmpty`/`@Size`/`@Min`/`@Max` |

## S 类检查：`COMPATIBLE` 级真实 Schema 对账

阶段 2 通过 JDBC `DatabaseMetaData`（以及 PostgreSQL 系统视图）读取真实数据库元数据，执行 **`COMPATIBLE`（向前兼容）** 级别对账。设计原则很明确：**凡是可能导致读写报错、数据截断或主键冲突的不兼容差异，一律阻断启动；为了配合线上先扩表再发版的平滑发布，库表向前兼容的变化放行并打告警日志。**

### 阻断启动的不兼容项（`ERROR`）

- **表或列缺失**：`@DbTable` 指定的表或实体映射的列在当前 schema（或 PostgreSQL `search_path`）中不存在（带引号方言精确区分大小写）。
- **未映射的必填列**：数据库里存在实体未映射、且 `NOT NULL`、无 `DEFAULT`、非自增/生成列的字段（否则 `INSERT` 必败）。
- **主键或唯一索引缺失**：普通表缺少覆盖 `(id)` 的有效非局部主键/唯一索引；分区表缺少覆盖 `(id)` 或 `(partitionKey, id)` 的有效非局部主键/唯一索引。
- **主键策略打架**：`@DbId(AUTO)` 映射到了非自增/非序列列，或 `@DbId(SNOWFLAKE)` 映射到了自增/序列列。
- **可空性双向不一致**：注解的 `nullable` 与数据库列 `NOT NULL` / `NULLABLE` 不一致。
- **默认值或只读列不可生成**：`dbDefault = true` 但库里没有 `DEFAULT`；或 `readOnly = true` 的非空列在库里既无 `DEFAULT` 也不是自增/生成列。
- **类型不兼容或容量变窄**：SQL 类型与注解不兼容、`StringKind.CHAR` 不匹配，或数据库里的长度、整型宽度、浮点宽度、小数精度、`@DbText` / `@DbBinary` 容量、显式 `@DbTime(scale)` 小于实体注解声明。

### 放行并记录告警的向前兼容项（`WARN`）

- 已映射实体对应的数据库表新增了实体尚未映射的列，且该列允许 `NULL`，或有 `DEFAULT` / 生成列能力；
- 数据库列的容量、长度或精度**宽于**实体注解声明（例如代码声明 `VARCHAR(64)`，库里已扩容到 `VARCHAR(128)`）。

这类向前兼容的差异会输出 `[MS-S-9001]` 告警日志，既不阻断灰度发布，也能在日志监控里提醒团队择机同步实体代码。数据库里与已注册 `@DbTable` 实体无关的其他表不在对账范围内，既不阻断启动，也不会输出 `[MS-S-9001]` 告警。

## 推荐发布顺序

配合 `COMPATIBLE` 级对账规则，线上兼容扩容建议按「先扩后发」推进，破坏性收缩则需单独核对运行版与回滚版的启动兼容性：

1. **先扩表**：在数据库侧新增列（设为可空或带 `DEFAULT`）或扩宽列长度/精度；此时旧版本实例重启或扩容都会放行并打 `[MS-S-9001]` 告警。
2. **再发版**：上线同步更新了 `@Db*` 注解的新版本代码，新实例与库表完全对齐，告警消失。
3. **谨慎收缩**：删除旧列前，需先确认**当前运行版本与可回退版本**的实体映射、手写 SQL 均不再依赖该列，否则回退时会在启动对账（`[MS-S-0003]`）或执行期报错；**移除 `DEFAULT` 或收紧 `NOT NULL`** 同样属于破坏性收缩，必须先回填数据并核对双版本对目标 DDL 的启动及写入兼容性（`nullable` 为双向严格校验，无法单靠“先改注解”过渡，必要时改走新列迁移或协调切换窗口）。

### 跨方言元数据处理差异

- **MySQL / 兼容协议（含 OceanBase）**：按当前连接库读取 `DatabaseMetaData` 表列与索引信息。
- **PostgreSQL**：额外查询 `current_schemas(false)` 解析真实 `search_path`（失败时降级到连接默认 schema 并打 `[MS-S-9002]` 告警），并在检查唯一索引时自动排除 `indisvalid = false`、局部索引（partial index）和表达式索引，同时兼容 `INCLUDE` 覆盖唯一索引。
- **H2（本地单测）**：对齐小写未引号表名规则（建议连接串启用 `DATABASE_TO_LOWER=TRUE`）。
