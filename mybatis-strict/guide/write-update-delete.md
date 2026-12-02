# 写入、更新与删除

`mybatis-strict` 的**框架内置 `Mapper` / `Wrapper` 写操作**统一遵循三条底线：**必须在调用方已开启的事务内执行**、**刻意全部返回 `void` 并在框架内精确校验 JDBC 影响行数（避免调用方忘记或偷懒丢掉返回值）**、**禁止 `ExecutorType.BATCH`**。（手写 XML 写操作同样强制校验已开启事务与禁止 `BATCH`，返回值类型与行数判断由业务自行负责。）

## 新增：`insert`、`insertListMax200` 与 `insertListSplit`

### 新增契约要点

- **主键必须为空**：新增前实体 `id` 必须为 `null`。默认 `@DbId` 策略会在插入前自动生成雪花算法 ID 并回填；`@DbId(IdStrategy.AUTO)` 由数据库自增生成并回填。
- **默认值与只读列**：`readOnly = true` 字段必须为 `null` 且 SQL 直接省略该列；`dbDefault = true` 且值为 `null` 的字段在 SQL 中渲染为 `DEFAULT`；其余 `nullable = false` 字段不能为 `null`。
- **失败清 ID**：如果插入或 `insertListSplit` 某批次失败，框架会把**本次调用中由框架生成的所有实体 ID**（包含同一 `insertListSplit` 中此前已完成批次的 ID）全部清回 `null`（不会篡改入口校验拒绝的已有 ID）。注意：事务回滚本身不会自动清除**同一事务中更早独立插入调用**已成功赋值的 Java 对象 ID，回滚后不要直接复用已赋值 ID 的对象重试。

### 1. 单条新增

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
// 生成 SQL（MySQL，created_at 为 readOnly 自动省略，status / balance 为 dbDefault 且传 null 走 DEFAULT）：
// INSERT INTO `users` (`id`, `user_name`, `email`, `status`, `balance`, `ext_json`)
// VALUES (?, ?, ?, DEFAULT, DEFAULT, ?)
```

### 2. 批量新增（`insertListMax200` 与 `insertListSplit`）

明确单批不超过 200 条时用 `insertListMax200`，一条多值 `INSERT` 发往数据库，精确校验影响行数等于列表大小：

```java
@Transactional
public void createUsersBatch(List<UserEntity> users) {
    userMapper.insertListMax200(users);
}
// 生成 SQL（MySQL，2 条为例，每行按各自空字段独立决定是否走 DEFAULT）：
// INSERT INTO `users` (`id`, `user_name`, `email`, `status`, `balance`, `ext_json`)
// VALUES (?, ?, ?, DEFAULT, DEFAULT, ?), (?, ?, ?, ?, ?, ?)
```

超过 200 条的大集合改用 `insertListSplit`：执行前先对全量列表做一次只读预校验（含跨批次重复实体引用检查），再在当前事务内按每批最多 200 条顺序插入，每批独立断言精确行数：

```java
@Transactional
public void importUsers(List<UserEntity> users) {
    userMapper.insertListSplit(users);
}
// 生成 SQL（MySQL）：按每批最多 200 行顺序执行多条多值 INSERT，每批校验影响行数 == 当前批次大小
```

## 显式列级更新：`Wrapper.ofUpdate`

框架取消了整对象 `updateById(entity)`，所有修改必须通过 `Wrapper.ofUpdate(E.class)` 显式声明变更列、过滤条件和预期影响行数：

- `set(col, val)`：赋非空新值（传 `null` 直接抛 `[MS-Q-0005]`）；
- `setNull(col)`：显式将可空列置为 `NULL`（对 `nullable = false` 列调用抛 `[MS-Q-0005]`）；
- 禁止更新 `@DbId`、`@DbPartitionKey` 和 `readOnly = true` 列，禁止对同一列重复赋值；
- 必须至少包含一个 `SET` 和至少一个 `WHERE` 条件（`UpdateBuilder` 不提供 `.noWhere()`）；
- 必须以 `.expectOne()`（等价于 `.expect(1)`）或 `.expect(n)`（`n >= 1`）收尾，不符立刻抛 `UnexpectedRowCountException`（`[MS-R-0002]`）触发事务回滚。

### 1. 乐观状态流转单条更新（`.expectOne()`）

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
// 生成 SQL（MySQL）：
// UPDATE `users` SET `status` = ?, `email` = NULL WHERE `id` = ? AND `status` = ?
```

如果并发场景下该记录已经被其他请求改过状态，JDBC 返回影响行数 `0 != 1`，框架立即抛出 `UnexpectedRowCountException`（包含 Mapper 方法名、预期行数与实际行数），不会静默提交。

### 2. 批量精确更新（先查 ID，再按精确行数更新）

```java
@Transactional
public void activateUsers(Set<Long> userIds) {
    ExpectedUpdate<UserEntity> update = Wrapper.ofUpdate(UserEntity.class)
        .set(UserEntity::getStatus, 1)
        .in(UserEntity::getId, userIds)
        .expect(userIds.size());
    userMapper.updateBy(update);
}
// 生成 SQL（MySQL）：
// UPDATE `users` SET `status` = ? WHERE `id` IN (?, ?)
```

> `expect(n)` 严格比较 JDBC 驱动返回的受影响行数，框架不会额外发 `SELECT COUNT(*)`，也不干预 MySQL 的 `useAffectedRows` 配置。

## 受限删除：主键 + `DeleteCondition<E>` 双重防御

框架刻意不提供无主键按任意条件批量删除的 `DeleteWrapper`。所有内置删除统一收口为 **“必填主键（分区表必填分区键 + 主键）+ 非空 `DeleteCondition<E>`”**：

- **构造状态机**：`Wrapper.ofDelete(E.class)` 初始返回 `DeleteBuilder<E>`（不暴露 `build()`），必须添加至少一个非键列条件切换为 `ConditionalDeleteBuilder<E>` 后调用 `.build()`，或显式调用 `.keyOnly()` 确认仅按键删除（普通表与分区表均支持 `keyOnly()`）。
- **键列隔离与只读列支持**：禁止在 `Wrapper.ofDelete(...)` 条件中引用 `@DbId` 或 `@DbPartitionKey` 列（报 `[MS-Q-0004]`），避免与必传主键/分区键参数冲突；允许引用 `readOnly = true` 列用于状态或时间戳乐观锁校验。
- **可复用且自动校验行数**：`DeleteCondition<E>` 构建后不可再修改，可以跨调用复用；执行时自动按目标主键数量校验影响行数（单条删必须影响 `1` 行，批量删必须精确等于传入主键数）。

### 1. 按主键 + 前置条件单条删除

```java
@Transactional
public void deleteDisabledUser(Long userId) {
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getStatus, 0)
        .build();
    userMapper.deleteById(userId, condition);
}
// 生成 SQL（MySQL）：
// DELETE FROM `users` WHERE `id` IN (?) AND `status` = ?
```

### 2. 显式仅按主键单条删除（`keyOnly()`）

```java
@Transactional
public void deleteUser(Long userId) {
    DeleteCondition<UserEntity> keyOnly = Wrapper.ofDelete(UserEntity.class).keyOnly();
    userMapper.deleteById(userId, keyOnly);
}
// 生成 SQL（MySQL）：
// DELETE FROM `users` WHERE `id` IN (?)
```

### 3. 批量按主键 + 条件删除（`deleteByIdsMax200` 与 `deleteByIdsSplit`）

`Set<Long>` 集合不能为空且不能含 `null`，预期影响行数必须精确等于键数量：

```java
@Transactional
public void deleteUsersBatch(Set<Long> userIds) {
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getStatus, 0)
        .build();
    userMapper.deleteByIdsMax200(userIds, condition);
}
// 生成 SQL（MySQL）：
// DELETE FROM `users` WHERE `id` IN (?, ?) AND `status` = ?
```

超过 200 个主键时改用 `deleteByIdsSplit`，沿用同一删除条件，框架先校验全量集合再按每批最多 200 个主键在当前事务内顺序删除（任一片影响行数不符即抛 `UnexpectedRowCountException`，调用方须让异常传播以回滚整个事务）：

```java
@Transactional
public void deleteUsersLarge(Set<Long> userIds) {
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getStatus, 0)
        .build();
    userMapper.deleteByIdsSplit(userIds, condition);
}
// 生成 SQL（MySQL）：按每批最多 200 个主键顺序执行 DELETE FROM `users` WHERE `id` IN (...) AND `status` = ?
```

分区表的删除方法同理，第一个参数必须传入非空 `partitionKey`（如 `orderMapper.deleteById(tenantId, orderId, orderCondition)`）。

## 事务边界与回滚原则

- **框架绝不私自开启、提交或回滚事务**：所有写操作（包括手写 XML 的 `insert`/`update`/`delete` 和带 `affectData="true"` 的查询）执行前都会检查调用方是否已开启事务，缺事务直接抛 `TransactionException`（`[MS-R-0003]`）。
- **Spring 多数据源精确归属**：`SpringTransactionGuard` 会校验当前连接是否绑定在对应 `DataSource` 的本地事务上，而不是只看线程有没有事务注解。
- **不要吞掉写异常**：`UnexpectedRowCountException` 与 `Split` 中途失败异常必须放行让外层事务整体回滚，切勿 `catch` 后继续提交造成部分生效。
