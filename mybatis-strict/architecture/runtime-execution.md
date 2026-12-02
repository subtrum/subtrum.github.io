# 运行期执行链路与护栏

到了运行期，`mybatis-strict` 不做任何暗中改写业务 SQL 的拦截器，也不使用 `ThreadLocal` 传递暗状态。每一次 `Mapper` 调用都经过清晰可预测的执行链路，同时明确区分**框架内置 Mapper / Wrapper 路径**与**手写 XML 路径**的防护边界。

## 完整调用链路

<div class="subtrum-diagram">
<svg viewBox="0 0 820 500" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="MyBatis Strict 运行期执行链路图">
  <defs>
    <marker id="arr-rt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-brand-1)"/>
    </marker>
    <marker id="arr-rt-gray" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>

  <!-- Step 1 -->
  <rect x="24" y="14" width="772" height="46" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="44" y="34" font-size="14" font-weight="600" fill="var(--vp-c-brand-1)">1. 业务调用 Mapper 方法</text>
  <text x="44" y="51" font-size="12.5" fill="var(--vp-c-text-2)">传入主键、实体、不可变 Wrapper 请求（框架内置方法）或自定义 XML 参数</text>

  <!-- Step 2 -->
  <rect x="24" y="78" width="772" height="46" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="44" y="98" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">2. 入参边界校验（BoundaryValidator）— 框架方法与手写 XML 共享</text>
  <text x="44" y="115" font-size="12.5" fill="var(--vp-c-text-2)">校验 Mapper 参数及集合元素上的白名单约束（@NotNull / @NotEmpty / @Size / @Min / @Max，违约抛 MS-Q-0008）</text>

  <!-- Step 3 -->
  <rect x="24" y="142" width="772" height="46" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="44" y="162" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">3. 写事务与非 BATCH 守卫（仅写操作）— 框架方法与手写 XML 共享</text>
  <text x="44" y="179" font-size="12.5" fill="var(--vp-c-text-2)">校验调用方已开启事务（TransactionGuard → MS-R-0003）并拒绝 ExecutorType.BATCH（MS-R-0004）</text>

  <!-- Left Branch: Framework Built-in -->
  <rect x="24" y="210" width="500" height="276" rx="10" fill="none" stroke="var(--vp-c-brand-1)" stroke-opacity="0.4" stroke-dasharray="5 4"/>
  <text x="40" y="230" font-size="13" font-weight="700" fill="var(--vp-c-brand-1)">框架内置 Mapper / Wrapper 路径</text>

  <rect x="40" y="242" width="468" height="50" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="56" y="263" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">4. 内置规则校验 + 雪花发号（新增）+ 参数化 SQL 渲染</text>
  <text x="56" y="282" font-size="12" fill="var(--vp-c-text-2)">校验新增实体 → 雪花发号 → SqlRenderer 渲染参数化 SQL</text>

  <rect x="40" y="308" width="468" height="44" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="56" y="328" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">5. 原生 MyBatis Executor 执行 JDBC</text>
  <text x="56" y="344" font-size="12" fill="var(--vp-c-text-2)">标准 PreparedStatement + TypeHandler，不做业务语义改写</text>

  <rect x="40" y="368" width="228" height="104" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="389" font-size="13" font-weight="600" fill="var(--vp-c-brand-1)">6A. 读路径后置护栏</text>
  <text x="54" y="411" font-size="12" fill="var(--vp-c-text-2)">· 单查多行拦截（MS-R-0005）</text>
  <text x="54" y="432" font-size="12" fill="var(--vp-c-text-2)">· 必填空值拦截（MS-R-0001）</text>
  <text x="54" y="453" font-size="12" fill="var(--vp-c-text-2)">· 返回行 Jakarta 校验（MS-R-0006）</text>

  <rect x="280" y="368" width="228" height="104" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="294" y="389" font-size="13" font-weight="600" fill="var(--vp-c-brand-1)">6B. 写路径后置护栏</text>
  <text x="294" y="411" font-size="12" fill="var(--vp-c-text-2)">· AUTO 自增 ID 回填检查</text>
  <text x="294" y="432" font-size="12" fill="var(--vp-c-text-2)">· 精确比对 JDBC 影响行数</text>
  <text x="294" y="453" font-size="12" fill="var(--vp-c-text-2)">· 不符抛异常促回滚（MS-R-0002）</text>

  <!-- Right Branch: Hand-written XML -->
  <rect x="544" y="210" width="252" height="276" rx="10" fill="none" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="560" y="230" font-size="13" font-weight="700" fill="var(--vp-c-text-2)">手写 XML 路径</text>

  <rect x="560" y="242" width="220" height="66" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="574" y="264" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">原生 XML / 自动分页</text>
  <text x="574" y="283" font-size="12" fill="var(--vp-c-text-2)">普通 XML 直达 Executor；</text>
  <text x="574" y="299" font-size="12" fill="var(--vp-c-text-2)">Page&lt;R&gt;+_page 触发自动分页</text>

  <rect x="560" y="326" width="220" height="146" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="574" y="348" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">业务自负边界</text>
  <text x="574" y="370" font-size="12" fill="var(--vp-c-text-2)">· 写返回值可为 int 等</text>
  <text x="574" y="391" font-size="12" fill="var(--vp-c-text-2)">· 影响行数由业务自行判断</text>
  <text x="574" y="412" font-size="12" fill="var(--vp-c-text-2)">· 分区键与查询上限自控</text>
  <text x="574" y="433" font-size="12" fill="var(--vp-c-text-2)">· 返回行约束由业务校验</text>

  <!-- Connectors -->
  <line x1="410" y1="60" x2="410" y2="78" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="410" y1="124" x2="410" y2="142" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="274" y1="188" x2="274" y2="242" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="670" y1="188" x2="670" y2="242" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-rt-gray)"/>
  <line x1="274" y1="292" x2="274" y2="308" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="154" y1="352" x2="154" y2="368" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="394" y1="352" x2="394" y2="368" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="670" y1="308" x2="670" y2="326" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-rt-gray)"/>
</svg>
</div>

## 关键环节拆解

### 1. 强类型分发与不可变请求令牌

`Wrapper` 构造的最终产物（`OneSelect`、`ListSelect`、`PageSelect`、`ExistsSelect`、`CountSelect`、`ExpectedUpdate`、`DeleteCondition`）全部继承自包私有的 `AbstractRequest`，内部只读不可变。

- 每次进入 `StrictInterceptor`，框架内置方法通过强类型枚举 `FrameworkOperation` 分发对应执行器，不靠脆弱的字符串方法名匹配；手写 XML 方法则只在共享边界做入参校验、写事务检查与（声明了 `Page<R>` + `@Param("_page") Paging` 时的）自动分页；
- 内部 `QueryAccess` 严格限制只有 `wrapper` 包下的合法请求类型才能注册和提取 `QuerySpec` / `UpdateSpec`，外部无法伪造或绕过状态机；
- Builder（`BuilderState`）定位为**单线程、单次使用**的可变构造器：派生子 Builder 或调用终结方法时，父 Builder 会立即冻结并快照条件列表，防止同一调用链内误复用造成兄弟分支互相污染（构建完成的请求对象本身不可变）。

### 2. 参数化 SQL 渲染、前置发号与方言委托

框架内置单表操作由 `SqlRenderer` 将不可变的 `QuerySpec` / `UpdateSpec` 渲染成参数化 `RenderedSql`，所有表名、列名、占位符、分页语法、JSON 占位符与 `EXISTS` 包装全部委托给启动期绑定的内置 `Dialect`：

- **新增发号顺序**：`IdStrategy.SNOWFLAKE` 在渲染 `INSERT` 语句与调用 JDBC `Executor` **之前**通过 `IdGenerator.nextId()` 赋值；`IdStrategy.AUTO` 则在 JDBC 执行**之后**校验数据库是否正确回填了主键；
- **`one()`**：自动附加 `LIMIT 2`，只需拉最多 2 条记录即可在命中多行时抛出 `TooManyResultsException`；
- **`page()`**：显式执行 `SELECT COUNT(*)` 与带主键稳定排序（缺失时自动补主键及分区键降序）的分页查询，不依赖任何 `ThreadLocal` 拦截器；
- **`insert`**：自动跳过 `readOnly = true` 字段，对 `dbDefault = true` 且 Java 值为 `null` 的列直接渲染数据库 `DEFAULT` 关键字；
- **`*Split`**：由 `SplitExecutor` 按每批 ≤ 200 条切片顺序执行。`insertListSplit` / `deleteByIdsSplit` 写路径在调用方事务内逐片断言精确行数（不依赖 `ExecutorType.BATCH`，也不私自开新事务）；`selectByIdsSplit` 读路径无需事务，合并实际命中记录返回，未命中不报行数错误。

### 3. 事务守卫与行数断言

- **原生 MyBatis**：默认校验当前 JDBC `Connection` 的 `autoCommit == false`。
- **Spring 生态**：`SpringTransactionGuard` 校验当前写连接是否已绑定到目标 `DataSource` 的本地事务（`@Transactional` 或 `TransactionTemplate`）。多数据源场景下，错开在 A 数据源上的事务不会误放行 B 数据源的写操作。
- **精确行数校验（框架内置写操作）**：单条写入期望 1 行，批量写入期望等于集合大小，条件更新期望等于 `.expectOne()` / `.expect(n)` 声明值。只要 JDBC 返回的受影响行数与预期不符，立刻记录告警并抛出 `UnexpectedRowCountException`，由外层事务统一回滚。

## 缓存与热路径性能设计 {#caching}

严格校验跑在每次读写边界上，为了减少高频业务链路的反射开销，框架把元数据、Lambda 与校验规则解析前移并做缓存：

- **`EntityMetadata`（`ClassValue` 缓存）**：按 Entity 类缓存表名、列元数据、主键/分区键与访问器，有利于类加载器卸载时随类一起回收。
- **`LambdaResolver`（`ClassValue` 缓存）**：缓存未绑定 JavaBean getter 方法引用到属性名的解析结果，避免热路径反复反射序列化 Lambda。
- **`RowMappingResolver`（双层 `ClassValue` 缓存）**：按 `(Entity, Row)` 组合缓存 `Row` 指定列映射校验结果。
- **`BoundaryValidator` & `ReadResultValidator`**：通过实例级 `ConcurrentHashMap` 缓存编译后的参数约束与返回行校验规则，热路径直接命中缓存。

## 覆盖全链路的统一错误码

全框架的异常与告警按职责归为 4 类编码（详见 [错误码与异常处理](/mybatis-strict/reference/error-codes)）：

| 类别 | 前缀 | 主要职责来源 | 典型处理方式 |
|---|---|---|---|
| 契约与模型定义 | `MS-B-*` | `register()` / `validate()` 契约检查、方言识别与首次 `Row` 映射校验 | 启动期汇总阻断；首次 `Row` 映射构建失败即时抛错 |
| 启动 Schema 对账 | `MS-S-*` | `validate()` 连库元数据对账 | 不兼容阻断启动；向前兼容打 `MS-S-9xxx` 告警 |
| 请求构造与访问 | `MS-Q-*` | Wrapper 构造、Mapper 入参边界、新增实体校验与 `Part` 读未选列 | 立即拒绝并指出具体字段或约束违约 |
| 运行执行与守卫 | `MS-R-*` | 事务守卫、禁 `BATCH`、发号、读结果约束、单查多行/空值与行数断言 | 按语义抛异常（注意外层包装），写异常促发外层回滚 |
