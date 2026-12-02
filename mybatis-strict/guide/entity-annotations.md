# 实体与对象注解

`mybatis-strict` 不使用 JPA 注解，而是提供了一套专用的结构注解与 9 个强类型列注解，把表结构、长度、精度、可空性、默认值和只读属性直接写进 Java 源码里。启动期会拿这些注解与真实数据库元数据逐项对账。

> **为什么不复用 JPA 注解？**
> JPA 的 `@Column` 把所有类型揉在一个注解里，既不能在编译期按列类型约束属性（比如给 `String` 写 `precision` 不会报错），也无法结构化表达 `JSON`、`CHAR`/`VARCHAR`、整型宽度、`TEXT`/`BLOB` 容量档位、分区键、`dbDefault`（传 `null` 走 `DEFAULT`）和只读生成列，强行靠 `columnDefinition` 字符串拼 DDL 又会丢失跨库对账能力；同时 JPA 默认 `nullable = true`，与本框架“默认非空”的底线相反，还会让开发者和 AI 误以为支持 `@OneToMany`、`@Transient` 等 JPA 特性。因此框架专门做了一套零外部依赖的 `@Db*` 注解。

## 三类数据对象怎么分

写代码前先分清三类模型，各自只做一件事：

| 模型 | 推荐后缀 | 是否标 `@DbTable` | 职责与边界 |
|---|---|---|---|
| **Entity** | `*Entity`（如 `UserEntity`） | 必须 | 持久化字段与单表映射列一一对应，是 `Mapper` 增删改查和返回完整行时的核心对象；不含临时字段，不做多表或混合查询载体（库表允许符合 `COMPATIBLE` 规则的额外列） |
| **Row** | `*Row`（如 `UserSummaryRow`） | 禁止 | 不与单表整行字段严格对应的只读返回对象：用于 XML 复杂/多表/聚合查询，或单表固定字段的指定列查询（此时字段名与类型须与 `Entity` 完全一致） |
| **Part** | `Part<E>`（框架内置） | — | 单表动态部分列只读容器，内部记录已选列集合，读未选列直接抛 `[MS-Q-0007]` |

## 完整 Entity 定义示例

本专题及后续「Wrapper 用法详解」「写入、更新与删除」均围绕下方 `users` 表模型展开（与快速开始页演示 `column` 覆盖的入门模型相互独立）：

```java
@DbTable("users")
public class UserEntity {

    @DbId
    private Long id;

    @NotBlank
    @DbString(64)
    private String userName;

    @DbString(value = 128, nullable = true)
    private String email;

    @DbInt(value = IntSize.TINY, dbDefault = true)
    private Integer status;

    @DbDecimal(precision = 18, scale = 2, dbDefault = true)
    private BigDecimal balance;

    @DbJson(nullable = true)
    private String extJson;

    @DbTime(scale = 0, readOnly = true)
    private LocalDateTime createdAt;

    // 必须具备可访问的无参构造器与标准 getter / setter
}
```

### Entity 类与字段硬规则

- **必须是具体可变 JavaBean**：不能是接口、抽象类或 `record`，必须有可访问的无参构造器和标准 getter / setter。
- **所有非静态、非合成实例字段全部持久化**：框架没有 `@Ignore` / `@Transient` 注解；禁止 `final` / `transient` 实例字段、禁止子类遮蔽父类字段、禁止重复列名、禁止静态或合成字段带映射注解。
- **列名推导**：所有列注解的 `column` 留空时，按 MyBatis `Configuration.mapUnderscoreToCamelCase` 自动推导（如 `userName` → `user_name`）。

## 结构注解：`@DbTable`、`@DbId`、`@DbPartitionKey`

| 注解 | 位置与属性 | 类型与数量 | 关键约束 |
|---|---|---|---|
| `@DbTable` | 类级，`value`（物理表名） | 每个 Entity 必标 1 个 | PostgreSQL 与 H2 大小写敏感，表名和列名须与真实库表一致（H2 未引号小写建表时建议在 JDBC URL 加上 `DATABASE_TO_LOWER=TRUE`） |
| `@DbId` | 字段级，默认 `IdStrategy.SNOWFLAKE`，可选 `IdStrategy.AUTO` | 每类有且仅 1 个，必须为包装类 `Long` | 不可叠加其他 `@Db*` 列注解；`SNOWFLAKE` 在插入前由 `IdGenerator` 生成，库列不可自增；`AUTO` 由数据库自增/序列回填，库列必须自增；策略冲突报 `[MS-S-0006]` |
| `@DbPartitionKey` | 字段级，无额外属性 | 每类至多 1 个，不可与 `@DbId` 同字段 | 必须搭配具体 `@Db*` 列注解，且 `nullable`、`dbDefault`、`readOnly` 均为 `false`；Mapper 须继承 `PartitionMapper<E, P>` 且泛型 `P` 与字段类型严格一致 |

## 9 个强类型列注解速查 {#column-types}

除 `@DbId` 外，每个持久化字段必须声明且仅声明一个 `@Db*` 列注解。所有列注解共享 4 个通用属性：`column`（默认 `""`）、`nullable`（默认 `false`）、`dbDefault`（默认 `false`）、`readOnly`（默认 `false`）。

| 注解 | 核心属性 | 支持的 Java 类型 | 说明与注意点 |
|---|---|---|---|
| `@DbString` | `value`（长度）、`kind`（`VARCHAR` / `CHAR`） | `String`、`Enum` | 默认 `VARCHAR`；`StringKind.CHAR` 核对定长类型 |
| `@DbText` | `value`（`TINY` / `SMALL` / `MEDIUM` / `LARGE`） | `String` | 默认 `SMALL`（MySQL `TEXT`）；PG `TEXT` 满足全部档位 |
| `@DbJson` | 无 | `String` | 仅限原生 `JSON` / `JSONB` 列；MySQL 自动渲染 `CAST(? AS JSON)`，PG 配 `String` 需设 `stringtype=unspecified` 或自定义 `TypeHandler` |
| `@DbInt` | `value`（`TINY` / `SMALL` / `INT` / `BIG`） | `Byte` / `Short` / `Integer` / `Long`、`Enum` | 默认 `INT`；`Long` 须标 `BIG`；`TINY`/`SMALL` 校验有符号值域；`Enum` 须配整型 `TypeHandler` |
| `@DbDecimal` | `precision`、`scale` | `BigDecimal` | 精确小数，启动期核对总精度与小数位不小于注解声明 |
| `@DbFloat` | `value`（`FLOAT` / `DOUBLE`） | `Float` / `Double` | 非精确浮点，金额与财务计算请用 `@DbDecimal` |
| `@DbBool` | 无 | `Boolean` / `boolean` | MySQL 支持 `TINYINT(1)` 或 `BOOLEAN`；PG、H2 须用 `BOOLEAN`（H2 MySQL 兼容模式仍按 H2 对账） |
| `@DbTime` | `scale`（`-1` 或 `0..6`） | `Instant`、`LocalDateTime`、`OffsetDateTime`、`LocalDate`、`LocalTime` | `scale = -1` 表示不约束小数秒精度（`LocalDate` 必填 `-1`） |
| `@DbBinary` | `value`（`BinaryKind`）、`length` | `byte[]` | 默认 `VARBINARY`（须显式正 `length`）；大对象可选 `SMALL_BLOB` / `MEDIUM_BLOB` / `LARGE_BLOB` |

## `nullable`、`dbDefault` 与 `readOnly` 的交互规则

| 属性 / 规则 | 启动期对账要求 | `insert` 行为 | `update` 行为 |
|---|---|---|---|
| `nullable = false`（默认） | 库表列必须为 `NOT NULL` | 非 `dbDefault` / `readOnly` 时禁止传 `null` | 禁止调用 `setNull(...)`（即使 `dbDefault = true` 也不允许置空） |
| `dbDefault = true` | 库表列必须有 `DEFAULT` 定义 | 允许传 `null`，SQL 自动渲染 `DEFAULT` 交由数据库填充 | 正常按列更新；若 `nullable = false` 仍禁止 `setNull(...)` |
| `readOnly = true` | 当 `nullable = false` 时，库表列须声明列默认值或为生成列（`DatabaseMetaData` 无法识别触发器）；不可与 `dbDefault = true` 同开 | 必须为 `null`，SQL 直接省略该列 | 禁止 `set` / `setNull` |
| Java 基本类型（如 `int`、`boolean`） | 不可声明 `nullable = true`、`dbDefault = true` 或 `readOnly = true` | 始终按非空值写入 | 不可置空 |

## 查询结果校验

Entity 字段上可以直接标注白名单内的 14 个 `jakarta.validation.constraints.*` 注解：

- `@NotNull`、`@NotEmpty`、`@NotBlank`、`@Size`、`@Pattern`
- `@Min`、`@Max`、`@Positive`、`@PositiveOrZero`、`@Negative`、`@NegativeOrZero`
- `@DecimalMin`、`@DecimalMax`、`@Digits`

框架生成的行查询在返回结果前会自动校验这些约束（`Row` 和 `Part` 只校验本次实际选中的字段），发现历史脏数据违约直接抛出 `StrictPersistenceException`（`[MS-R-0006]`）。如果实体上写了白名单之外的 Jakarta 注解，或注解与字段类型不匹配，启动期就会被 `[MS-B-0010]` 直接拦截。
