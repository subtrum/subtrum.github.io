# What Is MyBatis Strict?

`mybatis-strict` is a MyBatis extension built for single-table CRUD and end-to-end strict validation. The name goes back to early in my career, the first time I ran into JavaScript's `'use strict'`. Unlike mainstream persistence frameworks that chase maximum flexibility and kitchen-sink feature sets, `mybatis-strict` is deliberately minimal, opinionated, and **small by design**.

It distills years of hard-won database engineering habits along with the kind of SQL guardrails enforced by platforms like Alibaba Cloud DMS. Risks that used to surface only in code review, DBA approval, or production incidents get pushed as far left as possible: instead of relying on developer discipline, the framework enforces the baseline for you.

Most teams write code with AI assistants now. Even when a repo is packed with agent skills, style guides, and engineering scaffolding, AI-generated persistence code still drifts in style and steps on subtle landmines (see [What Problems Did We Hit?](/en/mybatis-strict/why/background)). Existing frameworks and prose rules rarely prevent this structurally, which is why I built a new extension framework (see [Why Build a New Extension Framework?](/en/mybatis-strict/why/reflection)). `mybatis-strict` fixes single-table operations to one consistent style and brings core database DDL constraints directly into Java source code. If a single-table query, write, or schema contract is wrong, it fails fast at compile time, startup, or in unit tests—so AI can read the conventions straight from code, produce higher-quality output, and cut down manual review effort.

Adopting `mybatis-strict` means accepting hard guardrails. Key checks are always on, with no escape-hatch flags to turn them off (see [Support & Limitations](/en/mybatis-strict/why/boundaries)). That means it isn't for every team, company, or developer. It never tries to accommodate everyone's habits: it's built for teams that value strong contracts, production predictability, and codebase consistency.

- **Runtime Baseline**: JDK 17+ / MyBatis 3.6
- **Integration**: Spring Boot 3.5 / 4.2 Starters recommended
- **Database Support**: CI covers **MySQL 8.4** and **PostgreSQL 17**; **OceanBase 4.3.5** (MySQL mode) is verified separately, other wire-compatible engines reuse the matching dialect, and **H2** is supported for local unit tests
- **License**: MIT + NO CLAUDE License (MITNC-1.0)
- **Repository & Links**: [GitHub Source](https://github.com/subtrum/mybatis-strict) · [Sample Project](https://github.com/subtrum/mybatis-strict/tree/main/mybatis-strict-sample) · [Changelog](https://github.com/subtrum/mybatis-strict/blob/main/CHANGELOG.md) · [Issues](https://github.com/subtrum/mybatis-strict/issues)

## Where the Strictness Lives

Most persistence rules live in wikis and verbal agreements—and quietly erode the moment a deadline hits or an AI assistant takes over. `mybatis-strict` splits enforcement across **compile time, startup time, and runtime**: anything the compiler can block never waits for startup, and anything startup can verify never reaches production.

### 1. Compile Time: Narrow APIs, Contracts in Code

- **One minimal, canonical way to write queries**: Inserts and primary-key lookups go straight through `Mapper`; conditional operations go through strongly typed Lambda builders that block unconditioned table-wide updates/deletes and raw SQL string concatenation at compile time. Complex SQL belongs in standard Mapper XML files (hand-written XML can still contain human mistakes like a missing `WHERE` clause; see [Custom XML & Pagination](/en/mybatis-strict/guide/xml-and-pagination#guards) for exact XML boundaries).
- **Clear boundaries for models and table types**: Strict separation between full table entities, read-only projection rows, and dynamic partial-column views—plus dedicated interfaces for regular vs. partitioned tables. No ambiguous nulls from half-populated entities, and no forgotten partition keys.
- **Explicit schema and nullability contracts**: Column types, lengths, precision, read-only flags, database defaults, parameter rules, and nullable vs. required return semantics all live directly in Java types and annotations—readable by humans, IDEs, and AI alike.

### 2. Startup Time: Verify Code Contracts and Reconcile Live Schema

- **Full static contract audit**: On startup, the framework checks every entity mapping, Mapper interface signature, parameter constraint, and XML binding, blocking invalid definitions immediately.
- **Live database schema reconciliation**: Connects to the real database, inspects metadata column by column, and verifies table/column existence, type and capacity compatibility, nullability, and primary-key strategy—catching code-vs-DDL drift before deployment completes.

### 3. Runtime: Hard Guardrails on Every Read and Write

- **Request bounds and sanity checks**: Rejects invalid inputs, inverted `BETWEEN` ranges, mismatched column operators, and oversized batch queries or writes before SQL ever runs. Reading an unselected column from a partial projection throws immediately instead of silently returning `null`.
- **Transactions, row-count assertions, and result validation**: Every write must run inside a caller-managed transaction; built-in writes automatically assert exact JDBC affected row counts and throw to trigger rollback on mismatch. Data rows returned by built-in queries are also validated against entity constraints, and every framework exception carries a structured error code for fast diagnosis.

Ready to try it? Head to the [Spring Boot Quick Start](/en/mybatis-strict/getting-started/spring-boot) to run your first example locally.
