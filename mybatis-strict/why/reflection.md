# 为什么要做一套新的增强框架？

面对持久层风格分裂、高危写操作与库表契约缺失等问题，最自然的两个念头是：要么退回纯原生 MyBatis，要么继续用成熟的 MyBatis-Plus 靠团队规范去兜底。我们在真实业务里都试过，结果两边各有绕不开的硬伤。

## 为什么不直接退回纯原生 MyBatis

原生 MyBatis 最大的优点是**透明、轻量、SQL 可以显式控制**，没有 JPA 式的自动持久化上下文与脏检查（不过嵌套关联查询与懒加载本身依然需要自行防范 N+1）。但在真实业务工程里，纯原生 MyBatis 有三个绕不开的成本：

1. **大量单表 CRUD 样板代码**：一个 50 张表的系统，80% 的操作都是按主键查、按条件查列表/分页、单条或批量插入、按条件改状态。全手写 XML 不仅繁琐，改一个列名还要全局翻 XML，缺少编译期安全网。
2. **基础工程能力各自造轮子**：分页怎么防翻页串行、批量写入怎么切分、主键怎么生成、入参和返回结果怎么校验，每个团队都得自己封装一套，规范很难统一。
3. **AI 写原生 XML 的翻车率更高**：XML 是弱类型文本，AI 经常在 `resultMap` 里漏字段、把 `#{}` 参数名拼错、误用带 SQL 注入风险的 `${}` 字符串拼接，或者手写 `LIMIT` 忘记加稳定排序键。

## 为什么不用 MyBatis-Plus、PageHelper 等现有开源增强方案

在 MyBatis 生态里，**MyBatis-Plus（MP）**、**PageHelper** 这类开源增强方案确实帮 Java 团队省了大量开发工作，我自己也在生产环境用了好几年。

但在实际业务开发和 AI 协作里，结合常见的 **MyBatis-Plus 3.5.x** 与 **PageHelper** 用法，下面这 8 个问题光靠团队规范很难压住：

### 1. API 过于宽泛，写法过多导致风格分裂

在 MyBatis-Plus 里，仅仅为了查或改同一张表，框架同时提供了过多平行入口：

- **构造方式过多**：`BaseMapper`、`IService`、`QueryWrapper`、`LambdaQueryWrapper`、`UpdateWrapper`、`LambdaUpdateWrapper`、`ChainWrapper` 再加注解 SQL 和 XML 同时存在；
- **参数形态过多**：连条件表达都要同时支持 `Map`（如 `selectByMap` / `deleteByMap`）、实体 `Object`（如 `new QueryWrapper<>(entity)`）、硬编码字符串列名和 `Lambda` 方法引用。

同一个简单查询可以写出多种完全合法的风格，团队新人和 AI 很容易在不同文件里混用：

```java
userMapper.selectByMap(Map.of("status", 1));

QueryWrapper<User> probeWrapper = new QueryWrapper<>(probeEntity);
userMapper.selectList(probeWrapper);

QueryWrapper<User> stringWrapper = new QueryWrapper<User>().eq("status", 1);
userMapper.selectList(stringWrapper);

LambdaQueryWrapper<User> lambdaWrapper = new LambdaQueryWrapper<User>().eq(User::getStatus, 1);
userMapper.selectList(lambdaWrapper);
```

### 2. `IService` 语义不清，在 DDD 分层下尤为别扭

这是我最诟病的一个设计。我们目前在业务开发中多采用 **DDD 分层架构**：`Service → Repository → Mapper`。

在这套分层里，`Service` 代表**业务逻辑层**，`Repository` 负责领域层与持久化之间的仓储适配，而 `IService` 本质上只是对 `Mapper` 的增强封装。叫 `ExtendMapper`、`MapperPlus` 都可以，唯独不该叫 `Service`。实际落地时很容易出现两种分层错位：

- **仓储实现被迫继承 `ServiceImpl`**：为了复用批量或快捷方法，本该在下层的 `RepositoryImpl` 却要去继承 `ServiceImpl`，整个分层关系上下颠倒：

```java
public class OrderRepositoryImpl
    extends ServiceImpl<OrderMapper, Order>
    implements OrderRepository {
}
```

- **业务 `Service` 直接继承 `IService`**：底层增删改查方法直接暴露在业务层接口上，上游调用方可以绕过业务规则直接捅数据库：

```java
public interface UserService extends IService<User> {}

// 上游绕过领域规则校验，直接按条件删除记录
LambdaQueryWrapper<User> deleteWrapper = new LambdaQueryWrapper<User>()
    .eq(User::getStatus, 0);
userService.remove(deleteWrapper);
```

### 3. 隐式插件、配置开关与注解依赖过多，埋雷点太隐蔽

很多关键行为并不写在调用代码里，而是分散在拦截器插件、`application.yml` 全局开关和实体上的隐式注解里。最危险的是：**业务代码和 SQL 一行没变，底层实际执行的行为却可能悄悄变掉**，理解成本极高、埋雷点太多：

- **隐式插件暗中改写 SQL**：逻辑删除、多租户、动态表名叠加在一起，看代码看不出最终发往数据库的真实 SQL，走自定义 XML 时还可能静默绕过拦截器：

```java
// 代码表面只查了一个主键：
User user = userMapper.selectById(id);
// 实际发往数据库的 SQL 可能已被多个插件暗中改写为：
// SELECT ... FROM users_2026 WHERE id = ? AND deleted = 0 AND tenant_id = ?
```

- **`PageHelper` 式基于 `ThreadLocal` 的隐式分页暗坑**：`PageHelper.startPage(...)` 依赖 `ThreadLocal` 静默拦截当前线程的**下一条** SQL。只要调用链中间不小心多插了一句查配置或查权限的查询，分页额度就会被那句辅助 SQL 悄悄消费掉，真正要分页的业务列表反而退化成无 `LIMIT` 的全表查询；一旦中间提前 `return` 或抛异常，残留的 `ThreadLocal` 还可能串味到线程池复用的下一个无关请求：

```java
PageHelper.startPage(pageNum, pageSize);
// 中间如果不小心插了一句辅助查询，PageHelper 会把分页额度悄悄消费在这里
Config cfg = configMapper.selectByKey("order_limit");
// 真正要分页的列表查询反而退化成无 LIMIT 的全表查询
List<Order> orders = orderMapper.selectByStatus(status);
```

- **依赖 YAML 全局配置，误改或缩进错位即悄然改变行为**：诸如全局字段策略、逻辑删除字段、主键策略等藏在 `application.yml` 里，一旦合并冲突、拆分配置或缩进换行失误，代码完全不报错，行为却已经变了：

```yaml
# 缩进少两格、拆分配置漏拷或被误改，编译启动均无报错，但全库更新/删除语义已悄悄改变
mybatis-plus:
  global-config:
    db-config:
      update-strategy: not_null
      logic-delete-field: deleted
```

- **实体重新生成时漏掉隐式注解，核心机制静默失效**：把乐观锁、逻辑删除、自动填充这些关键行为绑在实体字段的隐式注解上，在真实工程里非常脆弱。平时改表加字段，大家用的代码生成工具五花八门：IDEA 里的 MyBatisX / EasyCode 插件、官方生成器、或者公司自研的建表脚手架，每个人的模板和勾选配置都可能不一样。只要有人改完表顺手重新生成并覆盖了实体类，原本挂在字段上的 `@Version`、`@TableLogic` 或 `@TableField(fill = ...)` 很容易被直接冲掉；Review 时大家通常只盯着新加的字段，很难察觉少了一个注解。更要命的是，少了这些注解**编译照样通过、启动毫无报错**，乐观锁和逻辑删除直接在线上静默消失：

```java
public class Account {
    private Long id;
    private BigDecimal balance;
    // 改表后用生成器重新覆盖实体类，原本的 @Version 被冲掉
    // 编译、启动、普通单测全绿，但线上乐观锁已经静默失效
    private Integer version;
}
```

- **逻辑删除（`@TableLogic`）配置碎片化，且容易与常规唯一索引建模冲突**：不同团队甚至不同老表对逻辑删除的标记值五花八门：有的用 `0 / 1`，有的反过来用 `1 / 0`，有的用 `true / false`，还有的用 `Y / N` 或删除时间戳。框架为了兼容只能堆出一堆全局配置项和注解属性，一旦跨项目接手、新表漏配或注解值写反，查出来的数据和实际删除状态直接颠倒。除此之外，在常见的无条件业务唯一索引（如 `UNIQUE(email)`）下，把删除改写为 `deleted = 1` 后旧记录仍留在表里，删掉后再重建同名记录就会触发唯一键冲突；虽然可以通过 PostgreSQL 部分唯一索引或 MySQL 生成列等方案绕开，但表结构和查询建模会明显复杂很多：

```sql
-- 逻辑删除后 deleted = 1 的旧记录仍在表中，再次插入相同 email 直接报 Duplicate entry
CREATE UNIQUE INDEX uk_user_email ON users (email);
```

### 4. 部分列查询依然返回完整实体，空值语义混淆

用 `select(...)` 只查部分列时，框架返回的依然是一个完整的实体对象，未查询的字段在对象里全部是 `null`。下游代码根本分不清 `user.getStatus() == null` 是“数据库里本来就是 `NULL`”还是“查询时压根没查这一列”，极易引发误判或把 `null` 写回数据库覆盖旧值：

```java
LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<User>()
    .select(User::getUserName)
    .eq(User::getId, id);
User user = userMapper.selectOne(wrapper);
if (user.getStatus() == null) {
    // 实际上是没查 status 列，却被误判为数据库值为 NULL
}
```

### 5. 整对象更新（`updateById(entity)`）语义天生模糊

直接把整个实体对象丢进去做 `UPDATE`，在工程上本来就是一种高度不透明的写法：

- **阅读与代码分析层面看不到改动范围**：调用处只有一行 `updateById(user)`，不顺着调用链一层层往上翻，根本不知道上游构造这个对象时到底给哪些字段赋了值，极易无脑把不该改的列一起覆盖：

```java
// 单看调用处，完全不知道这次 UPDATE 到底修改了数据库里的哪几个字段
userMapper.updateById(user);
```

- **对象字段为 `null` 时语义完全模糊**：`remark == null` 究竟代表“把数据库里的 `remark` 清空为 `NULL`”，还是“忽略该字段、保持原值不动”？单看代码无从判断，全靠隐藏在全局配置或字段注解里的策略，极易导致想清空清不掉或误覆盖旧值：

```java
User patch = new User();
patch.setId(id);
patch.setRemark(null); // 是“置为 NULL”，还是“不修改”？看代码根本看不出来
userMapper.updateById(patch);
```

### 6. 批量方法（`removeByIds` / `saveBatch` / `updateBatchById`）的返回值与内置事务存在隐患

`IService` 提供的批量增删改方法看起来很省事，但底层实现藏着三个高频踩坑点：

- **`removeByIds` 走 `SqlHelper.retBool(...)`，只要总影响行数 `>= 1` 即返回 `true`**：以 MyBatis-Plus 3.5.4.x 为例，底层执行 `SqlHelper.retBool(getBaseMapper().deleteBatchIds(list))`（3.5.16 等较新版本改为委托 `deleteByIds`，同样经 `SqlHelper.retBool` 判断 `>= 1`），不要求总删除行数与入参数量严格对齐。哪怕传入 100 个 ID 只删掉 1 条、其余 99 条压根不存在，返回值依然是 `true`：

```java
// 底层经 SqlHelper.retBool(...) 判断总影响行数 >= 1 即返回 true（3.5.4.x 调 deleteBatchIds，3.5.16+ 调 deleteByIds）
// 传入 100 个 ID，哪怕只删掉 1 条、其余 99 条不存在，返回值依然为 true
boolean ok = orderService.removeByIds(orderIds);
if (ok) {
    // 调用方误以为 100 条全部删除成功，99 条静默未命中完全无感知
}
```

- **`updateBatchById` 走 `SqlHelper.executeBatch`，连 `0` 行命中也会返回 `true`**：底层通过 `ExecutorType.BATCH` 批量提交，在 `flushStatements()` 之后并不核对 `BatchResult` 里的逐条受影响行数；只要入参非空且执行过程没有抛异常，方法就返回 `true`。哪怕 100 条更新里 0 条命中，调用方也完全察觉不到：

```java
// 底层走 SqlHelper.executeBatch（ExecutorType.BATCH），不校验 BatchResult 的受影响行数
// 传入 100 条订单批量更新，哪怕 0 条命中，只要没抛异常返回值依然为 true
boolean ok = orderService.updateBatchById(orders);
if (ok) {
    // 调用方误以为全部更新成功，实际漏改甚至一条未改都无感知
}
```

- **方法内部自带默认 `@Transactional` 与批处理模式，在复杂事务组合下存在风险**：在多数据源（如 `@DSTransactional`）、多事务管理器或同一事务内混用普通写入与批量写入的配置组合下，需要重点验证事务管理器匹配、批处理 flush 时机与回滚边界，避免外层与内置事务边界错位：

```java
@DSTransactional
public void syncOrders(List<Order> orders) {
    // 内部自带默认 @Transactional 与批处理执行，多数据源/自定义事务管理器下需重点验证边界
    orderService.saveBatch(orders);
    orderService.updateBatchById(orders);
}
```

### 7. `eq(condition, column, value)` 的布尔条件重载存在急求值 NPE 陷阱

为了省掉 `if` 语句，MP 给几乎所有条件方法都提供了 `eq(boolean condition, column, value)` 重载。但 Java 方法实参在进入方法前会从左到右先求值，第一个参数 `condition` 为 `false` 并不会短路后面的实参表达式，里面只要有链式取值就会直接抛 `NullPointerException`：

```java
// 看似写了 req != null 做保护，但 Java 会先执行 req.getStatus() 再调用 eq(...)
// 一旦 req == null，还没进 eq 方法就直接抛出 NullPointerException
wrapper.eq(req != null, User::getStatus, req.getStatus());
```

省了一行 `if`，却把最基础的判空变成了容易漏看急求值风险的写法，在 AI 生成代码和日常维护中都较为常见。

### 8. `likeLeft` / `likeRight` 命名反直觉，一眼看不出 `%` 在哪一侧

看到 `likeRight(User::getPhone, "138")`，第一反应总要停一下：这里的 `Right` 到底是指“`%` 拼在右边（`'138%'`）”，还是指“匹配右侧后缀（`'%138'`）”？

把通配符位置塞进“左/右”方位词里，写代码和 Review 时非常容易写反。一旦把前缀匹配误写成 `likeLeft`，SQL 变成 `LIKE '%138'`，通常无法利用普通 B-Tree 索引做该条件的前缀范围定位，编译和运行却都不会报任何错：

```java
// 单看方法名很难一眼确定 % 在哪边，写代码和 Review 时极易写反
wrapper.likeRight(User::getPhone, "138"); // 实际生成 LIKE '138%'（前缀匹配）
wrapper.likeLeft(User::getPhone, "138");  // 实际生成 LIKE '%138'（后缀匹配，通常无法走普通 B-Tree 前缀范围定位）
```

这些问题靠多写几份团队 Wiki 很难根治。只要底层框架的抽象和语义本身含糊，人和 AI 迟早都会踩进去。这就是最后决定自己重写一层窄而严格的 MyBatis 增强库的原因。
