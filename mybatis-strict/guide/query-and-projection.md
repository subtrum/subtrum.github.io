# Wrapper 用法详解

`mybatis-strict` 里所有的单表条件构造都收口在 `Wrapper` 上。它是一组**编译期状态机**，而不是随便拼 SQL 片段的工具类：必须先完成前置动作，编译器才会把下一步方法暴露出来；调用终结方法后 Builder 立刻冻结（再改直接抛 `[MS-Q-0002]`），防止分叉污染和误复用。

它背后有一条贯穿始终的设计原则：**一个条件都不写永远过不了编译**，绝不悄悄退化成全表扫或无条件改删（具体漏写了哪一个业务条件，仍需由业务或分区键校验把关）。具体到三类操作：非分区表确实需要无条件列表/分页查询时，必须显式写 `.noWhere()`；更新强制带 `WHERE` 条件（不提供无条件入口）；删除强制按主键（分区表按双键），并明确二选一：加非键前置条件，或显式写 `.keyOnly()`。

## Wrapper 一共提供了什么

`Wrapper` 只开放 5 个静态入口，按 **Select / Update / Delete** 严格隔离：

| 入口方法 | 用途 | 终结前必须完成 |
|---|---|---|
| `Wrapper.ofSelect(E.class)` | 查完整实体、`exists`、`count` | 加条件，或显式 `.noWhere()`（非分区表） |
| `Wrapper.ofSelect(E.class, R.class)` | 按固定 `Row` 指定列查询 | 加条件，或显式 `.noWhere()`（非分区表） |
| `Wrapper.ofPartSelect(E.class)` | 查动态部分列 `Part<E>` | 先 `.select(...)` 选列，再加条件或 `.noWhere()` |
| `Wrapper.ofUpdate(E.class)` | 显式列级条件更新 | 先 `set`/`setNull` → 加条件 → `.expectOne()`/`.expect(n)` |
| `Wrapper.ofDelete(E.class)` | 主键删除的前置条件 | 加非键列条件再 `.build()`，或显式 `.keyOnly()` |

## 共用条件操作符与取舍

Select、Update、Delete 共享同一套条件方法，只接受未绑定的 JavaBean getter 方法引用（`Entity::getX`），且只用 `AND` 串联：

| 方法 | 生成 SQL | 边界与校验 |
|---|---|---|
| `eq` / `ne` | `=` / `<>` | 值不能为 `null` |
| `gt` / `ge` / `lt` / `le` | `>` / `>=` / `<` / `<=` | 值不能为 `null` |
| `between(col, start, end)` | `BETWEEN ? AND ?` | `start`、`end` 非空且 `start <= end`（倒序抛 `[MS-Q-0004]`） |
| `in(col, values)` / `notIn(col, values)` | `IN (?, ...)` / `NOT IN (?, ...)` | 集合大小为 `1..200` 且无 `null` 元素，不自动拆分 |
| `isNull(col)` / `isNotNull(col)` | `IS NULL` / `IS NOT NULL` | — |
| `likePrefix(col, prefix)` | `LIKE ? ESCAPE '!'` | 仅限 `@DbString` / `@DbText` 列，自动右补 `%` 并转义 `%`、`_`、`!`，拒绝空串与 `null` |

**为什么刻意限制成这样？**

- **不接受字符串列名**：实体字段改名时直接编译报错，不把拼写错误留到线上。
- **不提供 `OR`、括号嵌套、全模糊与原始 SQL 拼接**：单表条件只保留索引友好的简单表达，复杂分支统一放回 XML，方便做 SQL 审查。
- **不提供 `eq(boolean condition, col, val)` 简写**：Java 实参会急求值，写 `eq(req != null, ..., req.getStatus())` 照样空指针；动态条件直接用常规 `if` 更清晰也更安全。
- **用 `likePrefix` 替代 `likeLeft` / `likeRight`**：方法名一眼就能看出是前缀匹配，不会因为记混左右把 `%` 拼到前面。

## 一、Select：单表与指定列查询

### 只有先选列 / 加条件，才能执行查询

- **普通查询（`ofSelect`）**：刚创建时**不暴露** `one()`、`list()`、`page()`、`count()`、`exists()`。你必须先加至少一个条件，或者在非分区表上显式调 `.noWhere()` 确认要扫全表。
- **动态部分列（`ofPartSelect`）**：必须**先调 `.select(...)` 选出要查的列**，之后才能进入加条件或 `.noWhere()` 的步骤。
- **`.noWhere()` 的二次限制**：调完 `.noWhere()` 后禁止再追加任何条件，且只开放带上限的 `list(limit, sorts...)`（`1..2000`）和 `page(Paging, sorts...)`（`pageSize` 为 `1..200`），不开放 `one` / `count` / `exists`；分区表直接禁用 `.noWhere()`。

**为什么这样设计？** 传统写法传个 `null` 或空 `Wrapper` 就能直接拉全表，单测 3 条数据全绿，上线数据一大直接打爆内存。把前置动作做进编译期状态机，忘写 `WHERE` 连编译都过不了。

### 1. 完整实体单查（允许为空 / 必须存在）

允许查不到时用 `selectOneBy`（未命中返回 `null`）：

```java
OneSelect<UserEntity, UserEntity> userQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getUserName, "alice")
    .one();
UserEntity user = userMapper.selectOneBy(userQuery);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `user_name` = ? LIMIT 2
```

业务上必须存在时改调 `selectRequiredOneBy`（未命中抛 `RecordNotFoundException`，`[MS-R-0001]`）：

```java
OneSelect<UserEntity, UserEntity> requiredQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getUserName, "alice")
    .one();
UserEntity user = userMapper.selectRequiredOneBy(requiredQuery);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `user_name` = ? LIMIT 2
```

`one()` 固定生成 `LIMIT 2`，只要命中 2 条及以上，两个方法都会直接抛 `TooManyResultsException`（`[MS-R-0005]`），绝不静默取第一条。

### 2. 有条件列表与显式 `.noWhere()` 全表列表

有条件列表（`limit` 必须在 `1..2000` 之间，不传 `Sort` 默认不加 `ORDER BY`）：

```java
ListSelect<UserEntity, UserEntity> listQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getStatus, 1)
    .likePrefix(UserEntity::getUserName, "ali")
    .list(100, Sort.desc(UserEntity::getCreatedAt), Sort.asc(UserEntity::getId));
List<UserEntity> users = userMapper.selectListBy(listQuery);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `status` = ? AND `user_name` LIKE ? ESCAPE '!'
// ORDER BY `created_at` DESC, `id` ASC LIMIT 100
```

非分区表确实需要无条件扫表时，显式调 `.noWhere()` 并指定上限：

```java
ListSelect<UserEntity, UserEntity> allQuery = Wrapper.ofSelect(UserEntity.class)
    .noWhere()
    .list(200, Sort.desc(UserEntity::getId));
List<UserEntity> users = userMapper.selectListBy(allQuery);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` ORDER BY `id` DESC LIMIT 200
```

### 3. 存在性判断（`exists`）与计数（`count`）

仅完整实体条件查询开放 `exists()` 与 `count()`：

```java
ExistsSelect<UserEntity> existsQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getUserName, "alice")
    .exists();
boolean exists = userMapper.existsBy(existsQuery);
// 生成 SQL（MySQL）：
// SELECT EXISTS (SELECT 1 FROM `users` WHERE `user_name` = ?)
```

```java
CountSelect<UserEntity> countQuery = Wrapper.ofSelect(UserEntity.class)
    .eq(UserEntity::getStatus, 1)
    .count();
long count = userMapper.countBy(countQuery);
// 生成 SQL（MySQL）：
// SELECT COUNT(*) FROM `users` WHERE `status` = ?
```

### 4. 指定列查询（`Row`）与分页

只查固定几个字段时，不要返回“半残实体”（下游分不清字段为 `null` 是库里为空还是压根没查）。定义一个不标 `@DbTable` 的只读 `Row`（字段名和类型须与 `UserEntity` 一致）：

```java
public class UserSummaryRow {
    private Long id;
    private String userName;
    private Integer status;
    // 无参构造器与 getter / setter
}
```

分页查询会自动把缺失的主键排序补到末尾，避免同值排序不稳定：

```java
PageSelect<UserEntity, UserSummaryRow> pageQuery = Wrapper.ofSelect(UserEntity.class, UserSummaryRow.class)
    .eq(UserEntity::getStatus, 1)
    .page(Paging.of(1, 20), Sort.desc(UserEntity::getCreatedAt));
Page<UserSummaryRow> page = userMapper.selectPageBy(pageQuery);
// 生成 SQL（MySQL）：
// SELECT COUNT(*) FROM `users` WHERE `status` = ?
// SELECT `id` AS `id`, `user_name` AS `userName`, `status` AS `status`
// FROM `users` WHERE `status` = ? ORDER BY `created_at` DESC, `id` DESC LIMIT ? OFFSET ?
```

`Page<R>` 常用方法：`getRecords()`（非 `null` 且不含 `null`）、`getTotal()`、`getPageNo()`、`getPageSize()`、`getTotalPages()`、`hasNext()`、`isEmpty()`、`map(...)`、`Page.empty(...)`。

### 5. 动态指定列查询：`Part<E>`

临时挑两三个字段、不想专门建 `Row` 类时，用 `Wrapper.ofPartSelect(E.class)`：

```java
OneSelect<UserEntity, Part<UserEntity>> partQuery = Wrapper.ofPartSelect(UserEntity.class)
    .select(UserEntity::getId, UserEntity::getUserName, UserEntity::getEmail)
    .eq(UserEntity::getId, userId)
    .one();
Part<UserEntity> part = userMapper.selectRequiredOneBy(partQuery);
String userName = part.getRequired(UserEntity::getUserName);
String email = part.get(UserEntity::getEmail);
// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`
// FROM `users` WHERE `id` = ? LIMIT 2
```

- `part.get(Entity::getX)` 允许返回 `null`，但读取未选中的列直接抛 `[MS-Q-0007]`；
- `part.getRequired(Entity::getX)` 要求该列已选中且值非空，否则抛 `[MS-Q-0007]`；
- `ofPartSelect` 与 `ofSelect(E, R)` 均不提供 `count()` 和 `exists()`。

### 6. 动态条件拼接与防分叉

动态条件直接用 `if` 拼接：

```java
SelectBuilder<UserEntity> builder = Wrapper.ofSelect(UserEntity.class);
ConditionalSelectBuilder<UserEntity> conditional = builder.eq(UserEntity::getStatus, 1);
if (userNamePrefix != null && !userNamePrefix.isEmpty()) {
    conditional = conditional.likePrefix(UserEntity::getUserName, userNamePrefix);
}
ListSelect<UserEntity, UserEntity> query = conditional.list(50, Sort.desc(UserEntity::getId));
List<UserEntity> users = userMapper.selectListBy(query);
// 生成 SQL（MySQL，当 userNamePrefix 非空时）：
// SELECT `id` AS `id`, `user_name` AS `userName`, `email` AS `email`, `status` AS `status`,
//        `balance` AS `balance`, `ext_json` AS `extJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `status` = ? AND `user_name` LIKE ? ESCAPE '!' ORDER BY `id` DESC LIMIT 50
```

每次派生新条件时父 Builder 会自动冻结，不能拿同一个 Builder 分叉出两个查询；需要两条独立查询时，分别从 `Wrapper.ofSelect(...)` 重新起链。

## 二、Update：显式列级更新

### 只有先 `SET`、再加 `WHERE`、最后声明预期行数，才能更新

`Wrapper.ofUpdate(E.class)` 强制三步走，少一步都无法生成可执行的 `ExpectedUpdate<E>`：

1. **先声明要改哪些列**：只开放 `set(col, val)`（值不能为 `null`）和 `setNull(col)`（仅允许可空列）。禁止修改 `@DbId`、`@DbPartitionKey` 和 `readOnly = true` 列，禁止重复给同一列赋值。
2. **再加至少一个 `WHERE` 条件**：`UpdateBuilder` **不提供 `.noWhere()`**，从根上杜绝无条件全表更新。
3. **最后声明预期影响行数**：必须调用 `.expectOne()` 或 `.expect(n)`（`n >= 1`），实际执行行数不符直接抛 `UnexpectedRowCountException`（`[MS-R-0002]`）。

**为什么不做整对象 `updateById(entity)`？** 整对象更新看调用处根本不知道改了哪几列，字段为 `null` 到底是“清空”还是“保持原值”全靠猜；而忽略返回值又会导致并发下更新 0 行却静默成功。拆成 `set` / `setNull` + `expect` 后，改什么、清什么、预期改几行，全在调用处写得明明白白。

```java
ExpectedUpdate<UserEntity> update = Wrapper.ofUpdate(UserEntity.class)
    .set(UserEntity::getStatus, 0)
    .setNull(UserEntity::getEmail)
    .eq(UserEntity::getId, userId)
    .eq(UserEntity::getStatus, 1)
    .expectOne();
userMapper.updateBy(update);
// 生成 SQL（MySQL）：
// UPDATE `users` SET `status` = ?, `email` = NULL WHERE `id` = ? AND `status` = ?
```

批量更新、事务边界与回滚原则见 [写入、更新与删除](/mybatis-strict/guide/write-update-delete)。

## 三、Delete：主键删除的前置条件

### 只有明确“加条件”或“仅按键删”，才能生成删除条件

`Wrapper.ofDelete(E.class)` **不是**用来按任意条件批量删表的，而是配合 `deleteById` / `deleteByIds*` 构造主键之外的附加条件。初始返回的 `DeleteBuilder<E>` **不暴露 `.build()`**，你必须在编译期明确二选一：

1. **添加至少一个非键列前置条件**（如状态、归属、时间戳），才开放 `.build()`；
2. **确实不需要额外条件**，显式调用 `.keyOnly()` 确认只按主键（或分区键 + 主键）删除。

条件中禁止再引用 `@DbId` 或 `@DbPartitionKey`（报 `[MS-Q-0004]`），避免和必传主键参数重复或冲突；允许引用 `readOnly = true` 列做时间戳/版本校验。

**为什么不做无主键的通用 `DeleteWrapper`？** 条件拼错极易把删除范围放大成清表事故；反过来，如果只按主键删又防不住“先查后删”间隙里的并发状态变化。强制“方法参数传主键 + `Wrapper.ofDelete` 明确表态是否叠加条件”，既锁死了删除范围，又把状态校验和删除合并成了同一条原子 SQL。

带前置条件删除：

```java
DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
    .eq(UserEntity::getStatus, 0)
    .build();
userMapper.deleteById(userId, condition);
// 生成 SQL（MySQL）：
// DELETE FROM `users` WHERE `id` IN (?) AND `status` = ?
```

显式确认仅按主键删除：

```java
DeleteCondition<UserEntity> keyOnly = Wrapper.ofDelete(UserEntity.class).keyOnly();
userMapper.deleteById(userId, keyOnly);
// 生成 SQL（MySQL）：
// DELETE FROM `users` WHERE `id` IN (?)
```

批量删除（`deleteByIdsMax200` / `deleteByIdsSplit`）、复用说明与分区表删除见 [写入、更新与删除](/mybatis-strict/guide/write-update-delete)。
