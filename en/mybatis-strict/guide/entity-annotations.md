# Entities & Column Annotations

Instead of reusing JPA annotations, `mybatis-strict` provides dedicated structural annotations and 9 strongly typed column annotations that encode table names, lengths, precision, nullability, database defaults, and read-only semantics directly in Java source code. At startup, these annotations are reconciled column by column against live database metadata.

> **Why not reuse JPA annotations?**
> JPA's `@Column` packs every column type into one generic annotation: it cannot restrict attributes by column type at compile time (putting `precision` on a `String` compiles silently), nor can it cleanly express `JSON`, `CHAR`/`VARCHAR`, integer widths, `TEXT`/`BLOB` size tiers, partition keys, `dbDefault` (`null` emitting SQL `DEFAULT`), or read-only generated columns without fragile `columnDefinition` DDL strings that break cross-database reconciliation. Worse, JPA defaults to `nullable = true`—the exact opposite of our non-null-by-default stance—and tricks both developers and AI assistants into assuming `@OneToMany` or `@Transient` are supported. A zero-dependency `@Db*` set keeps the contract exact.

## How the Three Data Carriers Divide Responsibility

Before writing code, keep the three model types strictly separated:

| Model | Naming Convention | `@DbTable` | Role & Boundaries |
|---|---|---|---|
| **Entity** | `*Entity` (e.g., `UserEntity`) | Required | Persistent fields map 1:1 to a single table's mapped columns. Core carrier for CRUD and full-row reads; no transient fields, never used for joins or mixed queries (the table may still contain forward-compatible extra columns). |
| **Row** | `*Row` (e.g., `UserSummaryRow`) | Forbidden | Read-only projection carrier that does not mirror an entire table: used for complex XML joins/aggregations or fixed-column single-table projections (where field names and types must match the `Entity`). |
| **Part** | `Part<E>` (built-in) | — | Dynamic partial-column read-only container for a single table. Tracks selected columns and throws `[MS-Q-0007]` if an unselected column is read. |

## Complete Entity Example

This guide and the following pages ([Wrapper API & Projections](/en/mybatis-strict/guide/query-and-projection) and [Inserts, Updates & Deletes](/en/mybatis-strict/guide/write-update-delete)) use the `users` entity below (independent of the Quick Start model that demonstrates explicit `column` overrides):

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

    // Must provide an accessible no-arg constructor and standard getters / setters
}
```

### Hard Rules for Entity Classes and Fields

- **Must be a concrete mutable JavaBean**: No interfaces, abstract classes, or Java `record`s; must have an accessible no-arg constructor and standard getters/setters.
- **Every non-static, non-synthetic instance field is persistent**: There is no `@Ignore` or `@Transient` annotation. `final` and `transient` instance fields, subclass field shadowing, duplicate column names, and mapping annotations on static/synthetic fields are all rejected.
- **Column name derivation**: Leaving `column` blank derives the column name via MyBatis `Configuration.mapUnderscoreToCamelCase` (e.g., `userName` → `user_name`).

## Structural Annotations: `@DbTable`, `@DbId`, `@DbPartitionKey`

| Annotation | Scope & Attributes | Type & Cardinality | Key Constraints |
|---|---|---|---|
| `@DbTable` | Class-level; `value` (physical table name) | Exactly 1 per Entity | Case-sensitive on PostgreSQL and H2; must match actual table/column casing (for unquoted lowercase H2 tables, add `DATABASE_TO_LOWER=TRUE` to the JDBC URL). |
| `@DbId` | Field-level; defaults to `IdStrategy.SNOWFLAKE`, optional `IdStrategy.AUTO` | Exactly 1 per Entity; must be boxed `Long` | Cannot combine with other `@Db*` column annotations. `SNOWFLAKE` generates IDs pre-insert via `IdGenerator` (DB column must not be auto-increment); `AUTO` reads back DB auto-increment/sequence values (DB column must be auto-increment). Mismatch throws `[MS-S-0006]`. |
| `@DbPartitionKey` | Field-level; no attributes | At most 1 per Entity; cannot share the `@DbId` field | Must pair with a typed `@Db*` column annotation with `nullable = false`, `dbDefault = false`, `readOnly = false`. Mapper must extend `PartitionMapper<E, P>` with `P` matching the field type. |

## 9 Typed Column Annotations at a Glance {#column-types}

Every persistent field other than `@DbId` must carry exactly one `@Db*` column annotation. All 9 share 4 common attributes: `column` (default `""`), `nullable` (default `false`), `dbDefault` (default `false`), and `readOnly` (default `false`).

| Annotation | Core Attributes | Supported Java Types | Notes & Gotchas |
|---|---|---|---|
| `@DbString` | `value` (length), `kind` (`VARCHAR` / `CHAR`) | `String`, `Enum` | Defaults to `VARCHAR`; `StringKind.CHAR` checks fixed-length char columns |
| `@DbText` | `value` (`TINY` / `SMALL` / `MEDIUM` / `LARGE`) | `String` | Defaults to `SMALL` (MySQL `TEXT`); PostgreSQL `TEXT` satisfies all tiers |
| `@DbJson` | None | `String` | Native `JSON` / `JSONB` columns only; MySQL renders `CAST(? AS JSON)`; PostgreSQL with `String` needs `stringtype=unspecified` or a custom `TypeHandler` |
| `@DbInt` | `value` (`TINY` / `SMALL` / `INT` / `BIG`) | `Byte` / `Short` / `Integer` / `Long`, `Enum` | Defaults to `INT`; `Long` requires `BIG`; `TINY`/`SMALL` check signed ranges; `Enum` requires a custom integer `TypeHandler` |
| `@DbDecimal` | `precision`, `scale` | `BigDecimal` | Exact decimals; startup checks DB precision and scale are at least as wide as declared |
| `@DbFloat` | `value` (`FLOAT` / `DOUBLE`) | `Float` / `Double` | Approximate floating-point; always use `@DbDecimal` for money |
| `@DbBool` | None | `Boolean` / `boolean` | MySQL supports `TINYINT(1)` or `BOOLEAN`; PostgreSQL and H2 require `BOOLEAN` (H2 MySQL mode still reconciles as H2) |
| `@DbTime` | `scale` (`-1` or `0..6`) | `Instant`, `LocalDateTime`, `OffsetDateTime`, `LocalDate`, `LocalTime` | `scale = -1` leaves fractional-second precision unconstrained (required for `LocalDate`) |
| `@DbBinary` | `value` (`BinaryKind`), `length` | `byte[]` | Defaults to `VARBINARY` (requires positive `length`); large blobs use `SMALL_BLOB` / `MEDIUM_BLOB` / `LARGE_BLOB` |

## Interaction Rules: `nullable`, `dbDefault`, and `readOnly`

| Attribute / Rule | Startup Schema Requirement | `insert` Behavior | `update` Behavior |
|---|---|---|---|
| `nullable = false` (default) | DB column must be `NOT NULL` | `null` forbidden unless `dbDefault` or `readOnly` | `setNull(...)` forbidden (even if `dbDefault = true`) |
| `dbDefault = true` | DB column must define a `DEFAULT` | `null` allowed; SQL renders `DEFAULT` for DB population | Normal column updates; `setNull(...)` still forbidden if `nullable = false` |
| `readOnly = true` | If `nullable = false`, DB column must have a column default or be a generated column (triggers aren't detectable via `DatabaseMetaData`); cannot combine with `dbDefault = true` | Must be `null`; column omitted from `INSERT` | Both `set` and `setNull` forbidden |
| Java primitives (`int`, `boolean`, etc.) | Cannot declare `nullable = true`, `dbDefault = true`, or `readOnly = true` | Always written as non-null value | Cannot be set to `null` |

## Query Result Validation

Entity fields may carry any of the 14 allowlisted `jakarta.validation.constraints.*` annotations:

- `@NotNull`, `@NotEmpty`, `@NotBlank`, `@Size`, `@Pattern`
- `@Min`, `@Max`, `@Positive`, `@PositiveOrZero`, `@Negative`, `@NegativeOrZero`
- `@DecimalMin`, `@DecimalMax`, `@Digits`

Framework-generated row queries automatically validate returned rows against these constraints (`Row` and `Part` validate only the selected fields). If existing invalid data violates a constraint, the query throws `StrictPersistenceException` (`[MS-R-0006]`). Using an unsupported Jakarta annotation or applying one to an incompatible field type fails startup with `[MS-B-0010]`.
