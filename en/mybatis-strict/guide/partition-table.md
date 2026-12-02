# Mappers & Partitioned Tables

`mybatis-strict` separates regular single-key tables from partitioned tables directly at the interface level: regular tables extend `IdMapper<E>`, partitioned tables extend `PartitionMapper<E, P>`, and both share the common parent `EntityMapper<E>` (extending `EntityMapper` directly is forbidden).

Mapper design follows four core principles:

- **Keep the surface area minimal**: Instead of dozens of overlapping overloads, the interface exposes a small, unambiguous set of methods so engineers remember them easily and AI never drifts between competing styles.
- **Built-in parameter validation annotations**: Both built-in methods and your custom XML methods carry `@NotNull`, `@NotEmpty`, `@Size`, `@Min`, `@Max`, and collection-element constraints (like `Set<@NotNull Long>`), alongside explicit `@Nullable` / `@NotNull` return annotations. Invalid arguments are rejected at the Mapper boundary before SQL runs (`[MS-Q-0008]`).
- **Put batch limits directly in method names (`Max200` / `Split`)**: Instead of hiding batch ceilings in docs or config, the method name states the contract outright—`*Max200` caps a single call at 200 items (failing fast above 200 to bound single-statement size and `IN` list length), while callers handling larger collections must explicitly opt into `*Split` for sequential ≤ 200-row chunks (chunking bounds each statement without changing the enclosing transaction boundary). One glance at the name communicates cost and bounds to both humans and AI.
- **Built-in writes return `void`**: Returning an `int` row count invites callers to forget or lazily discard it, letting a concurrent 0-row update commit silently. Built-in writes intentionally return `void` and assert exact JDBC affected row counts internally—throwing `UnexpectedRowCountException` (`[MS-R-0002]`) on any mismatch.

## Mapper Hierarchy & Core Methods

### Shared Operations (`EntityMapper<E>`)

Both `IdMapper` and `PartitionMapper` inherit these `Wrapper`-based single-table methods:

| Category | Methods | Behavior |
|---|---|---|
| Single lookup (nullable) | `@Nullable <R> R selectOneBy(OneSelect<E, R> query)` | Returns `null` on 0 rows, result on 1 row, throws `TooManyResultsException` on > 1 |
| Single lookup (required) | `@NotNull <R> R selectRequiredOneBy(OneSelect<E, R> query)` | Throws `RecordNotFoundException` on 0 rows, `TooManyResultsException` on > 1 |
| Lists & pages | `List<R> selectListBy(ListSelect<E, R> query)`, `Page<R> selectPageBy(PageSelect<E, R> query)` | Hard upper limits; always returns non-null `List` or `Page<R>` |
| Existence & count | `boolean existsBy(ExistsSelect<E> query)`, `long countBy(CountSelect<E> query)` | Conditioned full-entity queries only |
| Inserts | `void insert(E entity)`, `void insertListMax200(List<E> entities)`, `void insertListSplit(List<E> entities)` | Returns `void`; enforces transaction and exact affected row count |
| Updates | `void updateBy(ExpectedUpdate<E> update)` | Explicit column-level updates with mandatory expected row count |

### Regular Tables: `IdMapper<E>`

For standard tables with a single `Long` primary key:

```java
public interface UserMapper extends IdMapper<UserEntity> {
}
```

Exposes 7 symmetric primary-key methods (ID collections always use `Set<Long>`):

- Single lookups: `@Nullable selectById(Long id)`, `@NotNull selectRequiredById(Long id)`
- Batch lookups: `selectByIdsMax200(Set<Long> ids)`, `selectByIdsSplit(Set<Long> ids)`
- Key-bound deletes: `void deleteById(Long id, DeleteCondition<E> condition)`, `void deleteByIdsMax200(Set<Long> ids, DeleteCondition<E> condition)`, `void deleteByIdsSplit(Set<Long> ids, DeleteCondition<E> condition)`

### Partitioned Tables: `PartitionMapper<E, P>`

For partitioned tables on distributed databases like OceanBase (where the primary key includes both `id` and the partition key), Mappers must extend `PartitionMapper<E, P>`, where `P` matches the exact Java type of the `@DbPartitionKey` field.

Define the partitioned entity:

```java
@DbTable("orders")
public class OrderEntity {

    @DbId
    private Long id;

    @DbPartitionKey
    @DbInt(IntSize.BIG)
    private Long tenantId;

    @DbInt(IntSize.BIG)
    private Long userId;

    @DbInt(value = IntSize.TINY, dbDefault = true)
    private Integer status;

    @DbDecimal(precision = 18, scale = 2)
    private BigDecimal amount;

    // No-arg constructor + getters / setters
}
```

Declare the matching Mapper:

```java
public interface OrderMapper extends PartitionMapper<OrderEntity, Long> {
}
```

`PartitionMapper<E, P>` makes the partition key the first mandatory parameter in every key-based method, preventing omitted partition keys at compile time:

```java
// 1. Point lookup by (partitionKey, id)
OrderEntity order = orderMapper.selectRequiredById(tenantId, orderId);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? AND `id` IN (?)
```

```java
// 2. Single-partition batch lookup by (partitionKey, ids) — up to 200 IDs
List<OrderEntity> orders = orderMapper.selectByIdsMax200(tenantId, orderIds);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? AND `id` IN (?, ?)
```

```java
// 3. Single-row delete by (partitionKey, id, condition) — requires a caller-managed transaction; use .keyOnly() if no extra condition
DeleteCondition<OrderEntity> deleteCond = Wrapper.ofDelete(OrderEntity.class)
    .eq(OrderEntity::getStatus, 0)
    .build();
orderMapper.deleteById(tenantId, orderId, deleteCond);
// Generated SQL (MySQL):
// DELETE FROM `orders` WHERE `tenant_id` = ? AND `id` IN (?) AND `status` = ?
```

### Four Hard Rules for Partitioned Tables

1. **Mandatory dual-key signatures for key lookups and deletes**: `selectById`, `selectRequiredById`, `selectByIds*`, `deleteById`, and `deleteByIds*` require a non-null `partitionKey` as their first parameter to avoid accidental cross-partition scans. Delete methods also require a non-null `DeleteCondition<E>` (cannot reference `@DbPartitionKey`/`@DbId` inside the condition; call `Wrapper.ofDelete(E.class).keyOnly()` explicitly when no extra condition applies).
2. **Partition-key predicate required in every `Wrapper` query and update**: `one`, `list`, `page`, `count`, `exists`, and `updateBy` must include an `eq(...)` or `in(...)` predicate on `@DbPartitionKey`, or `[MS-Q-0006]` is thrown.
3. **No `.noWhere()` full-table scans**: Calling `.noWhere()` on a partitioned entity is rejected with `[MS-Q-0006]`.
4. **Immutable partition key, required on insert**: Partition keys cannot be `null` on `insert`, and `UpdateBuilder` forbids `set` / `setNull` on `@DbPartitionKey`.

Partitioned `Wrapper` query example (explicitly includes `eq(OrderEntity::getTenantId, tenantId)` for partition pruning):

```java
ListSelect<OrderEntity, OrderEntity> orderQuery = Wrapper.ofSelect(OrderEntity.class)
    .eq(OrderEntity::getTenantId, tenantId)
    .eq(OrderEntity::getStatus, 1)
    .list(50, Sort.desc(OrderEntity::getId));
List<OrderEntity> activeOrders = orderMapper.selectListBy(orderQuery);
// Generated SQL (MySQL):
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? AND `status` = ? ORDER BY `id` DESC LIMIT 50
```

Pagination on partitioned tables automatically appends the missing full key tie-breaker (`id DESC, tenant_id DESC`) so ordering stays deterministic within a snapshot:

```java
PageSelect<OrderEntity, OrderEntity> pageQuery = Wrapper.ofSelect(OrderEntity.class)
    .eq(OrderEntity::getTenantId, tenantId)
    .page(Paging.of(1, 20));
Page<OrderEntity> page = orderMapper.selectPageBy(pageQuery);
// Generated SQL (MySQL):
// SELECT COUNT(*) FROM `orders` WHERE `tenant_id` = ?
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? ORDER BY `id` DESC, `tenant_id` DESC LIMIT ? OFFSET ?
```

When you genuinely need cross-partition aggregations, multi-table joins, or hand-tuned SQL, declare a custom method on the Mapper interface and put the SQL in XML so partition predicates are controlled explicitly. See [Custom XML & Pagination](/en/mybatis-strict/guide/xml-and-pagination) for XML contracts, auto-pagination, and guardrail boundaries.
