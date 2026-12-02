# 错误码与异常处理

`mybatis-strict` 抛出的框架语义异常消息与告警日志统一采用固定 9 字符编码与“先码后文”输出格式：`[MS-<类别>-<4位数字>] <文案>`。支持通过页面右上角搜索框直接输入错误码（如 `MS-R-0001`），或直接通过锚点（如 `#ms-r-0002`）分享定位具体错误码。

## 编码规范

- **四类职责划分**（按错误来源与职责归类，而非严格互斥的时间线）：
  - `B`（Bootstrap / Contract，契约与模型定义）：`register()` / `validate()` 阶段的 Entity 与注解定义、Mapper 接口与签名、XML 绑定、重复注册、方言识别与组件初始化（注：`register()` 本身会连库识别方言；`Row` 指定列模型在首次构建时校验，也可在运行期触发 `MS-B-0014`）。
  - `S`（Schema，启动对账）：`validate()` 阶段连库 Schema 对账（表/列缺失、未映射非空列、主键/唯一索引、类型/长度/精度、`nullable`/`dbDefault`/`readOnly` 与向前兼容差异告警）。
  - `Q`（Query / Input，请求构造与访问）：Wrapper 构造、Mapper 入参边界与新增实体校验，以及 `Part<E>` 字段读取校验（注：读取 `Part<E>` 未选列发生在 SQL 返回之后，同样归入 `MS-Q-0007`）。
  - `R`（Runtime，运行执行）：发 SQL 执行、事务守卫、发号与读结果约束校验（必填单查未命中、影响行数不符、缺事务、禁 `BATCH`、超限多行、读结果约束违约、自增 ID 未回填、雪花时钟异常）。
- **级别号段**：每个类别内 `0001..8999` 为 `ERROR`（抛异常），`9001..9999` 为 `WARN`（告警日志，下表中以 **[WARN]** 标出）。已下线编码永不复用。
- **代码同步门禁**：本表与主仓库 `StrictErrorCode` 枚举保持一致。

## 外层异常包装与错误码捕获 {#causes}

在 MyBatis 拦截器链路内部抛出的运行期契约异常，外层会被调用框架按标准机制包装。**“先码后文”指的是框架语义异常自身的消息，外层包装异常的消息不一定以 `[MS-...]` 开头**：

| 接入方式 | 调用方捕获到的外层异常 | 语义异常（位于 `cause` 链中） |
|---|---|---|
| 原生 MyBatis | `org.apache.ibatis.exceptions.PersistenceException` | `RecordNotFoundException`、`UnexpectedRowCountException`、`TooManyResultsException`、`StrictPersistenceException`、`TransactionException` 等 |
| Spring / Spring Boot | `org.mybatis.spring.MyBatisSystemException` | 同上（可通过 `StrictExceptions` 提取） |

业务代码如需按语义异常分支处理或提取错误码，不要直接 `catch` 具体子类，直接用框架自带的 `StrictExceptions` 工具类沿 `cause` 链提取即可：

```java
RecordNotFoundException notFound = StrictExceptions.find(ex, RecordNotFoundException.class);
String code = StrictExceptions.errorCode(ex); // 例如 "MS-R-0001"、"MS-R-0002"
```

## B 类：契约与模型定义（Bootstrap）

| 错误码 | 文案模板 | 原因及解决方案 |
|---|---|---|
| <span id="ms-b-0001"></span>`MS-B-0001` | mybatis-strict startup validation failed | `register()` 或 `validate()` 汇总到一项或多项启动契约失败；查看异常消息清单与 `suppressed` 中的具体错误码逐一修正。 |
| <span id="ms-b-0002"></span>`MS-B-0002` | Invalid MyBatis Configuration or Environment | `Configuration`、`Environment`、`DataSource`、`IdGenerator`、`TransactionGuard` 或 `mappers` 为空，默认 `ExecutorType.BATCH`，未先注册即校验，或关闭了 `returnInstanceForEmptyRow`/`callSettersOnNulls`；补齐合法配置并保持这两个开关开启。 |
| <span id="ms-b-0003"></span>`MS-B-0003` | Inconsistent IdGenerator or TransactionGuard on re-registration | 对同一个 `Configuration` 重复调用 `register` 时传入了不同的 `IdGenerator` 实例或不同 `TransactionGuard` 类型；保持同一 `Configuration` 使用一致的注册策略。 |
| <span id="ms-b-0004"></span>`MS-B-0004` | Unsupported or conflicting SQL dialect | 数据库连接失败、JDBC 产品名为空，或目标数据库不在内置方言（MySQL / PostgreSQL / H2）中；检查 JDBC 驱动与连接配置。 |
| <span id="ms-b-0005"></span>`MS-B-0005` | Invalid @DbTable entity class declaration | 实体缺少 `@DbTable`、表名不合法、类为接口/抽象类或缺少可访问的无参构造器；使用具体可变 JavaBean 并声明合法 `@DbTable`。 |
| <span id="ms-b-0006"></span>`MS-B-0006` | Invalid entity field modifier, naming, or accessor | 实体字段为 `final`/`transient`、静态/合成字段带映射注解、子类遮蔽父类字段、列名非法或重复、字段无匹配 getter/setter 或不可访问；修正字段修饰符与标准 JavaBean 访问器。 |
| <span id="ms-b-0007"></span>`MS-B-0007` | Invalid @DbId or @DbPartitionKey declaration | 缺少或多个 `@DbId`、`@DbId` 非包装类 `Long` 或叠加了 `@Db*` 列注解；或多个 `@DbPartitionKey`、与 `@DbId` 同字段、或声明了 `nullable`/`dbDefault`/`readOnly`；按单 `Long` 主键与独立非空可写分区键规范修正。 |
| <span id="ms-b-0008"></span>`MS-B-0008` | Invalid @Db* column type annotation or Java type mismatch | 持久化字段缺失或多个 `@Db*` 注解、`readOnly` 与 `dbDefault` 同时为 `true`、基本类型声明可空/默认/只读、长度/精度/小数位越界、或 Java 类型与列注解不匹配（如 `Long` 未标 `IntSize.BIG`）；按注解契约对齐字段类型与属性。 |
| <span id="ms-b-0009"></span>`MS-B-0009` | Missing or incompatible MyBatis TypeHandler | 字段类型未注册可用 `TypeHandler`，或 `@DbInt` 标注在 `Enum` 上却命中了默认按字符串处理的 `EnumTypeHandler`；注册对应的非默认 `TypeHandler`。 |
| <span id="ms-b-0010"></span>`MS-B-0010` | Unsupported Jakarta constraint or incompatible target type | 实体字段或 Mapper 参数（含集合元素）声明了支持清单之外的 `jakarta.validation.constraints.*` 注解，或注解与字段 Java 类型不匹配；移除不支持注解或调整字段类型。 |
| <span id="ms-b-0011"></span>`MS-B-0011` | Invalid Mapper interface contract, generics, method, or parameter | Mapper 非接口、直接继承 `EntityMapper`、同时继承 `IdMapper` 与 `PartitionMapper`、泛型未绑定具体类型或分区键类型不匹配、声明了非抽象/重载/覆盖框架方法、使用 SQL 注解、或参数名为空/重复/非法占用 `_` 前缀；按 Mapper 接口规范修正。 |
| <span id="ms-b-0012"></span>`MS-B-0012` | Invalid XML statement binding or automatic pagination declaration | 业务方法缺少对应 XML statement、XML 覆盖了框架保留语句、自动分页缺少 `@Param("_page") Paging` 或非 `PREPARED` 只读 `SELECT`、分页泛型未具体化或 `resultMap`/`discriminator` 与 `Page<R>` 不兼容；修正 XML 映射与方法签名。 |
| <span id="ms-b-0013"></span>`MS-B-0013` | Invalid generator, dialect SQL, or internal registry initialization | `SnowflakeIdGenerator` 的 `nodeId` 越界或时钟为空、`RenderedSql` 构造参数为空、或非法向内部 `QueryAccess` 重复/越界注册请求类型；检查发号器与内部组件构造参数。 |
| <span id="ms-b-0014"></span>`MS-B-0014` | Invalid projection model or mapping definition | 指定列模型（Row）为抽象类/接口、无无参构造、无字段、存在字段遮蔽、字段类型/setter 与 Entity 不匹配，或尝试将 Entity 引用类型字段映射到基本类型；修正 Row JavaBean 定义。 |

## S 类：启动 Schema 对账（Schema）

| 错误码 | 文案模板 | 原因及解决方案 |
|---|---|---|
| <span id="ms-s-0001"></span>`MS-S-0001` | Cannot inspect database schema metadata | 启动期读取 JDBC `DatabaseMetaData`（表、列、主键或索引元数据）发生 `SQLException`；检查数据库连接可用性与账号元数据查询权限。 |
| <span id="ms-s-0002"></span>`MS-S-0002` | Table not found in database or active schema search path | `@DbTable` 指定的表在当前数据库/schema 或 PostgreSQL `search_path` 中不存在，或带引号方言下表名大小写不一致；执行建表 DDL、检查 `search_path` 或 H2 `DATABASE_TO_LOWER=TRUE`。 |
| <span id="ms-s-0003"></span>`MS-S-0003` | Mapped column not found in database table | 实体映射的列在目标数据库表中不存在（含大小写不一致）；执行加列迁移或修正 `@Db*(column = ...)`。 |
| <span id="ms-s-0004"></span>`MS-S-0004` | Unmapped NOT NULL database column without default or generated value | 数据库表中存在实体未映射且 `NOT NULL`、无 `DEFAULT`、非自增/生成列的字段，新增必败；在实体中补齐该字段映射，或为数据库列补充 `DEFAULT` / 改为可空。 |
| <span id="ms-s-0005"></span>`MS-S-0005` | Missing valid non-partial PRIMARY KEY or UNIQUE index covering entity key | 普通表缺少覆盖 `(id)` 的有效非局部 `PRIMARY KEY`/`UNIQUE` 索引，或分区表缺少覆盖 `(id)` / `(partitionKey, id)` 的有效非局部主键/唯一索引（PostgreSQL 会自动排除 `indisvalid=false` 与局部/表达式索引）；补充合法主键或唯一索引。 |
| <span id="ms-s-0006"></span>`MS-S-0006` | @DbId strategy conflicts with database auto-increment or sequence state | `@DbId(AUTO)` 映射到了非自增/非序列列，或 `@DbId(SNOWFLAKE)` 映射到了自增/序列列；对齐 `@DbId(IdStrategy.*)` 与库表 DDL。 |
| <span id="ms-s-0007"></span>`MS-S-0007` | Column nullability disagrees between annotation and database | 注解 `nullable` 与数据库列 `NOT NULL`/`NULLABLE` 声明不一致；双向对齐实体注解或数据库列约束。 |
| <span id="ms-s-0008"></span>`MS-S-0008` | dbDefault or readOnly column cannot be populated by database | `dbDefault = true` 的列在数据库中无 `DEFAULT`，或 `readOnly = true` 的非空列既无 `DEFAULT` 也非自增/生成列；补充数据库默认值/生成表达式或修正注解属性。 |
| <span id="ms-s-0009"></span>`MS-S-0009` | Column SQL type incompatible or capacity/precision narrower than annotation | 数据库列 SQL 类型与 `@Db*` 注解不兼容、`StringKind.CHAR` 不匹配，或数据库长度/整型宽度/浮点宽度/小数精度/`@DbText` 容量/`@DbBinary` 容量/显式 `@DbTime(scale)` 小于实体声明；扩容数据库列或调整实体注解（各库类型映射见 [实体与对象注解](/mybatis-strict/guide/entity-annotations#column-types)）。 |
| <span id="ms-s-9001"></span>`MS-S-9001` | Forward-compatible database schema drift detected | **[WARN]** 检测到向前兼容的 Schema 差异（如库表存在可空/带默认值的未映射列，或列类型/长度/精度宽于实体声明）；放行启动，建议在合适窗口同步代码模型。 |
| <span id="ms-s-9002"></span>`MS-S-9002` | Failed to read PostgreSQL current_schemas; fell back to connection schema | **[WARN]** 读取 PostgreSQL `current_schemas(false)` 失败，回退至 JDBC 连接的当前 schema；如涉及多 schema `search_path`，请检查连接状态与权限。 |

## Q 类：请求构造与访问（Query / Input）

| 错误码 | 文案模板 | 原因及解决方案 |
|---|---|---|
| <span id="ms-q-0001"></span>`MS-Q-0001` | Invalid JavaBean getter method reference or unknown entity property | 传入了 `null`、任意 Lambda 或绑定实例方法引用、不属于目标实体的 getter，或实体中不存在的映射属性；请改用 `Entity::getX` 这类未绑定 JavaBean getter 方法引用。 |
| <span id="ms-q-0002"></span>`MS-Q-0002` | Wrapper builder already built and frozen | 在调用终结方法（`one`/`list`/`page`/`count`/`exists`/`expect*`/`build`/`keyOnly`）或派生子 Builder 之后，继续修改或复用已冻结的 Builder；每次查询/更新/删除条件构造请新建独立 Builder 链。 |
| <span id="ms-q-0003"></span>`MS-Q-0003` | Invalid query, update, or sort request construction | 请求/删除条件参数为 `null`、条件或 `SET` 缺失、非法组合 `page`/`limit`、`limit` 超出 `1..2000`，或 `Sort` 为空/含 `null`/重复排序字段；按 Wrapper 契约修正构造调用。 |
| <span id="ms-q-0004"></span>`MS-Q-0004` | Invalid predicate operand, range, or operator column type | 条件值为 `null` 或类型不匹配、`between` 起点大于终点、`IN`/`NOT IN` 集合为空或超过 200 项、`likePrefix` 用于非 `STRING`/`TEXT` 列或传入空字符串，或在 `Wrapper.ofDelete` 附加条件中引用了 `@DbId`/`@DbPartitionKey` 列；检查条件参数与目标列类型。 |
| <span id="ms-q-0005"></span>`MS-Q-0005` | Invalid update assignment or expected row count | 尝试更新 `@DbId`/`@DbPartitionKey`/`readOnly` 列、向 `set(col, val)` 传入 `null`、对 `nullable = false` 列调用 `setNull`、同一字段重复 `set`/`setNull`，或 `expect(n)` 传入 `< 1`；仅更新可写非键字段并声明 `>= 1` 的预期行数。 |
| <span id="ms-q-0006"></span>`MS-Q-0006` | Partitioned query or update missing required partition key predicate | 分区表查询（`one`/`list`/`page`/`count`/`exists`）或 `updateBy` 缺少对 `@DbPartitionKey` 的 `eq`/`in` 条件（含分区表调用 `.noWhere()`）；补齐分区键谓词，跨分区复杂查询请显式使用手写 XML。 |
| <span id="ms-q-0007"></span>`MS-Q-0007` | Invalid partial projection declaration or access to unselected field | `ofPartSelect(E.class).select(...)` 未传字段、重复传字段、重复调用 `select`，读取 `Part<E>` 中未选中的字段，或 `Part.getRequired(...)` 命中 `null` 值；仅读取已声明选中的字段并在允许为空时改用 `Part.get(...)`。 |
| <span id="ms-q-0008"></span>`MS-Q-0008` | Mapper or pagination input violates nullability, size, or boundary constraint | Mapper 入参违反 `@NotNull`/`@NotEmpty`/`@Size`/`@Min`/`@Max`（含 `deleteBy*` 传入 `null` `DeleteCondition`）或集合元素非空约束、`Max200` 超限、键非 `Long`、`Paging`/`Page` 参数越界（`pageNo < 1`、`pageSize` 非 `1..200`、`total < 0`、`records`/`mapper` 含空），或 Wrapper/`DeleteCondition` 与 Mapper 实体不匹配；修正调用方入参。 |
| <span id="ms-q-0009"></span>`MS-Q-0009` | Insert entity field violates ID, readOnly, partition key, or non-null rule | 新增实体 ID 非 `null`、`readOnly` 字段非 `null`、分区键为 `null`，或非空且无 `dbDefault` 的字段为 `null`；按新增契约构造实体（失败重试请确认已清 ID）。 |

## R 类：运行执行与守卫（Runtime）

| 错误码 | 文案模板 | 原因及解决方案 |
|---|---|---|
| <span id="ms-r-0001"></span>`MS-R-0001` | Required single-row query matched no record | `selectRequiredById` 或 `selectRequiredOneBy` 未查到任何记录（抛出 `RecordNotFoundException`）；确认记录存在，或允许为空时改用 `selectById`/`selectOneBy`。 |
| <span id="ms-r-0002"></span>`MS-R-0002` | JDBC affected row count does not match expectation | 写入语句实际影响的 JDBC 行数与预期不符（抛出 `UnexpectedRowCountException` 并记录告警）；先确认外层事务已回滚，再对照预期/实际行数与原状态条件排查并发修改或数据缺失，切勿为了消除报错而删除状态条件（详见 [写入、更新与删除](/mybatis-strict/guide/write-update-delete)）。 |
| <span id="ms-r-0003"></span>`MS-R-0003` | Write operation requires an active caller-managed transaction | 写操作未在调用方开启的事务内执行（原生 JDBC `autoCommit = true`，或 Spring 写连接未绑定到对应 `DataSource` 的本地事务，抛出 `TransactionException`）；在调用方显式开启 `@Transactional`/`TransactionTemplate` 或 `autoCommit = false`，多数据源场景核对事务管理器与目标 `DataSource` 归属（详见 [事务边界与回滚原则](/mybatis-strict/guide/write-update-delete#事务边界与回滚原则)）。 |
| <span id="ms-r-0004"></span>`MS-R-0004` | Write operation is forbidden under ExecutorType.BATCH | 运行期会话使用了 `ExecutorType.BATCH` 执行写入；切换为 `SIMPLE` 或 `REUSE` 执行器，使用框架 `insertListMax200`/`insertListSplit` 完成批量写入。 |
| <span id="ms-r-0005"></span>`MS-R-0005` | Query returned more rows than allowed by contract | 单条查询（`selectOneBy` / `selectRequiredOneBy`）命中超过 1 行（抛出 `TooManyResultsException`）；请补强唯一条件或改用 `list(...)`/`page(...)`。 |
| <span id="ms-r-0006"></span>`MS-R-0006` | Returned row violates entity Jakarta validation constraint | 框架生成的行查询结果违反实体字段声明的 Jakarta 约束（抛出 `StrictPersistenceException`）；排查库内历史脏数据或检查字段约束定义。 |
| <span id="ms-r-0007"></span>`MS-R-0007` | Database did not populate expected auto-generated ID | `@DbId(AUTO)` 新增执行后 JDBC 驱动未回填主键值（抛出 `IllegalStateException`）；检查数据库自增/序列定义与 JDBC 驱动版本。 |
| <span id="ms-r-0008"></span>`MS-R-0008` | Snowflake ID generator clock rollback, wait timeout, or epoch overflow | 雪花发号器遇到 >5ms 时钟回拨、等待回拨恢复/下一毫秒超时（>15ms）、线程被中断或系统时间超出 2026 起算 41-bit 区间（抛出 `IllegalStateException`）；校准宿主机 NTP 时钟或注入自定义 `IdGenerator`。 |
| <span id="ms-r-0009"></span>`MS-R-0009` | Unexpected runtime framework execution state | 未调用 `StrictMybatis.validate(configuration)` 即执行 XML 自动分页、XML 分页返回 `null` 标量行（抛出 `StrictPersistenceException`）、拦截器未安装、非法操作符/请求类型或字段反射读写失败；确保按启动生命周期完成注册与终检并避免分页查询返回 `null` 行。 |
