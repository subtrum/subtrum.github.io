# Why Build a New Extension Framework?

Facing style drift, high-risk writes, and invisible schema contracts, the two obvious instincts are either to fall back to plain MyBatis or to stick with MyBatis-Plus and rely on team guidelines. We tried both in real production systems—and both ran into hard limits we couldn't work around.

## Why Not Fall Back to Plain MyBatis

Plain MyBatis has real strengths: **it's transparent, lightweight, and keeps SQL explicit**, with none of JPA's hidden persistence context or dirty-checking magic (though nested associations and lazy loading still require watching out for N+1 queries). In real production repos, however, pure MyBatis carries three unavoidable costs:

1. **Mountains of single-table CRUD boilerplate**: In a 50-table service, 80% of operations are point lookups, filtered lists/pages, single or batch inserts, and conditional status updates. Hand-writing XML for all of them is tedious, and renaming a column means grepping XML files with zero compile-time safety net.
2. **Reinventing the same engineering plumbing**: Stable pagination, chunked batch writes, ID generation, and input/result validation end up re-implemented differently in every repo.
3. **High AI error rates on raw XML**: XML is weakly typed text. AI assistants routinely drop columns from `resultMap`s, typo `#{}` parameter names, slip into SQL-injection-prone `${}` interpolation, or hand-write `LIMIT` without a deterministic tie-breaker `ORDER BY`.

## Why Not MyBatis-Plus, PageHelper, or Other Mainstream Extensions

In the MyBatis ecosystem, **MyBatis-Plus (MP)** and **PageHelper** have saved Java teams enormous amounts of boilerplate—I used them in production for years myself.

Yet in day-to-day engineering and AI-assisted development—specifically with **MyBatis-Plus 3.5.x** and **PageHelper**—these 8 issues proved nearly impossible to contain with team conventions alone:

### 1. Overly Broad APIs Invite Style Fragmentation

In MyBatis-Plus, querying or updating the exact same table can be written through far too many parallel entry points:

- **Too many builder styles**: `BaseMapper`, `IService`, `QueryWrapper`, `LambdaQueryWrapper`, `UpdateWrapper`, `LambdaUpdateWrapper`, `ChainWrapper`, plus annotation SQL and XML all coexist.
- **Too many parameter shapes**: Even simple predicates accept `Map` (`selectByMap` / `deleteByMap`), entity probes (`new QueryWrapper<>(entity)`), raw string column names, and `Lambda` method references.

One trivial query can be written four completely valid ways, so new hires and AI assistants inevitably mix them across files:

```java
userMapper.selectByMap(Map.of("status", 1));

QueryWrapper<User> probeWrapper = new QueryWrapper<>(probeEntity);
userMapper.selectList(probeWrapper);

QueryWrapper<User> stringWrapper = new QueryWrapper<User>().eq("status", 1);
userMapper.selectList(stringWrapper);

LambdaQueryWrapper<User> lambdaWrapper = new LambdaQueryWrapper<User>().eq(User::getStatus, 1);
userMapper.selectList(lambdaWrapper);
```

### 2. `IService` Blurs Layer Boundaries in DDD Architectures

This is my biggest gripe. Most of our services follow a **DDD layered architecture**: `Service → Repository → Mapper`.

In that layering, `Service` owns **business logic** and `Repository` bridges the domain and persistence—yet `IService` is really just a convenience wrapper around `Mapper`. Call it `ExtendMapper` or `MapperPlus`—anything except `Service`. In practice, it produces two inverted patterns:

- **Repositories extending `ServiceImpl`**: Just to reuse batch helpers, a lower-layer `RepositoryImpl` ends up extending `ServiceImpl`, turning the layer hierarchy upside down:

```java
public class OrderRepositoryImpl
    extends ServiceImpl<OrderMapper, Order>
    implements OrderRepository {
}
```

- **Business `Service` interfaces extending `IService`**: Raw CRUD methods leak directly onto the business interface, letting upstream callers bypass domain rules and hit the database directly:

```java
public interface UserService extends IService<User> {}

// Upstream caller bypasses domain invariants and deletes rows directly
LambdaQueryWrapper<User> deleteWrapper = new LambdaQueryWrapper<User>()
    .eq(User::getStatus, 0);
userService.remove(deleteWrapper);
```

### 3. Too Many Implicit Plugins, Global Flags, and Fragile Annotations

Critical behavior lives outside the call site—scattered across interceptor plugins, `application.yml` global flags, and implicit field annotations. The worst part: **business code and SQL do not change by a single line, yet runtime behavior silently shifts**.

- **Interceptors quietly rewriting SQL**: Stack logical delete, multi-tenancy, and dynamic table names together, and you can no longer tell from the code what SQL actually hits the database—while custom XML may silently bypass interceptors altogether:

```java
// Call site looks like a plain primary-key lookup:
User user = userMapper.selectById(id);
// Actual SQL sent to the DB may have been silently rewritten by stacked plugins:
// SELECT ... FROM users_2026 WHERE id = ? AND deleted = 0 AND tenant_id = ?
```

- **`PageHelper` `ThreadLocal` pagination traps**: `PageHelper.startPage(...)` intercepts the **next** SQL statement on the current thread via `ThreadLocal`. Insert an innocent config or permission lookup in between, and that helper query silently consumes the pagination budget—turning the actual list query into an unbounded full-table scan. Return early or throw an exception, and leftover `ThreadLocal` state can bleed into the next unrelated request on a pooled thread:

```java
PageHelper.startPage(pageNum, pageSize);
// An accidental helper query quietly consumes the ThreadLocal pagination state
Config cfg = configMapper.selectByKey("order_limit");
// The real list query silently degrades into an unbounded full-table scan
List<Order> orders = orderMapper.selectByStatus(status);
```

- **Global YAML config fragility**: Global field strategies, logical-delete columns, and ID strategies tucked inside `application.yml` fail silently on a bad merge, split config, or two-space indentation mistake—zero compile or startup errors, completely different update/delete semantics:

```yaml
# Mis-indented or dropped during a config split: compiles and boots cleanly,
# while update/delete semantics across the entire app silently change
mybatis-plus:
  global-config:
    db-config:
      update-strategy: not_null
      logic-delete-field: deleted
```

- **Code generators silently wiping implicit annotations**: Binding optimistic locking, logical delete, or auto-fill to entity annotations is brittle in real teams. When schemas change, engineers regenerate entities using different tools—MyBatisX, EasyCode, official generators, or internal scripts—each with different templates. Regenerating an entity easily wipes `@Version`, `@TableLogic`, or `@TableField(fill = ...)`. Reviewers focus on the newly added column and miss the deleted annotation—and **everything still compiles, boots, and passes basic tests** while optimistic locking quietly vanishes in production:

```java
public class Account {
    private Long id;
    private BigDecimal balance;
    // Regenerating the entity after an ALTER TABLE silently wiped @Version
    // Compiles, boots, and passes unit tests—while optimistic locking is gone in prod
    private Integer version;
}
```

- **Fragmented logical-delete (`@TableLogic`) conventions and unique-index clashes**: Different teams and legacy tables encode deleted flags differently—`0 / 1`, `1 / 0`, `true / false`, `Y / N`, or timestamps. One misconfigured table flips active and deleted records upside down. Worse, under standard unique indexes like `UNIQUE(email)`, soft-deleted rows remain in the table, so re-creating a record with the same email hits a duplicate-key error; working around it with PostgreSQL partial unique indexes or MySQL generated columns makes both schema and query modeling noticeably more complex:

```sql
-- Soft-deleted rows (deleted = 1) stay in the table, so re-inserting the same email fails
CREATE UNIQUE INDEX uk_user_email ON users (email);
```

### 4. Partial-Column Queries Still Return Full Entities, Muddying `null` Semantics

Selecting a subset of columns via `select(...)` still returns a full entity object where unselected fields are `null`. Downstream callers can't distinguish "`status` is genuinely `NULL` in the database" from "`status` was never queried"—inviting bugs or accidentally writing `null` back to the database:

```java
LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<User>()
    .select(User::getUserName)
    .eq(User::getId, id);
User user = userMapper.selectOne(wrapper);
if (user.getStatus() == null) {
    // status was never selected, yet code treats it as a database NULL
}
```

### 5. Full-Entity Updates (`updateById(entity)`) Are Inherently Ambiguous

Passing a whole entity into an `UPDATE` is opaque by design:

- **Invisible mutation scope**: At `updateById(user)`, you can't tell which fields are actually being updated without tracing every upstream setter—making it easy to overwrite columns you never meant to touch:

```java
// Looking at the call site gives zero clue which columns this UPDATE will overwrite
userMapper.updateById(user);
```

- **Ambiguous `null` fields**: Does `remark == null` mean "set `remark` to `NULL` in the database" or "ignore this field and keep the existing value"? You can't tell from the call site alone—it depends on hidden global or field-level strategies:

```java
User patch = new User();
patch.setId(id);
patch.setRemark(null); // Clear to NULL, or leave untouched? Impossible to tell here
userMapper.updateById(patch);
```

### 6. Hidden Pitfalls in Batch Helpers (`removeByIds` / `saveBatch` / `updateBatchById`)

`IService`'s batch helpers look convenient, but hide three frequent traps:

- **`removeByIds` uses `SqlHelper.retBool(...)`, returning `true` whenever total affected rows `>= 1`**: In MyBatis-Plus 3.5.4.x (`deleteBatchIds`) and 3.5.16+ (`deleteByIds`), it never checks that deleted rows equal the input size. Pass 100 IDs where only 1 exists and 99 are missing, and it still returns `true`:

```java
// Returns true as long as total affected rows >= 1
// Pass 100 IDs; even if 99 are missing and only 1 row is deleted, ok is still true
boolean ok = orderService.removeByIds(orderIds);
if (ok) {
    // Caller assumes all 100 rows were deleted; 99 silent misses go unnoticed
}
```

- **`updateBatchById` runs via `SqlHelper.executeBatch`, returning `true` even on `0` matched rows**: It executes under `ExecutorType.BATCH` without checking per-statement `BatchResult` counts—as long as the list is non-empty and no exception is thrown, it returns `true`, even if 0 of 100 rows matched:

```java
// Uses ExecutorType.BATCH without inspecting BatchResult row counts
// Even if 0 of 100 updates matched a row, ok is still true
boolean ok = orderService.updateBatchById(orders);
if (ok) {
    // Caller assumes all 100 updates succeeded
}
```

- **Built-in `@Transactional` and batch mode complicate transaction boundaries**: Under multi-datasource setups (like `@DSTransactional`), custom transaction managers, or mixing standard and batch writes in the same transaction, you have to carefully audit manager matching, flush timing, and rollback boundaries:

```java
@DSTransactional
public void syncOrders(List<Order> orders) {
    // Built-in @Transactional + batch mode require careful auditing under multi-datasource setups
    orderService.saveBatch(orders);
    orderService.updateBatchById(orders);
}
```

### 7. Eager-Evaluation NPE Trap in `eq(condition, column, value)`

To save an `if` statement, MP adds a boolean `condition` overload to nearly every predicate. Because Java evaluates arguments left-to-right *before* entering the method, `condition == false` does **not** short-circuit the value expression—chained getters still throw `NullPointerException`:

```java
// Looks guarded by req != null, but Java evaluates req.getStatus() before calling eq(...)
// When req == null, this throws NullPointerException before eq() ever runs
wrapper.eq(req != null, User::getStatus, req.getStatus());
```

Saving one `if` turns a basic null check into a subtle eager-evaluation bug that trips up both human developers and AI assistants.

### 8. Counter-Intuitive `likeLeft` / `likeRight` Naming

Whenever you see `likeRight(User::getPhone, "138")`, you have to pause: does `Right` mean "put `%` on the right (`'138%'`)" or "match the right-hand suffix (`'%138'`)"?

Encoding wildcard placement in directional words makes it far too easy to flip them during coding or review. Accidentally writing `likeLeft` turns a prefix lookup into `LIKE '%138'`, which typically cannot use a standard B-Tree index for prefix range scans—with zero compile-time or runtime warnings:

```java
// Hard to tell at a glance which side gets '%', making mistakes easy in coding and review
wrapper.likeRight(User::getPhone, "138"); // Generates LIKE '138%' (prefix match)
wrapper.likeLeft(User::getPhone, "138");  // Generates LIKE '%138' (suffix match; typically cannot use standard B-Tree prefix range scans)
```

More wiki pages won't fix these problems. When the underlying abstractions are loose and ambiguous, humans and AI will eventually trip over them—which is why I decided to build a narrow, strict MyBatis extension from scratch.
