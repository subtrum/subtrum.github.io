# 遇到了什么问题？

团队全面用上 AI 写代码之后，日常写 CRUD 确实快了不少，但副作用也很快冒出来了。

我平时做 Code Review 有点代码洁癖。看到同一个仓库里的持久层长出五花八门的写法、满屏多余的判空兜底、随手拉全表、写操作不看影响行数，实在忍不了。代码不能只停留在“能跑”，不及时收口，项目很快就会腐化，最后连人都看不下去。

## 案例 1：风格分裂，AI 输出跟着上下文跑偏

多人协作、应用一多，大家的编码习惯本来就不统一。用上 AI 之后，每个人的会话记忆、Prompt、Skill，加上这次需求碰巧关联到的参考文件，都会直接左右模型输出的写法。

于是同一个服务里，很快就会混着好几种风格：

```java
// 写法 A：参考了老接口，写了 @Select 注解 SQL
@Select("SELECT * FROM users WHERE status = #{status} LIMIT 1")
User findLatest(Integer status);

// 写法 B：另一个需求里，写了硬编码字符串 + last 拼接
QueryWrapper<User> queryWrapper = new QueryWrapper<User>()
    .eq("status", 1)
    .last("LIMIT 200");
userMapper.selectList(queryWrapper);

// 写法 C：换了个人和上下文，又用起了 LambdaQueryChainWrapper
new LambdaQueryChainWrapper<>(userMapper).eq(User::getUserName, name).one();
```

单看每一段都能跑。但混在同一个仓库里，下次新需求再把这些文件喂给 AI，风格分裂只会越滚越大。

## 案例 2：高危查询与盲目写操作，单测全绿、线上出事

框架不拦着边界，AI 就很容易写出“3 条测试数据全过，上线数据一大就出事故”的代码：

```java
// 1. 无上限拉全表
List<User> all = userMapper.selectList(null);

// 2. 动态条件为空时直接清表
LambdaQueryWrapper<Order> wrapper = new LambdaQueryWrapper<>();
if (tenantId != null) {
    wrapper.eq(Order::getTenantId, tenantId);
}
orderMapper.delete(wrapper);

// 3. 写操作忽略返回值，并发下更新 0 行却静默成功
LambdaUpdateWrapper<User> updateWrapper = new LambdaUpdateWrapper<User>()
    .set(User::getStatus, 2)
    .eq(User::getId, id)
    .eq(User::getStatus, 1);
userMapper.update(null, updateWrapper);
```

## 案例 3：AI 读不到数据库约定，堆满防御性兜底代码

普通实体类里只看得到字段名，看不到哪些列是 `NOT NULL`、长度精度是多少、哪些列有数据库 `DEFAULT` 或只读属性。像 **Codex** 这类编码助手，读不到表结构契约，只能按“每个字段都可能为 `null`”的最坏情况来写，结果给每个判断和返回值映射都堆满 `defaultString` 和 `if-else`：

```java
// 实际上表结构里 user_name / status / balance 全部是 NOT NULL，但 AI 根本不知道
UserVO vo = new UserVO();
vo.setUserName(StringUtils.defaultString(user.getUserName(), ""));
if (user.getStatus() != null) {
    vo.setStatus(user.getStatus());
} else {
    vo.setStatus(0);
}
if (user.getBalance() != null) {
    vo.setBalance(user.getBalance());
} else {
    vo.setBalance(BigDecimal.ZERO);
}
```

再加上 `select(User::getUserName)` 只查部分列时返回的还是完整 `User` 对象，下游分不清 `status == null` 是数据库真为空还是压根没查这列，只能继续到处加判空。久而久之，真正的业务逻辑全被无意义的兜底代码埋住了。

## 背后的三个原因

问题不全在 AI，根源是现有持久层框架给的自由度太大、契约太隐式：

1. **同一件事有太多合法写法**：给人 5 种写法团队就已经容易分裂；给 AI 5 种写法，模型必然跟着不同人的记忆、上下文和参考文件来回摇摆。
2. **库表契约不在源码里**：表结构只在建表 SQL 和远程数据库里，Java 代码不表达非空、列宽、精度和默认值，AI 只能靠满屏 `defaultString` 和 `if-else` 盲猜兜底。
3. **高危操作缺少硬护栏**：框架允许无条件删、改、全表查，允许忽略影响行数，也允许返回字段不全的实体，错误在编译期和启动期全都不报错，只能留到线上爆。
