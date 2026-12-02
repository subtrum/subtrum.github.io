# Core Design & Trade-Offs

The previous chapter set the goals and red lines. This chapter covers the major building blocks of the framework and the reasoning behind each trade-off. For exact method signatures and usage, see [Core Usage](/en/mybatis-strict/guide/entity-annotations); here I'll stay at the architectural level.

## 1. Split Persistence Data Carriers into Three Distinct Types

In traditional setups, a single entity class gets overloaded for everything: inserts, full-row reads, three-column lookups, and multi-table joins. Over time, entities accumulate transient fields unrelated to the table, and callers can never tell whether a `null` field means "the column is `NULL` in the database" or "that column was never selected."

So `mybatis-strict` splits data carriers into three distinct roles:

- **Table Entity (recommended `*Entity`, e.g., `UserEntity`)**: Persistent fields map 1:1 to a single table's mapped columns. It is the core object for CRUD and full-row reads—no transient fields, and never reused as a carrier for joins, aggregations, or ad-hoc result sets (the database table itself may still hold forward-compatible extra columns).
- **Read-Only Projection Row (recommended `*Row`, e.g., `UserSummaryRow`)**: A read-only carrier that does not mirror an entire table 1:1. It serves two cases: complex XML joins/aggregations, and fixed-column projections on a single table—avoiding half-populated entities where unselected fields silently read as `null`. For single-table projections, field names and types must match the corresponding `Entity`.
- **Dynamic Partial Projection (`Part<*Entity>`, e.g., `Part<UserEntity>`)**: Built for ad-hoc queries that only need a few columns without creating a one-off class. It tracks exactly which columns were selected, throws if you read an unselected column, and separates nullable reads from required non-null reads.

## 2. Push "Nullable" vs. "Required" Single-Row Lookups Down to the Framework

I designed this straight out of daily experience writing business logic with coding assistants like Codex. When a persistence layer only offers a nullable `selectById`, AI assistants reflexively append null checks and throw statements after every lookup—and eventually scatter dozens of inconsistent private helpers across service classes:

```java
// Assistants repeatedly invent inconsistent private helpers across Services and Repositories
private UserEntity requireUser(Long userId) {
    UserEntity user = userMapper.selectById(userId);
    if (user == null) {
        throw new IllegalStateException("User not found: " + userId);
    }
    return user;
}

private OrderEntity getOrderOrThrow(Long orderId) {
    OrderEntity order = orderMapper.selectById(orderId);
    if (order == null) {
        throw new IllegalArgumentException("Order does not exist: " + orderId);
    }
    return order;
}
```

Instead of repeating null checks and inventing one-off wrappers across the business layer, "must exist" becomes a first-class persistence primitive: single-row lookups come in symmetric nullable (`select*`) and required (`selectRequired*`) pairs. Either way, if more than one row matches, the framework immediately throws rather than silently picking the first row.

## 3. State-Machine Query Builders & Deterministic Pagination

Style guides and code review rarely stop unbounded table scans, missing tie-breaker sorts, or sloppy wildcard queries—especially when AI generates code using whatever the API permits. Rather than catching them after the fact, `mybatis-strict` encodes those constraints into the query builder's compile-time state transitions:

- **No accidental unconditioned queries**: By default, you must add at least one predicate before executing a query. If you genuinely need an unconditioned scan on a non-partitioned table, you must explicitly declare `.noWhere()`—and even then, a hard row limit is mandatory.
- **Bounded lists and deterministic pagination**: Both list and page queries enforce hard upper limits to prevent unbounded fetches. Pagination automatically appends the primary key as a tie-breaker sort so ordering is completely deterministic within a snapshot.
- **Narrow, index-friendly predicates with no trap-prone sugar**: Single-table conditions keep only simple, index-friendly SQL operators—comparisons (`=`, `<>`, `>`, `>=`, `<`, `<=`), ranges and sets (`BETWEEN`, `IN`, `NOT IN`), null checks (`IS NULL`, `IS NOT NULL`), and prefix-only `LIKE 'prefix%'` on text columns—joined exclusively by `AND`. Ambiguous left/right `LIKE` methods, eager-evaluated boolean condition shorthands that still trigger `NullPointerException`, and mutable reusable wrappers are all gone. Anything involving `OR`, nested parentheses, leading wildcards, subqueries, `JOIN`s, `GROUP BY` / `HAVING`, SQL functions, or raw SQL snippets goes into a Mapper XML file where it belongs for SQL review.

## 4. Explicit Column Updates, Strict Row-Count Assertions & Key-Bound Deletes

Writes are where production incidents happen—and where recovery is hardest. I locked them down with three constraints:

- **No full-entity updates; explicit column-level changes only**: Passing an entire entity to an update hides which columns actually change and leaves `null` ambiguous ("clear to `NULL`" vs. "ignore"). Explicit column-by-column `set` / `setNull` calls make every mutation unmistakable at the call site.
- **Framework-enforced transactions and row-count assertions**: Returning an affected row count as an `int` invites callers to ignore it, letting a concurrent 0-row update silently succeed. The framework verifies an active caller-managed transaction before every write (never opening one itself), requires built-in conditional updates to declare expected affected rows, and asserts the exact JDBC count afterward—throwing on mismatch so the outer transaction rolls back (hand-written XML writes also require an active transaction, while callers check their own row counts; see [Custom XML & Pagination](/en/mybatis-strict/guide/xml-and-pagination#guards)).
- **No keyless conditional deletes; dual-layer key + precondition guardrail**: A mistyped predicate can wipe out far more rows than intended, yet deleting by primary key alone cannot prevent race conditions between a prior read and the delete. Deletes therefore enforce two hard rules: primary keys are always mandatory parameters (both partition key and primary key on partitioned tables), and the call site must explicitly state whether to attach non-key state preconditions or intentionally delete by key alone.

## 5. Encode Execution Bounds in Method Names So the API Explains Itself

Many frameworks hide batch limits, auto-chunking, or subtle execution behavior inside docs, config files, or internal code. A clean-looking `selectByIds(ids)` or `insertList(list)` tells you nothing at the call site: does it send one giant SQL statement or silently chunk under the hood? Does it fail or truncate past a limit? Humans have to check the source, and AI assistants simply guess.

In `mybatis-strict`, I intentionally bake key bounds and execution semantics directly into **explicit method-name markers** so both engineers and AI grasp the behavior and cost on first sight—even in IDE autocomplete or code review:

- **Explicit `*Max200` vs. `*Split` batch methods**: Rather than offering ambiguous generic batch methods, bulk reads, inserts, and deletes split into `selectByIdsMax200` / `selectByIdsSplit`, `insertListMax200` / `insertListSplit`, and `deleteByIdsMax200` / `deleteByIdsSplit`. Use `*Max200` when the batch is bounded to ≤ 200 items in a single SQL statement (failing fast above 200 to cap single-statement size and `IN` list length); when a collection genuinely exceeds 200 items, callers must explicitly opt into `*Split` for sequential ≤ 200-item chunks instead of relying on silent auto-splitting (chunking bounds each statement—not the transaction boundary or how long locks are held).
- **The same explicit signal across the whole API**: The exact same naming philosophy drives `selectRequired*` (must exist), `.noWhere()` (intentional unconditioned scan), `.keyOnly()` (intentional key-only delete), and `.expectOne()` (exact 1-row assertion). The method name itself carries the contract so callers don't have to memorize hidden rules.

## 6. Dedicated Dual-Key Interfaces for Partitioned Tables

On distributed databases like OceanBase, partitioned table primary keys include the partition key, and every point read or delete needs both keys to hit partition pruning.

Sharing a generic single-key interface forces developers to manually assemble two `eq` predicates every time—verbose, error-prone, and bound to slip through eventually when relying on docs and comments alone:

```java
// Sharing a generic interface forces manual dual-eq predicates—verbose and easy to forget the partition key
OneSelect<OrderEntity, OrderEntity> query = Wrapper.ofSelect(OrderEntity.class)
    .eq(OrderEntity::getTenantId, tenantId)
    .eq(OrderEntity::getId, orderId)
    .one();
OrderEntity order = orderMapper.selectOneBy(query);
```

Instead, partitioned tables get a dedicated dual-key interface where `(partitionKey, id)` are required method parameters—eliminating boilerplate and making it a compile-time error to omit the partition key:

```java
// Dedicated dual-key interface: both partition key and ID are required parameters
OrderEntity order = orderMapper.selectById(tenantId, orderId);
```

Of course, when both `tenantId` and `orderId` are `Long`, the dual-key signature prevents *omitting* the partition key at compile time, but the compiler can't catch transposed arguments—that still relies on clear naming and code review.

## 7. Schema Contracts in Source Code with Live Startup Reconciliation

When entity classes carry only field names and no schema constraints, Java code and database DDL inevitably drift apart—and AI assistants, unable to see nullability, lengths, precision, or defaults, pad business logic with defensive clutter.

`mybatis-strict` provides a dedicated set of typed schema annotations so Java source code acts as the single source of truth for humans, IDEs, and AI tools. At startup, the framework connects to the live database and reconciles metadata: missing tables or columns, narrowed capacities, nullability mismatches, or conflicting primary-key strategies fail boot immediately, while forward-compatible expansions (new nullable/defaulted columns or widened types) pass with a warning to support zero-downtime rollouts.

## 8. Built-in Zero-Dependency Distributed IDs with a Clean Swap Point

I recommend application-generated, roughly time-ordered distributed primary keys by default: they play nicely with database B+Tree indexes and spare small-to-medium services from deploying Redis or ZooKeeper just to generate IDs.

The framework ships with a zero-dependency Snowflake generator featuring built-in safeguards against container multi-instance node collisions and minor backward clock jumps. At the same time, a minimal `IdGenerator` SPI makes it straightforward to swap in your organization's existing ID service when scale demands it.

## 9. Minimal Exception Hierarchy & End-to-End Error Codes

A persistence layer doesn't need dozens of custom exception classes that burden every `catch` block. `mybatis-strict` reuses JDK and MyBatis standard exceptions wherever possible, adding thin semantic subclasses only where callers genuinely branch (such as missing required records or affected row-count mismatches).

Layered on top is a unified error-code catalog covering four responsibility categories—bootstrap/contract, startup schema reconciliation, query/input construction, and runtime execution—with separate ranges for errors and warnings. Monitoring can aggregate directly by code, and both engineers and AI tools can pinpoint the failing layer immediately.
