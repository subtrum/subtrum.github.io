# Wrapper API & Projections

All single-table condition building in `mybatis-strict` goes through `Wrapper`. It isn't a free-form SQL string builder, but a set of **compile-time state machines**: the compiler only unlocks the next method once the required prerequisite step is done. The moment you call a terminal method (or derive a child builder), the parent builder freezes immediately (further mutation throws `[MS-Q-0002]`), preventing accidental branching or reuse bugs.

One principle runs through the entire `Wrapper` API: **leaving out every predicate fails to compile**—it never silently turns into a full-table scan or an unconditioned write (the compiler enforces that at least one predicate is present, not which specific business predicate you chose). On non-partitioned tables, use `.noWhere()` for an unfiltered list or page; updates always require a `WHERE` predicate (with no `.noWhere()` escape hatch); and deletes always require keys plus either an extra non-key precondition or an explicit `.keyOnly()`.

## What `Wrapper` Exposes

`Wrapper` exposes exactly 5 static entry points, strictly separated by **Select / Update / Delete**:

| Entry Point | Purpose | Required Before Terminal Call |
|---|---|---|
| `Wrapper.ofSelect(E.class)` | Full entity lookup, `exists`, `count` | Add predicates, or call `.noWhere()` (non-partitioned only) |
| `Wrapper.ofSelect(E.class, R.class)` | Fixed `Row` projection | Add predicates, or call `.noWhere()` (non-partitioned only) |
| `Wrapper.ofPartSelect(E.class)` | Dynamic `Part<E>` partial projection | Call `.select(...)` first, then add predicates or `.noWhere()` |
| `Wrapper.ofUpdate(E.class)` | Explicit column-level update | `set`/`setNull` → add predicates → `.expectOne()`/`.expect(n)` |
| `Wrapper.ofDelete(E.class)` | Key-bound delete precondition | Add non-key predicates then `.build()`, or call `.keyOnly()` |

## Shared Predicate Operators & Design Trade-Offs

Select, Update, and Delete share the same predicate methods, accepting only unbound JavaBean getter method references (`Entity::getX`) combined strictly with `AND`:

| Method | Generated SQL | Bounds & Validation |
|---|---|---|
| `eq` / `ne` | `=` / `<>` | Value cannot be `null` |
| `gt` / `ge` / `lt` / `le` | `>` / `>=` / `<` / `<=` | Value cannot be `null` |
| `between(col, start, end)` | `BETWEEN ? AND ?` | Both bounds non-null and `start <= end` (inverted throws `[MS-Q-0004]`) |
| `in(col, values)` / `notIn(col, values)` | `IN (?, ...)` / `NOT IN (?, ...)` | Collection size `1..200`, no `null` elements, never auto-split |
| `isNull(col)` / `isNotNull(col)` | `IS NULL` / `IS NOT NULL` | — |
| `likePrefix(col, prefix)` | `LIKE ? ESCAPE '!'` | `@DbString` / `@DbText` only; auto-appends `%`, escapes `%`, `_`, `!`; rejects empty string and `null` |

**Why keep the operator set this narrow?**

- **No string column names**: Renaming an entity field breaks compilation immediately instead of slipping into production.
- **No `OR`, nested parentheses, leading wildcards, or raw SQL snippets**: Single-table builders stick to simple, index-friendly predicates; complex branching belongs in XML for proper SQL review.
- **No `eq(boolean condition, col, val)` overloads**: Java evaluates method arguments eagerly, so `eq(req != null, ..., req.getStatus())` still throws `NullPointerException`. Use a plain `if` statement instead.
- **`likePrefix` instead of `likeLeft` / `likeRight`**: The method name makes prefix matching unmistakable, so nobody accidentally mixes up left vs. right and prepends `%`.

## Part 1: Select — Single-Table Queries & Projections

### Predicates (or Column Selection) Come First

- **Standard queries (`ofSelect`)**: A fresh builder does **not** expose `one()`, `list()`, `page()`, `count()`, or `exists()`. You must add at least one predicate first—or explicitly call `.noWhere()` on a non-partitioned table.
- **Dynamic partial projections (`ofPartSelect`)**: You must call **`.select(...)` first** to pick the columns before adding predicates or calling `.noWhere()`.
- **Guardrails on `.noWhere()`**: Once `.noWhere()` is called, no further predicates may be added, and only bounded `list(limit, sorts...)` (`1..2000`) and `page(Paging, sorts...)` (`pageSize` in `1..200`) are available—never `one`, `count`, or `exists`. Partitioned tables forbid `.noWhere()` outright.

**Why?** Traditional APIs let a `null` or empty wrapper scan an entire table; unit tests with 3 rows pass, and production OOMs. Encoding prerequisites in the compile-time state machine stops a forgotten `WHERE` clause before the code even compiles.

### 1. Full-Entity Single-Row Lookups (Nullable vs. Required)

Use `selectOneBy` if the query may return no rows (returns `null`):

```java
OneSelect<UserEntity, UserEntity> userQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getUserName, "alice")
    .one();
UserEntity user = userMapper.selectOneBy(userQuery);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `user_name` = ? LIMIT 2
```

Use `selectRequiredOneBy` when the row must exist (throws `RecordNotFoundException`, `[MS-R-0001]`):

```java
OneSelect<UserEntity, UserEntity> requiredQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getUserName, "alice")
    .one();
UserEntity user = userMapper.selectRequiredOneBy(requiredQuery);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `user_name` = ? LIMIT 2
```

`one()` always appends `LIMIT 2`. If 2 or more rows match, both methods throw `TooManyResultsException` (`[MS-R-0005]`) rather than silently picking the first row.

### 2. Filtered Lists & Explicit `.noWhere()` Scans

Filtered list (`limit` must be in `1..2000`; omitting `Sort` emits no `ORDER BY`):

```java
ListSelect<UserEntity, UserEntity> listQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getStatus, 1)
    .likePrefix(UserEntity::getUserName, "ali")
    .list(100, Sort.desc(UserEntity::getCreatedAt), Sort.asc(UserEntity::getId));
List<UserEntity> users = userMapper.selectListBy(listQuery);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `status` = ? AND `user_name` LIKE ? ESCAPE '!'
// ORDER BY `created_at` DESC, `id` ASC LIMIT 100
```

When a non-partitioned table genuinely needs an unconditioned scan, explicitly call `.noWhere()` with a hard limit:

```java
ListSelect<UserEntity, UserEntity> allQuery = Wrapper.ofSelect(UserEntity.class)
    .noWhere()
    .list(200, Sort.desc(UserEntity::getId));
List<UserEntity> users = userMapper.selectListBy(allQuery);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` ORDER BY `id` DESC LIMIT 200
```

### 3. Existence Checks (`exists`) & Counts (`count`)

Available only on conditioned full-entity queries:

```java
ExistsSelect<UserEntity> existsQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getUserName, "alice")
    .exists();
boolean exists = userMapper.existsBy(existsQuery);
// Generated SQL (MySQL):
// SELECT EXISTS (SELECT 1 FROM `users` WHERE `user_name` = ?)
```

```java
CountSelect<UserEntity> countQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getStatus, 1)
    .count();
long count = userMapper.countBy(countQuery);
// Generated SQL (MySQL):
// SELECT COUNT(*) FROM `users` WHERE `status` = ?
```

### 4. Fixed `Row` Projections & Pagination

When you repeatedly need a fixed subset of columns, do not return a half-populated entity (where callers cannot tell real `NULL`s from unselected columns). Define a read-only `Row` class without `@DbTable` whose field names and types match `UserEntity`:

```java
public class UserSummaryRow {
    private Long id;
    private String userName;
    private Integer status;
    // No-arg constructor + getters / setters
}
```

Pagination automatically appends the primary key as a tie-breaker sort when omitted, guaranteeing deterministic ordering:

```java
PageSelect<UserEntity, UserSummaryRow> pageQuery = Wrapper.ofSelect(UserEntity.class, UserSummaryRow.class)
    .eq(UserEntity::getStatus, 1)
    .page(Paging.of(1, 20), Sort.desc(UserEntity::getCreatedAt));
Page<UserSummaryRow> page = userMapper.selectPageBy(pageQuery);
// Generated SQL (MySQL):
// SELECT COUNT(*) FROM `users` WHERE `status` = ?
// SELECT `id` AS `id`, `user_name` AS `userName`, `status` AS `status`
// FROM `users` WHERE `status` = ? ORDER BY `created_at` DESC, `id` DESC LIMIT ? OFFSET ?
```

Common `Page<R>` methods: `getRecords()` (non-null, no null elements), `getTotal()`, `getPageNo()`, `getPageSize()`, `getTotalPages()`, `hasNext()`, `isEmpty()`, `map(...)`, and `Page.empty(...)`.

### 5. Dynamic Partial Projections: `Part<E>`

When you only need two or three columns for a one-off query and do not want to create a dedicated `Row` class, use `Wrapper.ofPartSelect(E.class)`:

```java
OneSelect<UserEntity, Part<UserEntity>> partQuery = Wrapper.ofPartSelect(UserEntity.class)
    .select(UserEntity::getId, UserEntity::getUserName, UserEntity::getEmail)
    .eq(UserEntity::getId, userId)
    .one();
Part<UserEntity> part = userMapper.selectRequiredOneBy(partQuery);
String userName = part.getRequired(UserEntity::getUserName);
String email = part.get(UserEntity::getEmail);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`
// FROM `users` WHERE `id` = ? LIMIT 2
```

- `part.get(Entity::getX)` may return `null`, but reading an unselected column throws `[MS-Q-0007]`.
- `part.getRequired(Entity::getX)` requires the column to be selected and non-null, otherwise throws `[MS-Q-0007]`.
- Neither `ofPartSelect` nor `ofSelect(E, R)` exposes `count()` or `exists()`.

### 6. Dynamic Predicates & Freeze-on-Derive

Build dynamic filters with standard `if` blocks:

```java
SelectBuilder<UserEntity> builder = Wrapper.ofSelect(UserEntity.class);
ConditionalSelectBuilder<UserEntity> conditional = builder.eq(UserEntity::getStatus, 1);
if (userNamePrefix != null && !userNamePrefix.isEmpty()) {
    conditional = conditional.likePrefix(UserEntity::getUserName, userNamePrefix);
}
ListSelect<UserEntity, UserEntity> query = conditional.list(50, Sort.desc(UserEntity::getId));
List<UserEntity> users = userMapper.selectListBy(query);
// Generated SQL (MySQL, when userNamePrefix is non-empty):
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `status` = ? AND `user_name` LIKE ? ESCAPE '!' ORDER BY `id` DESC LIMIT 50
```

Deriving a child builder freezes the parent builder automatically, preventing two queries from branching off and mutating the same state. Start a fresh `Wrapper.ofSelect(...)` chain for each independent query.

## Part 2: Update — Explicit Column-Level Updates

### `SET`, Then `WHERE`, Then Expected Row Count

`Wrapper.ofUpdate(E.class)` enforces a strict three-step sequence—skipping any step will not produce an executable `ExpectedUpdate<E>`:

1. **Declare mutated columns first**: Only `set(col, val)` (non-null value) and `setNull(col)` (nullable columns only) are exposed. Modifying `@DbId`, `@DbPartitionKey`, or `readOnly = true` columns—or assigning the same column twice—is forbidden.
2. **Add at least one `WHERE` predicate**: `UpdateBuilder` has **no `.noWhere()`**, eliminating unconditioned table-wide updates at compile time.
3. **Declare the expected affected row count**: You must finish with `.expectOne()` or `.expect(n)` (`n >= 1`). Any mismatch throws `UnexpectedRowCountException` (`[MS-R-0002]`).

**Why no full-entity `updateById(entity)`?** Passing an entire entity hides which columns are modified and leaves `null` ambiguous ("clear to `NULL`" vs. "leave untouched"), while ignoring an `int` return value lets concurrent 0-row updates slip by. Splitting updates into explicit `set` / `setNull` + `expect` makes every mutation and its row-count contract self-evident at the call site.

```java
ExpectedUpdate<UserEntity> update = Wrapper.ofUpdate(UserEntity.class)
    .set(UserEntity::getStatus, 0)
    .setNull(UserEntity::getEmail)
    .eq(UserEntity::getId, userId)
    .eq(UserEntity::getStatus, 1)
    .expectOne();
userMapper.updateBy(update);
// Generated SQL (MySQL):
// UPDATE `users` SET `status` = ?, `email` = NULL WHERE `id` = ? AND `status` = ?
```

For batch updates, transaction boundaries, and rollback rules, see [Inserts, Updates & Deletes](/en/mybatis-strict/guide/write-update-delete).

## Part 3: Delete — Key-Scoped Deletes

### Explicitly Choose "With Preconditions" or "Key Only"

`Wrapper.ofDelete(E.class)` is **not** a general-purpose conditional delete builder—it builds the optional non-key preconditions paired with `deleteById` / `deleteByIds*`. A fresh `DeleteBuilder<E>` does **not** expose `.build()`; you must make an explicit compile-time choice:

1. **Add at least one non-key precondition** (status, ownership, timestamp) to unlock `.build()`; or
2. **Explicitly call `.keyOnly()`** when no extra state check is needed and you intend to delete strictly by primary key (or partition key + primary key).

Referencing `@DbId` or `@DbPartitionKey` inside delete preconditions is rejected (`[MS-Q-0004]`) so predicates never duplicate or conflict with mandatory key arguments. `readOnly = true` columns are allowed for timestamp or version checks.

**Why no keyless `DeleteWrapper`?** One mistyped predicate can wipe out far more rows than intended; on the flip side, deleting strictly by primary key cannot defend against concurrent state changes between a prior read and the delete. Requiring primary keys in the method signature plus an explicit `Wrapper.ofDelete` declaration both bounds the blast radius and merges state verification into a single atomic `DELETE`.

Delete with a state precondition:

```java
DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
    .eq(UserEntity::getStatus, 0)
    .build();
userMapper.deleteById(userId, condition);
// Generated SQL (MySQL):
// DELETE FROM `users` WHERE `id` IN (?) AND `status` = ?
```

Explicitly confirm a primary-key-only delete:

```java
DeleteCondition<UserEntity> keyOnly = Wrapper.ofDelete(UserEntity.class).keyOnly();
userMapper.deleteById(userId, keyOnly);
// Generated SQL (MySQL):
// DELETE FROM `users` WHERE `id` IN (?)
```

For batch deletes (`deleteByIdsMax200` / `deleteByIdsSplit`), condition reuse, and partitioned table deletes, see [Inserts, Updates & Deletes](/en/mybatis-strict/guide/write-update-delete).
