# Inserts, Updates & Deletes

All **built-in `Mapper` / `Wrapper` write operations** in `mybatis-strict` enforce three non-negotiable rules: they **require an active caller-managed transaction**, **return `void` while asserting exact JDBC affected row counts internally** (so callers can't forget or drop the return value), and **forbid `ExecutorType.BATCH`**. (Hand-written XML writes also enforce the active-transaction check and `BATCH` ban, while leaving return types and row-count checks to business code.)

## Inserts: `insert`, `insertListMax200`, and `insertListSplit`

### Insert Contract Essentials

- **Primary key must be `null`**: Before inserting, `id` must be `null`. The default `@DbId` strategy assigns a Snowflake ID pre-insert; `@DbId(IdStrategy.AUTO)` lets the database generate and write it back.
- **Defaults and read-only columns**: `readOnly = true` fields must be `null` and are omitted from the `INSERT` SQL; `dbDefault = true` fields with `null` values emit SQL `DEFAULT`; all other `nullable = false` fields cannot be `null`.
- **ID cleanup on failure**: If an insert or any chunk of `insertListSplit` fails, the framework resets all IDs it generated during that call—including earlier completed chunks of the same `insertListSplit` invocation—back to `null` (never modifying caller-provided IDs rejected at input validation). Note that rolling back a transaction doesn't clear Java object IDs from separate earlier insert calls that already succeeded in the same transaction—don't reuse objects with populated IDs when retrying after a rollback.

### 1. Single Insert

```java
@Transactional
public Long createUser(String userName) {
    UserEntity user = new UserEntity();
    user.setUserName(userName);
    user.setStatus(null);
    user.setBalance(null);
    userMapper.insert(user);
    return user.getId();
}
// Generated SQL (MySQL; created_at is readOnly and omitted, null status / balance emit DEFAULT):
// INSERT INTO `users` (`id`, `user_name`, `email`, `status`, `balance`, `ext_json`)
// VALUES (?, ?, ?, DEFAULT, DEFAULT, ?)
```

### 2. Batch Inserts (`insertListMax200` and `insertListSplit`)

When a batch is guaranteed to stay within 200 rows, use `insertListMax200`. It sends a single multi-value `INSERT` and asserts that affected rows equal the list size:

```java
@Transactional
public void createUsersBatch(List<UserEntity> users) {
    userMapper.insertListMax200(users);
}
// Generated SQL (MySQL; 2 rows shown, each row independently emits DEFAULT for its own null dbDefault fields):
// INSERT INTO `users` (`id`, `user_name`, `email`, `status`, `balance`, `ext_json`)
// VALUES (?, ?, ?, DEFAULT, DEFAULT, ?), (?, ?, ?, ?, ?, ?)
```

For collections larger than 200 items, use `insertListSplit`. Before executing any SQL, the framework runs a read-only pre-validation pass over the entire list (including cross-chunk duplicate entity reference checks), then inserts sequentially in chunks of ≤ 200 rows within the current transaction, asserting exact affected row counts per chunk:

```java
@Transactional
public void importUsers(List<UserEntity> users) {
    userMapper.insertListSplit(users);
}
// Generated SQL (MySQL): executes sequential multi-value INSERTs of up to 200 rows each,
// asserting affected rows == chunk size on every chunk
```

## Explicit Column-Level Updates: `Wrapper.ofUpdate`

Full-entity `updateById(entity)` is intentionally removed. Every update goes through `Wrapper.ofUpdate(E.class)`, explicitly declaring mutated columns, filter predicates, and expected affected rows:

- `set(col, val)`: assigns a non-null value (passing `null` throws `[MS-Q-0005]`).
- `setNull(col)`: explicitly sets a nullable column to `NULL` (calling on a `nullable = false` column throws `[MS-Q-0005]`).
- Modifying `@DbId`, `@DbPartitionKey`, or `readOnly = true` columns—or assigning the same column twice—is forbidden.
- Must include at least one `SET` and at least one `WHERE` predicate (`UpdateBuilder` exposes no `.noWhere()`).
- Must terminate with `.expectOne()` (equivalent to `.expect(1)`) or `.expect(n)` (`n >= 1`); any mismatch throws `UnexpectedRowCountException` (`[MS-R-0002]`) to trigger rollback.

### 1. Optimistic State-Transition Update (`.expectOne()`)

```java
@Transactional
public void disableUser(Long userId) {
    ExpectedUpdate<UserEntity> update = Wrapper.ofUpdate(UserEntity.class)
        .set(UserEntity::getStatus, 0)
        .setNull(UserEntity::getEmail)
        .eq(UserEntity::getId, userId)
        .eq(UserEntity::getStatus, 1)
        .expectOne();
    userMapper.updateBy(update);
}
// Generated SQL (MySQL):
// UPDATE `users` SET `status` = ?, `email` = NULL WHERE `id` = ? AND `status` = ?
```

If another request already changed the record's status concurrently, JDBC returns `0 != 1` and the framework immediately throws `UnexpectedRowCountException` (carrying the Mapper method name, expected count, and actual count) instead of committing silently.

### 2. Exact Batch Update (Query IDs First, Then Assert Exact Count)

```java
@Transactional
public void activateUsers(Set<Long> userIds) {
    ExpectedUpdate<UserEntity> update = Wrapper.ofUpdate(UserEntity.class)
        .set(UserEntity::getStatus, 1)
        .in(UserEntity::getId, userIds)
        .expect(userIds.size());
    userMapper.updateBy(update);
}
// Generated SQL (MySQL):
// UPDATE `users` SET `status` = ? WHERE `id` IN (?, ?)
```

> `expect(n)` compares strictly against the affected row count returned by the JDBC driver—the framework never issues an extra `SELECT COUNT(*)` and does not override MySQL's `useAffectedRows` setting.

## Key-Bound Deletes: Primary Key + `DeleteCondition<E>`

`mybatis-strict` intentionally omits a keyless `DeleteWrapper`. Every built-in delete requires **mandatory primary keys (plus the partition key on partitioned tables) paired with a non-null `DeleteCondition<E>`**:

- **Compile-time state machine**: `Wrapper.ofDelete(E.class)` returns `DeleteBuilder<E>` (without `.build()`). You must add at least one non-key predicate to transition to `ConditionalDeleteBuilder<E>` and call `.build()`, or explicitly call `.keyOnly()` to confirm a key-only delete (supported on both regular and partitioned tables).
- **Key isolation & read-only columns**: Referencing `@DbId` or `@DbPartitionKey` inside `Wrapper.ofDelete(...)` is rejected (`[MS-Q-0004]`) so conditions never clash with mandatory key parameters. `readOnly = true` columns are allowed for status or timestamp optimistic-lock checks.
- **Immutable & auto-asserted**: Once built, `DeleteCondition<E>` is immutable and safe to reuse across calls; execution automatically asserts affected rows equal the target key count (`1` for single delete, exact key count for batch deletes).

### 1. Single Delete with Precondition

```java
@Transactional
public void deleteDisabledUser(Long userId) {
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getStatus, 0)
        .build();
    userMapper.deleteById(userId, condition);
}
// Generated SQL (MySQL):
// DELETE FROM `users` WHERE `id` IN (?) AND `status` = ?
```

### 2. Explicit Key-Only Single Delete (`keyOnly()`)

```java
@Transactional
public void deleteUser(Long userId) {
    DeleteCondition<UserEntity> keyOnly = Wrapper.ofDelete(UserEntity.class).keyOnly();
    userMapper.deleteById(userId, keyOnly);
}
// Generated SQL (MySQL):
// DELETE FROM `users` WHERE `id` IN (?)
```

### 3. Batch Key-Bound Deletes (`deleteByIdsMax200` and `deleteByIdsSplit`)

The `Set<Long>` cannot be empty or contain `null`, and affected rows must match the key count exactly:

```java
@Transactional
public void deleteUsersBatch(Set<Long> userIds) {
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getStatus, 0)
        .build();
    userMapper.deleteByIdsMax200(userIds, condition);
}
// Generated SQL (MySQL):
// DELETE FROM `users` WHERE `id` IN (?, ?) AND `status` = ?
```

For more than 200 keys, use `deleteByIdsSplit` with the same `DeleteCondition<E>`. The framework validates the entire set upfront, then deletes sequentially in chunks of ≤ 200 keys inside the current transaction (any chunk mismatch throws `UnexpectedRowCountException`—let it propagate so the entire transaction rolls back):

```java
@Transactional
public void deleteUsersLarge(Set<Long> userIds) {
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getStatus, 0)
        .build();
    userMapper.deleteByIdsSplit(userIds, condition);
}
// Generated SQL (MySQL): executes sequential DELETE FROM `users` WHERE `id` IN (...) AND `status` = ?
// in chunks of up to 200 keys
```

Partitioned table deletes work identically, with a mandatory non-null `partitionKey` as the first parameter (e.g., `orderMapper.deleteById(tenantId, orderId, orderCondition)`).

## Transaction Boundaries & Rollback Rules {#transaction-boundaries}

- **The framework never opens, commits, or rolls back transactions**: Every write (including hand-written XML `insert`/`update`/`delete` and queries marked `affectData="true"`) verifies an active caller-managed transaction before running; missing a transaction throws `TransactionException` (`[MS-R-0003]`).
- **Exact datasource binding in Spring**: `SpringTransactionGuard` checks that the active connection is bound to a local transaction on the target `DataSource`, not merely whether some `@Transactional` exists on the thread.
- **Never swallow write exceptions**: Let `UnexpectedRowCountException` and mid-flight `*Split` failures propagate so the outer transaction rolls back cleanly—catching and committing causes partial writes.
