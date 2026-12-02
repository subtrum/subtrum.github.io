# Schema Reconciliation & Rollout Order

`mybatis-strict` catches every error it can during startup. Startup runs in two distinct phases—**local contract registration** and **global final validation + live schema reconciliation**—collecting all incompatibilities and failing fast to block startup.

## Two-Phase Startup Sequence

Splitting startup into two phases is necessary because in Spring Boot + MyBatis, Mapper registration, custom `TypeHandler` loading, and XML parsing do not happen in a single atomic step. Deferring global XML binding and live database schema reconciliation to Phase 2 ensures every Mapper and XML file is loaded before final verification runs.

<div class="subtrum-diagram">
<svg viewBox="0 0 820 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="MyBatis Strict two-phase startup validation sequence diagram">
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
  <text x="98" y="38" text-anchor="middle" font-size="13" font-weight="600" fill="var(--vp-c-brand-1)">App / Spring Boot</text>

  <rect x="222" y="14" width="156" height="38" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="300" y="38" text-anchor="middle" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">StrictMybatis</text>

  <rect x="424" y="14" width="172" height="38" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="510" y="38" text-anchor="middle" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Contract / XML Validator</text>

  <rect x="642" y="14" width="158" height="38" rx="6" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="721" y="38" text-anchor="middle" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Target Database</text>

  <!-- Lifeline vertical dashed lines -->
  <line x1="98" y1="52" x2="98" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
  <line x1="300" y1="52" x2="300" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
  <line x1="510" y1="52" x2="510" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>
  <line x1="721" y1="52" x2="721" y2="404" stroke="var(--vp-c-divider)" stroke-dasharray="4 4"/>

  <!-- Phase 1 box -->
  <rect x="14" y="68" width="792" height="132" rx="8" fill="none" stroke="var(--vp-c-brand-1)" stroke-opacity="0.38" stroke-dasharray="5 4"/>
  <text x="28" y="88" font-size="12.5" font-weight="700" fill="var(--vp-c-brand-1)">Phase 1 · Local Contract Registration (register)</text>

  <line x1="98" y1="114" x2="295" y2="114" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="196" y="107" text-anchor="middle" font-size="12" fill="var(--vp-c-text-1)">1. register(config, mappers)</text>

  <line x1="300" y1="148" x2="716" y2="148" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="510" y="141" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">2. Detect JDBC product, bind Dialect (MySQL / PG / H2)</text>

  <line x1="300" y1="182" x2="505" y2="182" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="405" y="164" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">3. Install StrictInterceptor</text>
  <text x="405" y="177" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">+ validate Mapper / Entity</text>

  <!-- Phase 2 box -->
  <rect x="14" y="216" width="792" height="184" rx="8" fill="none" stroke="var(--vp-c-brand-1)" stroke-opacity="0.38" stroke-dasharray="5 4"/>
  <text x="28" y="236" font-size="12.5" font-weight="700" fill="var(--vp-c-brand-1)">Phase 2 · Global Final Check &amp; Schema Reconciliation (validate)</text>

  <line x1="98" y1="262" x2="295" y2="262" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="196" y="255" text-anchor="middle" font-size="12" fill="var(--vp-c-text-1)">4. validate(configuration)</text>

  <line x1="300" y1="296" x2="505" y2="296" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="405" y="278" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">5. Audit all Mappers</text>
  <text x="405" y="291" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">+ validate XML &amp; auto-paging</text>

  <line x1="300" y1="330" x2="716" y2="330" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-seq)"/>
  <text x="510" y="323" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">6. Read DatabaseMetaData (tables / cols / keys / defaults)</text>

  <line x1="721" y1="362" x2="305" y2="362" stroke="var(--vp-c-text-3)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#arr-seq-ret)"/>
  <text x="510" y="355" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">7. COMPATIBLE check: MS-B-0001 on break, WARN on expand</text>

  <line x1="300" y1="390" x2="103" y2="390" stroke="var(--vp-c-text-3)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#arr-seq-ret)"/>
  <text x="201" y="383" text-anchor="middle" font-size="12" fill="var(--vp-c-text-1)">8. All checks passed; startup complete</text>
</svg>
</div>

### Trigger Timing by Integration

- **Spring Boot Starter (Auto-Configuration)**: `StrictAutoConfiguration` runs Phase 1 registration as each `MapperFactoryBean` initializes, then runs Phase 2 final validation for every `SqlSessionFactory` in the container during `SmartInitializingSingleton`. In multi-datasource setups, each `SqlSessionFactory` registers independently, binds its own `SpringTransactionGuard`, and reconciles against its own database.
- **Plain Spring (Non-Boot)**: Call `StrictSpring.register(sqlSessionFactory, idGenerator)` to run registration and final validation in one call.

When multiple Mappers have independent contract errors, the framework does not abort on the first failure—it aggregates every violation in the current context under `[MS-B-0001]` (preserving individual details as `suppressed` exceptions) so you can fix them all in one pass.

## Category B Checks: Static Contract & Model Audit

Before touching live schema metadata, the framework verifies that Java models, Mapper interfaces, XML bindings, and MyBatis configuration are internally consistent (note: `register()` connects to detect the built-in `Dialect` and automatically enables `returnInstanceForEmptyRow` and `callSettersOnNulls` on the target `Configuration`):

| Target | Core Enforcement Rules |
|---|---|
| **Entity classes & fields** | Must declare `@DbTable`, be a concrete mutable JavaBean with a no-arg constructor; rejects `final`/`transient` fields, subclass field shadowing, and duplicate column names; every field must have matching standard getter/setter types |
| **Primary & partition keys** | Exactly one boxed `Long` `@DbId` (no extra `@Db*` column annotations); at most one `@DbPartitionKey` on a distinct field with `nullable = false`, `dbDefault = false`, `readOnly = false` |
| **Column annotations & `TypeHandler`** | Exactly one `@Db*` annotation per non-ID column; `readOnly` and `dbDefault` cannot both be `true`; every column needs an available `TypeHandler`; `@DbInt` on an `Enum` rejects the default string-based `EnumTypeHandler` |
| **Mapper interfaces** | Regular tables extend `IdMapper<E>`, partitioned tables extend `PartitionMapper<E, P>`, direct inheritance of `EntityMapper` is forbidden; concrete generic types must match the entity's partition key; rejects non-abstract methods, overloads, framework overrides, and `@Select`/`@Update` SQL annotations |
| **XML & auto-pagination** | Every custom abstract method must bind to an XML statement; auto-pagination requires `@Param("_page") Paging` on a read-only `PREPARED` `SELECT` whose `resultMap` is compatible with `Page<R>` |
| **Runtime config & constraints** | Rejects default `ExecutorType.BATCH`; requires `returnInstanceForEmptyRow` and `callSettersOnNulls` to stay `true` (applies to hand-written XML on the same factory); allows only the 14 allowlisted Jakarta constraints on Entity fields and `@NotNull`/`@NotEmpty`/`@Size`/`@Min`/`@Max` on Mapper parameters |

## Category S Checks: `COMPATIBLE` Live Schema Reconciliation

Phase 2 reads live database metadata via JDBC `DatabaseMetaData` (plus PostgreSQL system views) and enforces **`COMPATIBLE` (forward-compatible)** reconciliation. The rule is simple: **any incompatibility that could cause runtime SQL errors, silent truncation, or key conflicts blocks startup; forward-compatible schema expansions pass with a warning to support zero-downtime rollouts.**

### Startup-Blocking Incompatibilities (`ERROR`)

- **Missing table or column**: The `@DbTable` table or any mapped column does not exist in the active schema (or PostgreSQL `search_path`), respecting exact case on quoted dialects.
- **Unmapped required column**: The database table contains a `NOT NULL` column with no `DEFAULT` and no auto-increment/generated expression that the entity does not map (making `INSERT` guaranteed to fail).
- **Missing primary key or unique index**: Regular tables lack a valid non-partial `PRIMARY KEY`/`UNIQUE` index covering `(id)`; partitioned tables lack one covering `(id)` or `(partitionKey, id)`.
- **Primary-key strategy mismatch**: `@DbId(AUTO)` maps to a non-auto-increment/non-sequence column, or `@DbId(SNOWFLAKE)` maps to an auto-increment/sequence column.
- **Nullability mismatch (both directions)**: Annotation `nullable` disagrees with the database column's `NOT NULL` / `NULLABLE` definition.
- **Unpopulatable default or read-only column**: `dbDefault = true` with no database `DEFAULT`, or a non-null `readOnly = true` column with neither a `DEFAULT` nor auto-increment/generated behavior.
- **Incompatible type or narrower capacity**: SQL type mismatches the annotation, `StringKind.CHAR` disagrees, or database length, integer width, float width, decimal precision/scale, `@DbText`/`@DbBinary` capacity, or explicit `@DbTime(scale)` is narrower than declared on the entity.

### Forward-Compatible Expansions Logged as Warnings (`WARN`)

- A mapped table has extra unmapped columns that are nullable, have a `DEFAULT`, or are generated; or
- A database column's length, width, or precision is **wider** than declared on the entity (for example, code declares `VARCHAR(64)` while the database has already been widened to `VARCHAR(128)`).

These forward-compatible differences emit a `[MS-S-9001]` warning log so rolling deployments proceed smoothly while reminding the team to sync entity annotations later. Unrelated tables in the database with no registered `@DbTable` entity are ignored—they neither block startup nor emit `[MS-S-9001]`.

## Recommended Rollout Order

Pairing with `COMPATIBLE` reconciliation, handle additive expansions and destructive contractions separately:

1. **Expand the database first**: Add new columns (nullable or with a `DEFAULT`) or widen column lengths/precision. Running or restarting old app instances still succeeds and logs `[MS-S-9001]`.
2. **Deploy updated application code**: Roll out the new build with synced `@Db*` annotations. New instances match the schema cleanly and the warnings stop.
3. **Contract carefully**: Drop an obsolete column only after confirming that neither the running release nor any release you may roll back to still depends on it (in entity mappings or handwritten SQL): a missing mapped column fails startup reconciliation (`[MS-S-0003]`), while a column referenced only in handwritten SQL fails when that statement runs. Likewise, **removing a `DEFAULT` or tightening `NOT NULL`** requires backfilling data and verifying the target DDL against both releases first (since nullability is checked in both directions, use a new-column migration or a coordinated cutover window when needed).

### Cross-Dialect Metadata Notes

- **MySQL & Protocol-Compatible Engines (including OceanBase)**: Reads table, column, and index metadata from `DatabaseMetaData` for the active connection catalog/schema.
- **PostgreSQL**: Queries `current_schemas(false)` to resolve the active `search_path` (falling back to the connection schema with `[MS-S-9002]` if unavailable), excludes `indisvalid = false`, partial indexes, and expression indexes when checking unique keys, and supports `INCLUDE` covering unique indexes.
- **H2 (Local Unit Tests)**: Aligns with lowercase unquoted table names (`DATABASE_TO_LOWER=TRUE` recommended in the JDBC URL).
