# Mapper 与分区表

`mybatis-strict` 把普通单主键表和分区表从接口层直接拆开：普通表继承 `IdMapper<E>`，分区表继承 `PartitionMapper<E, P>`，两者共享公共父接口 `EntityMapper<E>`，禁止直接继承 `EntityMapper`。

Mapper 接口设计遵循四条底线：

- **接口尽可能少**：不堆砌几十个功能重叠的重载方法，只保留语义唯一、互不打架的最小方法集，开发者一眼能记住，AI 也不会在不同写法之间挑花眼。
- **入参自带完善校验注解**：内置方法（以及你扩展的自定义 XML 方法）都在参数上标齐 `@NotNull`、`@NotEmpty`、`@Size`、`@Min`、`@Max` 及集合元素约束（如 `Set<@NotNull Long>`），返回值显式标明 `@Nullable` / `@NotNull`。框架在执行 SQL 前自动校验入参，非法值直接拦在 Mapper 入口（`[MS-Q-0008]`）。
- **批量上限直接写进方法名（`Max200` / `Split`）**：不把批量条数限制藏在文档或配置里，直接通过方法名显式暴露：`*Max200` 明确限定单次最多 200 条（超限直接报错，限制单条 SQL 的 `IN` 列表与批量语句规模）；确实超过 200 条时，调用方必须显式选用 `*Split` 按每批 ≤ 200 条顺序分片执行（分片写仍在当前同一事务内，不改变事务边界）。看一眼方法名就知道执行成本和边界，人和 AI 都不会无脑往里塞几万条数据。
- **内置写方法统一返回 `void`**：传统写法把影响行数返回给调用方，实际开发里经常有人忘记接收或偷懒直接丢掉返回值，并发下改了 0 行也静默提交。框架干脆把写操作全部设计成 `void`，由内部精确校验 JDBC 影响行数，对不上直接抛 `UnexpectedRowCountException`（`[MS-R-0002]`），从根上杜绝漏判返回值。

## Mapper 继承结构与核心方法

### 公共操作（`EntityMapper<E>`）

所有 `IdMapper` 和 `PartitionMapper` 都具备以下基于 `Wrapper` 的单表方法：

| 分类 | 方法 | 说明 |
|---|---|---|
| 单查（可空） | `@Nullable <R> R selectOneBy(OneSelect<E, R> query)` | 命中 0 条返回 `null`，命中 1 条返回结果，超过 1 条抛 `TooManyResultsException` |
| 单查（必填） | `@NotNull <R> R selectRequiredOneBy(OneSelect<E, R> query)` | 命中 0 条抛 `RecordNotFoundException`，超过 1 条抛 `TooManyResultsException` |
| 列表与分页 | `List<R> selectListBy(ListSelect<E, R> query)`、`Page<R> selectPageBy(PageSelect<E, R> query)` | 均带硬上限，返回非 `null` 集合或 `Page<R>` |
| 存在与计数 | `boolean existsBy(ExistsSelect<E> query)`、`long countBy(CountSelect<E> query)` | 仅面向全实体条件查询 |
| 新增 | `void insert(E entity)`、`void insertListMax200(List<E> entities)`、`void insertListSplit(List<E> entities)` | 返回 `void`，强制事务并校验精确影响行数 |
| 更新 | `void updateBy(ExpectedUpdate<E> update)` | 显式列级更新，强制声明预期行数 |

### 普通表：`IdMapper<E>`

适合单 `Long` 主键的普通表：

```java
public interface UserMapper extends IdMapper<UserEntity> {
}
```

按主键直接提供 7 个对称方法（ID 集合统一使用 `Set<Long>`）：

- 单条查：`@Nullable selectById(Long id)`、`@NotNull selectRequiredById(Long id)`
- 批量查：`selectByIdsMax200(Set<Long> ids)`、`selectByIdsSplit(Set<Long> ids)`
- 主键删：`void deleteById(Long id, DeleteCondition<E> condition)`、`void deleteByIdsMax200(Set<Long> ids, DeleteCondition<E> condition)`、`void deleteByIdsSplit(Set<Long> ids, DeleteCondition<E> condition)`

### 分区表：`PartitionMapper<E, P>`

针对 OceanBase 等分布式数据库的分区表（主键包含 `id + 分区键`），Mapper 必须继承 `PartitionMapper<E, P>`，其中 `P` 是 `@DbPartitionKey` 字段的精确类型。

先定义分区表实体：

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

    // 无参构造器与 getter / setter
}
```

再声明对应的分区表 Mapper：

```java
public interface OrderMapper extends PartitionMapper<OrderEntity, Long> {
}
```

`PartitionMapper<E, P>` 把分区键放进方法签名的第一个参数，编译期强制携带，杜绝漏传分区键：

```java
// 1. 按（分区键 + 主键）精准单查
OrderEntity order = orderMapper.selectRequiredById(tenantId, orderId);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? AND `id` IN (?)
```

```java
// 2. 按（分区键 + 主键集合）单分区批量查（最多 200 个）
List<OrderEntity> orders = orderMapper.selectByIdsMax200(tenantId, orderIds);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? AND `id` IN (?, ?)
```

```java
// 3. 按（分区键 + 主键 + 删除条件）单条删除（须在已开启的事务内执行；无附加条件时用 .keyOnly()）
DeleteCondition<OrderEntity> deleteCond = Wrapper.ofDelete(OrderEntity.class)
    .eq(OrderEntity::getStatus, 0)
    .build();
orderMapper.deleteById(tenantId, orderId, deleteCond);
// 生成 SQL（MySQL）：
// DELETE FROM `orders` WHERE `tenant_id` = ? AND `id` IN (?) AND `status` = ?
```

### 分区表的 4 条硬约束

1. **按主键查/删强制双键签名**：`selectById` / `selectRequiredById` / `selectByIds*` / `deleteById` / `deleteByIds*` 的第一个参数必须传非空 `partitionKey`，避免漏传导致跨分区扫描；删除方法还需必传非空 `DeleteCondition<E>`（条件内禁止再引用 `@DbPartitionKey`/`@DbId`，无附加条件时显式调用 `Wrapper.ofDelete(E.class).keyOnly()`）。
2. **所有 `Wrapper` 查询与更新必带分区键条件**：`one`、`list`、`page`、`count`、`exists` 以及 `updateBy` 必须包含对 `@DbPartitionKey` 的 `eq(...)` 或 `in(...)` 条件，缺漏直接抛 `[MS-Q-0006]`。
3. **禁止 `.noWhere()` 全表扫**：分区表调用 `.noWhere()` 会直接被 `[MS-Q-0006]` 拒绝。
4. **分区键不可更新、新增必填**：`insert` 时分区键不能为 `null`；`UpdateBuilder` 禁止对分区键调用 `set` / `setNull`。

分区表 `Wrapper` 查询示例（显式带 `eq(OrderEntity::getTenantId, tenantId)` 满足分区键条件）：

```java
ListSelect<OrderEntity, OrderEntity> orderQuery = Wrapper.ofSelect(OrderEntity.class)
    .eq(OrderEntity::getTenantId, tenantId)
    .eq(OrderEntity::getStatus, 1)
    .list(50, Sort.desc(OrderEntity::getId));
List<OrderEntity> activeOrders = orderMapper.selectListBy(orderQuery);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? AND `status` = ? ORDER BY `id` DESC LIMIT 50
```

分区表分页会自动把缺失的完整主键组合（`id DESC, tenant_id DESC`）补到排序末尾，保证同一数据快照内的确定排序（避免同值排序不稳定）：

```java
PageSelect<OrderEntity, OrderEntity> pageQuery = Wrapper.ofSelect(OrderEntity.class)
    .eq(OrderEntity::getTenantId, tenantId)
    .page(Paging.of(1, 20));
Page<OrderEntity> page = orderMapper.selectPageBy(pageQuery);
// 生成 SQL（MySQL）：
// SELECT COUNT(*) FROM `orders` WHERE `tenant_id` = ?
// SELECT `id` AS `id`, `tenant_id` AS `tenantId`, `user_id` AS `userId`, `status` AS `status`, `amount` AS `amount`
// FROM `orders` WHERE `tenant_id` = ? ORDER BY `id` DESC, `tenant_id` DESC LIMIT ? OFFSET ?
```

如果业务确实需要跨分区聚合、复杂联查或手写 SQL，直接在 Mapper 接口声明自定义方法并把 SQL 写进 XML，由业务 SQL 自行控制分区条件。自定义 XML 接口约束、自动分页以及 Wrapper 与手写 XML 的防护边界见 [自定义 XML 与分页](/mybatis-strict/guide/xml-and-pagination)。
