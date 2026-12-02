# Error Codes & Exception Handling

Every semantic exception and warning log emitted by `mybatis-strict` follows a fixed 9-character code format with the code first: `[MS-<Category>-<4 digits>] <message>`. Use the top-right search bar to jump straight to any code (e.g., `MS-R-0001`), or link directly to an anchor (e.g., `#ms-r-0002`).

## Code Structure

- **Four responsibility categories** (grouped by source of failure rather than strictly disjoint execution phases):
  - `B` (Bootstrap / Contract): Entity and annotation definitions, Mapper interface contracts, XML bindings, duplicate registration, dialect detection, and component initialization during `register()` / `validate()` (note: `register()` connects to detect the dialect; `Row` projection models are validated on first build and may trigger `MS-B-0014` at runtime).
  - `S` (Schema): Live database schema reconciliation during `validate()` (missing tables/columns, unmapped `NOT NULL` columns, primary/unique keys, type/length/precision compatibility, `nullable`/`dbDefault`/`readOnly`, and forward-compatible warnings).
  - `Q` (Query / Input): `Wrapper` construction, Mapper parameter boundary checks, insert entity validation, and `Part<E>` field access (note: reading an unselected field from `Part<E>` occurs after SQL returns and still maps to `MS-Q-0007`).
  - `R` (Runtime): SQL execution, transaction guardrails, ID generation, and read-result validation (required lookup miss, row-count mismatch, missing transaction, forbidden `BATCH`, too many results, returned-row constraint violation, missing auto-ID write-back, Snowflake clock failure).
- **Severity ranges**: Within each category, `0001..8999` are `ERROR` (throw exceptions) and `9001..9999` are `WARN` (warning logs, marked **[WARN]** below). Retired codes are never reused.
- **Source of truth**: This table stays in sync with `StrictErrorCode` in the main repository.

## Exception Wrapping & Error Code Extraction {#causes}

Runtime contract exceptions thrown inside the MyBatis interceptor chain are wrapped by MyBatis or Spring according to their standard mechanisms—**the "code-first" format applies to the framework's semantic exception itself, not necessarily the outer wrapper's message**:

| Integration | Outer Exception Caught by Caller | Semantic Exception (in `cause` chain) |
|---|---|---|
| Native MyBatis | `org.apache.ibatis.exceptions.PersistenceException` | `RecordNotFoundException`, `UnexpectedRowCountException`, `TooManyResultsException`, `StrictPersistenceException`, `TransactionException`, etc. |
| Spring / Spring Boot | `org.mybatis.spring.MyBatisSystemException` | Same as above (extract via `StrictExceptions`) |

When business code needs to branch on a semantic exception or inspect its error code, do not `catch` the inner subclass directly—use the built-in `StrictExceptions` helper to walk the `cause` chain:

```java
RecordNotFoundException notFound = StrictExceptions.find(ex, RecordNotFoundException.class);
String code = StrictExceptions.errorCode(ex); // e.g. "MS-R-0001", "MS-R-0002"
```

## Category B: Bootstrap & Contract (`MS-B-*`)

| Code | Message Template | Cause & Resolution |
|---|---|---|
| <span id="ms-b-0001"></span>`MS-B-0001` | mybatis-strict startup validation failed | `register()` or `validate()` aggregated one or more startup contract failures; inspect the message list and `suppressed` exceptions to fix each code. |
| <span id="ms-b-0002"></span>`MS-B-0002` | Invalid MyBatis Configuration or Environment | `Configuration`, `Environment`, `DataSource`, `IdGenerator`, `TransactionGuard`, or `mappers` is null; default `ExecutorType.BATCH` is set; `validate` was called before `register`; or `returnInstanceForEmptyRow`/`callSettersOnNulls` was disabled. Fix configuration and keep both flags enabled. |
| <span id="ms-b-0003"></span>`MS-B-0003` | Inconsistent IdGenerator or TransactionGuard on re-registration | Re-registering the same `Configuration` with a different `IdGenerator` instance or `TransactionGuard` type; keep registration strategies consistent per `Configuration`. |
| <span id="ms-b-0004"></span>`MS-B-0004` | Unsupported or conflicting SQL dialect | Database connection failed, JDBC product name was empty, or the database is not a built-in dialect (MySQL / PostgreSQL / H2); check JDBC driver and connection settings. |
| <span id="ms-b-0005"></span>`MS-B-0005` | Invalid @DbTable entity class declaration | Entity lacks `@DbTable`, has an invalid table name, is an interface/abstract class, or lacks an accessible no-arg constructor; use a concrete mutable JavaBean with a valid `@DbTable`. |
| <span id="ms-b-0006"></span>`MS-B-0006` | Invalid entity field modifier, naming, or accessor | Field is `final`/`transient`, static/synthetic field has a mapping annotation, subclass shadows a superclass field, column name is invalid or duplicated, or matching getter/setter is missing/inaccessible; fix modifiers and standard JavaBean accessors. |
| <span id="ms-b-0007"></span>`MS-B-0007` | Invalid @DbId or @DbPartitionKey declaration | Missing or multiple `@DbId`, non-`Long` `@DbId`, `@DbId` combined with `@Db*` column annotations; or multiple `@DbPartitionKey`, shared with `@DbId`, or marked `nullable`/`dbDefault`/`readOnly`. Fix to a single `Long` PK and distinct non-null writable partition key. |
| <span id="ms-b-0008"></span>`MS-B-0008` | Invalid @Db* column type annotation or Java type mismatch | Persistent field has zero or multiple `@Db*` annotations, both `readOnly` and `dbDefault` are `true`, primitive field declares nullable/default/readOnly, length/precision/scale out of range, or Java type mismatches annotation (e.g., `Long` without `IntSize.BIG`); align field type and attributes. |
| <span id="ms-b-0009"></span>`MS-B-0009` | Missing or incompatible MyBatis TypeHandler | No usable `TypeHandler` registered for field type, or `@DbInt` on an `Enum` resolved to the default string `EnumTypeHandler`; register a matching integer `TypeHandler`. |
| <span id="ms-b-0010"></span>`MS-B-0010` | Unsupported Jakarta constraint or incompatible target type | Entity field or Mapper parameter (including collection elements) uses a `jakarta.validation.constraints.*` annotation outside the allowlist or incompatible with the Java type; remove unsupported constraints or adjust field type. |
| <span id="ms-b-0011"></span>`MS-B-0011` | Invalid Mapper interface contract, generics, method, or parameter | Mapper is not an interface, extends `EntityMapper` directly, extends both `IdMapper` and `PartitionMapper`, has unresolved/mismatched generics, declares non-abstract/overloaded/overriding methods, uses SQL annotations, or has blank/duplicate/`_`-prefixed parameter names; fix Mapper signature. |
| <span id="ms-b-0012"></span>`MS-B-0012` | Invalid XML statement binding or automatic pagination declaration | Custom method lacks a matching XML statement, XML overrides a reserved framework statement, auto-paging lacks `@Param("_page") Paging` or is not a read-only `PREPARED` `SELECT`, or `resultMap`/`discriminator` is incompatible with `Page<R>`; fix XML mapping and method signature. |
| <span id="ms-b-0013"></span>`MS-B-0013` | Invalid generator, dialect SQL, or internal registry initialization | `SnowflakeIdGenerator` `nodeId` out of range or null clock, null `RenderedSql` arguments, or illegal internal `QueryAccess` registration; verify generator and component constructor arguments. |
| <span id="ms-b-0014"></span>`MS-B-0014` | Invalid projection model or mapping definition | Projection `Row` is abstract/interface, lacks a no-arg constructor or fields, has field shadowing, has mismatched field type/setter vs. `Entity`, or maps a reference Entity field to a primitive; fix the `Row` JavaBean definition. |

## Category S: Startup Schema Reconciliation (`MS-S-*`)

| Code | Message Template | Cause & Resolution |
|---|---|---|
| <span id="ms-s-0001"></span>`MS-S-0001` | Cannot inspect database schema metadata | `SQLException` while reading JDBC `DatabaseMetaData` (tables, columns, PKs, or indexes) at startup; verify DB connectivity and metadata query privileges. |
| <span id="ms-s-0002"></span>`MS-S-0002` | Table not found in database or active schema search path | `@DbTable` table does not exist in the active schema or PostgreSQL `search_path`, or casing mismatches on quoted dialects; run DDL, check `search_path`, or enable `DATABASE_TO_LOWER=TRUE` on H2. |
| <span id="ms-s-0003"></span>`MS-S-0003` | Mapped column not found in database table | Entity-mapped column is missing in the target table (including case mismatch); run column migration or fix `@Db*(column = ...)`. |
| <span id="ms-s-0004"></span>`MS-S-0004` | Unmapped NOT NULL database column without default or generated value | Database table has an unmapped `NOT NULL` column with no `DEFAULT` and no auto-increment/generated expression (inserts would always fail); map the column on the entity or add a DB `DEFAULT` / make it nullable. |
| <span id="ms-s-0005"></span>`MS-S-0005` | Missing valid non-partial PRIMARY KEY or UNIQUE index covering entity key | Regular table lacks a valid non-partial `PRIMARY KEY`/`UNIQUE` index on `(id)`, or partitioned table lacks one on `(id)` or `(partitionKey, id)` (PostgreSQL excludes `indisvalid = false`, partial, and expression indexes); add a valid primary or unique key. |
| <span id="ms-s-0006"></span>`MS-S-0006` | @DbId strategy conflicts with database auto-increment or sequence state | `@DbId(AUTO)` maps to a non-auto-increment/non-sequence column, or `@DbId(SNOWFLAKE)` maps to an auto-increment/sequence column; align `@DbId(IdStrategy.*)` with table DDL. |
| <span id="ms-s-0007"></span>`MS-S-0007` | Column nullability disagrees between annotation and database | Annotation `nullable` conflicts with database `NOT NULL`/`NULLABLE`; align entity annotation or database DDL. |
| <span id="ms-s-0008"></span>`MS-S-0008` | dbDefault or readOnly column cannot be populated by database | `dbDefault = true` column has no DB `DEFAULT`, or non-null `readOnly = true` column has neither `DEFAULT` nor auto-increment/generated expression; add DB default/generated expression or adjust annotation attributes. |
| <span id="ms-s-0009"></span>`MS-S-0009` | Column SQL type incompatible or capacity/precision narrower than annotation | DB column SQL type is incompatible with `@Db*`, `StringKind.CHAR` mismatches, or DB length/integer width/float width/decimal precision/`@DbText`/`@DbBinary` capacity/explicit `@DbTime(scale)` is narrower than declared; widen DB column or adjust annotation (see [Entities & Column Annotations](/en/mybatis-strict/guide/entity-annotations#column-types)). |
| <span id="ms-s-9001"></span>`MS-S-9001` | Forward-compatible database schema drift detected | **[WARN]** Forward-compatible schema difference detected (e.g., extra nullable/defaulted column or wider DB type/length/precision); startup succeeds—sync entity annotations when convenient. |
| <span id="ms-s-9002"></span>`MS-S-9002` | Failed to read PostgreSQL current_schemas; fell back to connection schema | **[WARN]** Failed to query PostgreSQL `current_schemas(false)` and fell back to the connection schema; check connection state and permissions if using multi-schema `search_path`. |

## Category Q: Query Construction & Access (`MS-Q-*`)

| Code | Message Template | Cause & Resolution |
|---|---|---|
| <span id="ms-q-0001"></span>`MS-Q-0001` | Invalid JavaBean getter method reference or unknown entity property | Passed `null`, a lambda expression or bound instance method reference, a getter from another class, or an unmapped property; use an unbound JavaBean getter reference such as `Entity::getX`. |
| <span id="ms-q-0002"></span>`MS-Q-0002` | Wrapper builder already built and frozen | Attempted to mutate or reuse a builder after calling a terminal method (`one`/`list`/`page`/`count`/`exists`/`expect*`/`build`/`keyOnly`) or deriving a child builder; start a fresh builder chain for each request. |
| <span id="ms-q-0003"></span>`MS-Q-0003` | Invalid query, update, or sort request construction | Null request/delete condition, missing predicates or `SET`, invalid `page`/`limit` combination, `limit` outside `1..2000`, or empty/null/duplicate `Sort` fields; fix builder construction. |
| <span id="ms-q-0004"></span>`MS-Q-0004` | Invalid predicate operand, range, or operator column type | Null or type-mismatched predicate value, `between` start > end, empty or >200-item `IN`/`NOT IN`, `likePrefix` on non-`STRING`/`TEXT` column or empty prefix, or `@DbId`/`@DbPartitionKey` referenced in `Wrapper.ofDelete` preconditions; fix operands and column types. |
| <span id="ms-q-0005"></span>`MS-Q-0005` | Invalid update assignment or expected row count | Attempted to update `@DbId`/`@DbPartitionKey`/`readOnly` column, passed `null` to `set(col, val)`, called `setNull` on `nullable = false` column, assigned the same column twice, or passed `expect(n)` with `n < 1`; update only writable non-key columns with expected rows `>= 1`. |
| <span id="ms-q-0006"></span>`MS-Q-0006` | Partitioned query or update missing required partition key predicate | Partitioned table query (`one`/`list`/`page`/`count`/`exists`) or `updateBy` lacks an `eq`/`in` predicate on `@DbPartitionKey` (including `.noWhere()` on partitioned tables); add partition-key predicate or use explicit XML for cross-partition queries. |
| <span id="ms-q-0007"></span>`MS-Q-0007` | Invalid partial projection declaration or access to unselected field | `ofPartSelect(E.class).select(...)` passed no fields, duplicate fields, or called `select` twice; read an unselected field on `Part<E>`; or `Part.getRequired(...)` hit `null`. Only read selected columns and use `Part.get(...)` for nullable values. |
| <span id="ms-q-0008"></span>`MS-Q-0008` | Mapper or pagination input violates nullability, size, or boundary constraint | Mapper argument violated `@NotNull`/`@NotEmpty`/`@Size`/`@Min`/`@Max` (including null `DeleteCondition` in `deleteBy*`) or non-null collection elements, exceeded `Max200`, passed non-`Long` key, passed out-of-range `Paging`/`Page` values (`pageNo < 1`, `pageSize` outside `1..200`, `total < 0`, null `records`/`mapper`), or mismatched Wrapper/`DeleteCondition` entity; fix caller inputs. |
| <span id="ms-q-0009"></span>`MS-Q-0009` | Insert entity field violates ID, readOnly, partition key, or non-null rule | Insert entity has non-null ID, non-null `readOnly` field, null partition key, or null non-`dbDefault` required field; construct entity per insert contract (ensure ID is cleared before retrying after failure). |

## Category R: Runtime Execution & Guardrails (`MS-R-*`)

| Code | Message Template | Cause & Resolution |
|---|---|---|
| <span id="ms-r-0001"></span>`MS-R-0001` | Required single-row query matched no record | `selectRequiredById` or `selectRequiredOneBy` matched 0 rows (throws `RecordNotFoundException`); verify record exists or use `selectById`/`selectOneBy` when absence is valid. |
| <span id="ms-r-0002"></span>`MS-R-0002` | JDBC affected row count does not match expectation | Write affected fewer or more JDBC rows than declared (throws `UnexpectedRowCountException` and logs a warning); confirm outer transaction rolled back, then investigate concurrent modification or missing rows against expected vs. actual counts—never drop state preconditions just to silence the error (see [Inserts, Updates & Deletes](/en/mybatis-strict/guide/write-update-delete)). |
| <span id="ms-r-0003"></span>`MS-R-0003` | Write operation requires an active caller-managed transaction | Write executed outside a caller-managed transaction (native JDBC `autoCommit = true`, or Spring connection not bound to a local transaction on the target `DataSource`; throws `TransactionException`). Open `@Transactional`/`TransactionTemplate` or set `autoCommit = false`, and verify transaction manager vs. `DataSource` in multi-datasource apps (see [Transaction Boundaries & Rollback Rules](/en/mybatis-strict/guide/write-update-delete#transaction-boundaries)). |
| <span id="ms-r-0004"></span>`MS-R-0004` | Write operation is forbidden under ExecutorType.BATCH | Runtime session executed a write with `ExecutorType.BATCH`; switch to `SIMPLE` or `REUSE` and use `insertListMax200`/`insertListSplit` for batch writes. |
| <span id="ms-r-0005"></span>`MS-R-0005` | Query returned more rows than allowed by contract | Single-row query (`selectOneBy` / `selectRequiredOneBy`) matched > 1 row (throws `TooManyResultsException`); tighten unique predicates or use `list(...)`/`page(...)`. |
| <span id="ms-r-0006"></span>`MS-R-0006` | Returned row violates entity Jakarta validation constraint | Framework-generated row query returned a row violating entity Jakarta constraints (throws `StrictPersistenceException`); inspect existing invalid data or review field constraints. |
| <span id="ms-r-0007"></span>`MS-R-0007` | Database did not populate expected auto-generated ID | JDBC driver did not return a generated primary key after `@DbId(AUTO)` insert (throws `IllegalStateException`); check DB auto-increment/sequence definition and JDBC driver version. |
| <span id="ms-r-0008"></span>`MS-R-0008` | Snowflake ID generator clock rollback, wait timeout, or epoch overflow | Snowflake hit a > 5 ms backward clock jump, > 15 ms wait timeout, thread interruption, or timestamp past the 41-bit range starting 2026 (throws `IllegalStateException`); sync host NTP clock or inject a custom `IdGenerator`. |
| <span id="ms-r-0009"></span>`MS-R-0009` | Unexpected runtime framework execution state | XML auto-paging ran before `StrictMybatis.validate(configuration)`, XML paging returned a `null` scalar row (`StrictPersistenceException`), interceptor was not installed, illegal operator/request type, or reflection failure; ensure full startup lifecycle and avoid `null` rows in paged queries. |
