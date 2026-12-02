# Support & Limitations

`mybatis-strict` bakes common backend persistence guardrails directly into its defaults and **provides no configuration switches to turn them off**. Before adopting it, review the supported runtimes, databases, and non-negotiable prerequisites below.

## Runtime & Integration Support

| Environment | JDK | MyBatis | Module / Starter | Status |
| :--- | :---: | :---: | :--- | :---: |
| Spring Boot 4.x (baseline 4.2.x) | 17+ | 3.6 | `mybatis-strict-spring-boot4-starter` | ✅ Recommended |
| Spring Boot 3.x (baseline 3.5.x) | 17+ | 3.6 | `mybatis-strict-spring-boot3-starter` | ✅ Supported |
| Spring Boot 2.x | — | — | — | ❌ Unsupported |
| Non-Spring (Native MyBatis) | 17+ | 3.6 | `mybatis-strict-core` | ⚠️ Not Recommended |
| Quarkus | — | — | — | ❌ Not Yet Supported |
| Micronaut | — | — | — | ❌ Not Yet Supported |
| Solon | — | — | — | ❌ Not Yet Supported |

## Database Dialect Support

Built-in dialects cover **MySQL**, **PostgreSQL**, and **H2**. Cloud and distributed databases implementing either wire protocol reuse the matching dialect.

| Database | Status | Notes |
| :--- | :---: | :--- |
| MySQL | ✅ Native | CI covers 8.4 |
| PostgreSQL | ✅ Native | CI covers 17 |
| OceanBase (MySQL mode) | ✅ Protocol-Compatible | Verified on 4.3.5 (MySQL dialect; supports `PartitionMapper`) |
| PolarDB for MySQL | ✅ Protocol-Compatible | MySQL dialect |
| TiDB | ✅ Protocol-Compatible | MySQL dialect |
| PolarDB for PostgreSQL | ✅ Protocol-Compatible | PostgreSQL dialect |
| H2 | ✅ Native | Local unit tests only |
| Oracle | ❌ Unsupported | — |
| SQL Server | ❌ Unsupported | — |
| Dameng (DM) | ❌ Unsupported | — |
| KingbaseES | ❌ Unsupported | — |
| SQLite | ❌ Unsupported | — |

> **Note**: The framework does not expose a third-party `Dialect` SPI; dialects evolve inside the framework alongside startup metadata reconciliation. Focusing on MySQL and PostgreSQL covers mainstream open-source and cloud engines (including PolarDB, OceanBase, and TiDB), whereas Oracle and proprietary engines differ significantly in `SEQUENCE`, heap-table, and metadata semantics.

## Non-Negotiable Engineering Prerequisites

The following rules are enforced unconditionally—violating them fails at compile time, startup, or runtime:

### 1. Ordered `Long` Primary Keys with Built-in Snowflake IDs

Every `@DbTable` entity must have a single `Long` primary key (defaulting to the built-in Snowflake generator, or `IdStrategy.AUTO` for database auto-increment/sequences). UUIDs, string primary keys, and arbitrary composite primary keys are not supported. Partitioned tables support exactly one pattern: a single `@DbPartitionKey` paired with a `Long` primary key.

> **Why this constraint?**
> - **Why `Long`**: Given the focus on MySQL and PostgreSQL, MySQL InnoDB uses clustered indexes where random UUIDs or long strings trigger frequent B+Tree page splits, write amplification, and bloated secondary indexes; PostgreSQL B-Tree indexes likewise benefit from compact 8-byte keys.
> - **Why Snowflake by default**: Generating roughly time-ordered IDs in application memory avoids waiting for database auto-increment write-backs, fits batch inserts and partitioned tables naturally, and stays B+Tree friendly.
> - **Why a built-in lightweight generator**: Zero external dependencies out of the box—no need to deploy an ID-generation service just to spin up a new microservice. Without central coordination, random node IDs do carry a tiny theoretical collision probability (see [Built-in Snowflake ID Generator](/en/mybatis-strict/guide/id-and-snowflake)); if you need strict zero-collision guarantees, plug in a coordinated `workerId` or external ID service via the public `IdGenerator` SPI.

### 2. No Annotation SQL and No `ExecutorType.BATCH`

Only two persistence styles are permitted: `Wrapper` and XML. Annotation-based SQL (`@Select`, `@Update`, `@Insert`, `@Delete`) is rejected at startup, and `ExecutorType.BATCH` is blocked at runtime.

> **Why block them?**
> - **No annotation SQL**: Keeping simple single-table operations in `Wrapper` and complex SQL in XML prevents teams and AI tools from mixing three styles in one repo—and keeps multi-line dynamic SQL out of Java string literals.
> - **No `ExecutorType.BATCH`**: Under JDBC batch mode, drivers typically return `Statement.SUCCESS_NO_INFO (-2)`, making per-statement affected row counts unavailable and defeating exact row-count assertions. For large batch writes, use the framework's `*Split` methods (which execute sequentially in chunks of ≤ 200 rows within the same transaction).

### 3. Caller-Managed Transactions and Mandatory Row-Count Assertions

The framework never opens, commits, or rolls back transactions on your behalf. Every insert, update, or delete (including hand-written XML writes) must execute inside an active caller-managed transaction. Built-in Mapper/Wrapper updates must explicitly declare their expected affected row count (`.expectOne()` or `.expect(n)`), while hand-written XML writes still return the row count for your business code to verify (see [Custom XML & Pagination](/en/mybatis-strict/guide/xml-and-pagination#guards)).

> **Why enforce transactions?**
> - Eliminates "naked writes" under `autoCommit = true` that leave partially committed, unrecoverable dirty state—especially during chunked `*Split` writes, check-then-delete flows, and multi-table updates.
> - Keeps transaction ownership cleanly in caller code (`@Transactional`). When a built-in write's actual affected row count does not match expectations, the framework throws `UnexpectedRowCountException`—never swallow it inside the transaction; let it propagate so the outer transaction rolls back cleanly.

### 4. Mandatory Live Database Schema Reconciliation at Startup

At startup, the application must connect to the database and reconcile live table metadata against entity annotations. If the database is unreachable or incompatible, startup fails fast—with no toggle to bypass it.

> **Why enforce it—and what happens on failure?**
> - **Why it matters**: Drift between entity code and production DDL is one of the most common sources of persistence incidents. Catching it at startup surfaces mismatches at boot instead of waking someone up at 2 a.m. with `BadSqlGrammarException`, silent truncation, or shifted columns.
> - **What failure means**: Startup failure signals a breaking mismatch between code and schema (missing table or column, narrower database column length/precision, mismatched `nullable`, conflicting auto-increment strategy, or missing DB defaults for `dbDefault`/`readOnly` columns). The app **refuses to start**. This requires an expand-then-deploy rollout order and database reachability at boot—in exchange for deterministic runtime safety.

## Best Fit

- **Greenfield Java 17+ / Spring Boot 3.x or 4.x services**: No legacy baggage, and a desire to lock in clean persistence standards from day one.
- **Teams building daily with AI coding assistants**: Want one canonical style enforced by the compiler and startup checks so AI stays on track with minimal rework.
- **Core transactional systems where data integrity is non-negotiable**: Prefer the framework itself to guard against accidental deletes, unconditioned updates, naked writes, and schema drift rather than hoping code review catches them all.
