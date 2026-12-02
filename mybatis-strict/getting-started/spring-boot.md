# Spring Boot 快速开始

本节演示如何在 **Spring Boot 3.x** 或 **Spring Boot 4.x** 项目中零配置接入 `mybatis-strict`，从空表跑通第一个 `Entity` 的新增、查回、停用、条件删除，并做一次故意触发行数断言冲突的失败实验。

## 1. 引入依赖

先导入 BOM（推荐，统一管理版本），再按当前项目的 Spring Boot 版本二选一引入对应 Starter：

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>io.github.subtrum</groupId>
      <artifactId>mybatis-strict-bom</artifactId>
      <version>0.1.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

::: code-group

```xml [Spring Boot 3.x（基线 3.5.x）]
<dependencies>
  <dependency>
    <groupId>io.github.subtrum</groupId>
    <artifactId>mybatis-strict-spring-boot3-starter</artifactId>
  </dependency>
</dependencies>
```

```xml [Spring Boot 4.x（基线 4.2.x）]
<dependencies>
  <dependency>
    <groupId>io.github.subtrum</groupId>
    <artifactId>mybatis-strict-spring-boot4-starter</artifactId>
  </dependency>
</dependencies>
```

:::

```xml
<!-- 多模块项目的独立实体模块无需引入 Starter，按需引入注解依赖即可 -->
<dependencies>
  <dependency>
    <groupId>io.github.subtrum</groupId>
    <artifactId>mybatis-strict-annotation</artifactId>
  </dependency>
  <!-- 实体上用到 @NotBlank 等 Jakarta 校验注解时再加 -->
  <dependency>
    <groupId>jakarta.validation</groupId>
    <artifactId>jakarta.validation-api</artifactId>
  </dependency>
</dependencies>
```

## 2. 零框架配置与最小表结构

`mybatis-strict` **没有任何 `mybatis-strict.*` 自定义配置项**。引入 Starter、数据库驱动并配好常规 Spring 数据源后即自动装配完成：

- 自动安装 `StrictInterceptor` 与默认轻量雪花主键生成器；
- 自动在应用启动阶段校验已注册 Mapper 对应的 `Entity`、Mapper、XML 绑定与真实数据库表结构；
- 自动将目标 MyBatis `Configuration` 上的 `returnInstanceForEmptyRow` 与 `callSettersOnNulls` 设为 `true`（用于保证 `Part` 与 `Row` 指定列查询在空列/全 `NULL` 行下的语义准确，**该设置会同时作用于同一 `Configuration` 下的手写 XML 查询**）；
- 建议在常规 MyBatis 配置中开启下划线转驼峰映射，列名不一致时直接在字段注解中用 `column` 显式覆盖即可。

以下以 MySQL 为例（需引入运行时驱动 `com.mysql:mysql-connector-j`，将 `demo_user` 替换为有权读写该表的账号并设置环境变量 `DB_PASSWORD`）：

```yaml
spring:
  datasource:
    url: jdbc:mysql://127.0.0.1:3306/demo?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC
    username: demo_user
    password: ${DB_PASSWORD}

mybatis:
  configuration:
    map-underscore-to-camel-case: true
```

与下文快速开始示例一一对应的最小建表 DDL（MySQL）：

```sql
CREATE TABLE users (
    id BIGINT NOT NULL,
    display_name VARCHAR(64) NOT NULL,
    status INT NOT NULL DEFAULT 1,
    balance DECIMAL(18, 2) NOT NULL DEFAULT 0.00,
    active TINYINT(1) NOT NULL DEFAULT 1,
    profile_json JSON NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id)
);
```

## 3. 定义 Entity 与 Mapper

定义一个标准 JavaBean 实体（推荐以 `*Entity` 命名），通过强类型 `@Db*` 注解声明表与列契约，再让 Mapper 继承 `IdMapper<E>`（本页用 `display_name` 演示 `column` 显式覆盖；后续核心用法专题使用独立的 `user_name` / `email` / `ext_json` 完整示例模型）：

```java
@DbTable("users")
public class UserEntity {
    @DbId // 固定有序 Long 主键，默认雪花算法 ID；数据库自增用 @DbId(IdStrategy.AUTO)
    private Long id;

    @DbString(value = 64, column = "display_name") // VARCHAR(64)，显式指定列名；默认 NOT NULL
    @NotBlank // 配合 Jakarta 校验：查询返回时自动校验字段值
    private String userName;

    @DbInt(dbDefault = true) // INT，默认 NOT NULL；新增传 null 走数据库 DEFAULT，更新禁止 setNull
    private Integer status;

    @DbDecimal(precision = 18, scale = 2, dbDefault = true) // DECIMAL(18, 2)，新增留空走数据库 DEFAULT
    private BigDecimal balance;

    @DbBool(dbDefault = true) // 布尔列，新增留空走数据库 DEFAULT
    private Boolean active;

    @DbJson(nullable = true) // JSON/JSONB 列，显式声明可空
    private String profileJson;

    @DbTime(readOnly = true) // 数据库生成只读时间列：新增必须为 null，更新禁止修改
    private Instant createdAt;

    // 无参构造 + 标准 getter / setter
}
```

另建 `UserMapper.java`，放在启动类所在包或子包下（如在其他包，需配合 `@MapperScan`）：

```java
@Mapper
public interface UserMapper extends IdMapper<UserEntity> {}
```

## 4. 新增并查回用户

将以下写方法放入 Spring 管理的 Service Bean 中（通过构造器注入 `UserMapper`），并从另一个 Bean 或测试类调用，确保 `@Transactional` 代理生效。所有写操作（含手写 XML 写操作）都必须在调用方已开启的事务内执行，缺事务直接抛 `TransactionException`（[`MS-R-0003`](/mybatis-strict/reference/error-codes#ms-r-0003)）。

```java
@Transactional(rollbackFor = Exception.class)
public Long createUser(String userName) {
    UserEntity user = new UserEntity();
    user.setUserName(userName);
    // 插入前 id 必须为 null（默认雪花算法在插入前自动赋值，AUTO 策略由数据库回填）
    // readOnly 列（created_at）直接省略；dbDefault = true 且值为 null 的列走 SQL DEFAULT
    userMapper.insert(user);
    return user.getId();
}

// 生成 SQL（MySQL，status / balance / active 未赋值走数据库 DEFAULT）：
// INSERT INTO `users` (`id`, `display_name`, `status`, `balance`, `active`, `profile_json`)
// VALUES (?, ?, DEFAULT, DEFAULT, DEFAULT, ?)
```

拿到返回的 `id` 后，直接通过 `UserMapper` 按主键查回记录（按主键查询直接调用 `UserMapper`；条件与指定列查询请见 [Wrapper 用法详解](/mybatis-strict/guide/query-and-projection)）：

```java
Long id = userService.createUser("alice");
// 必填单查：未命中抛 RecordNotFoundException；允许不存在时改用 selectById(id)
UserEntity saved = userMapper.selectRequiredById(id);

// 生成 SQL（MySQL）：
// SELECT `id` AS `id`, `display_name` AS `userName`, `status` AS `status`, `balance` AS `balance`,
//        `active` AS `active`, `profile_json` AS `profileJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `id` IN (?)
```

重新查回后，`saved.getActive()` 为 `true`、`saved.getStatus()` 为 `1`（由数据库 `DEFAULT` 填充）。

## 5. 停用用户

框架内置 Mapper / Wrapper 的条件更新必须在调用方开启的事务内执行，并显式声明预期影响行数；实际行数不符时直接抛 `UnexpectedRowCountException`（[`MS-R-0002`](/mybatis-strict/reference/error-codes#ms-r-0002)），不要在事务内吞掉异常，让外层事务正常回滚即可（手写 XML 边界见 [Wrapper 与手写 XML 的防护边界](/mybatis-strict/guide/xml-and-pagination#guards)）。

```java
@Transactional(rollbackFor = Exception.class)
public void deactivateUser(Long id) {
    // 将上一步新增的启用用户停用；实际影响行数 != 1 抛 UnexpectedRowCountException
    ExpectedUpdate<UserEntity> updateOne = Wrapper.ofUpdate(UserEntity.class)
        .set(UserEntity::getStatus, 0)
        .set(UserEntity::getActive, false)
        .eq(UserEntity::getId, id)
        .eq(UserEntity::getActive, true)
        .expectOne();
    userMapper.updateBy(updateOne);
}

// 生成 SQL（MySQL）：
// UPDATE `users` SET `status` = ?, `active` = ? WHERE `id` = ? AND `active` = ?
```

调用 `userService.deactivateUser(id)` 后再次查回，`active` 为 `false`、`status` 为 `0`。

## 6. 按条件删除已停用用户

`mybatis-strict` 刻意**不提供无主键的通用 `DeleteWrapper`**，避免条件误拼导致的批量误删。框架内置删除必须指定主键（分区表还须传入分区键）；若删除取决于业务状态或归属校验，请将该条件写入 `DeleteCondition<E>`，由同一条 `DELETE` 原子检查；`.keyOnly()` 只限定键范围，不校验业务状态。

接上一步停用后的 `id`，执行带 `active = false` 前置条件的原子删除：

```java
@Transactional(rollbackFor = Exception.class)
public void removeInactiveUser(Long userId) {
    // 主键 + 状态前置条件原子删除；并发下记录已被先删或状态已改回 active=true 均返回 0 行
    // 抛出 UnexpectedRowCountException，由外层事务边界回滚
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getActive, false)
        .build();
    userMapper.deleteById(userId, condition);
}

// 生成 SQL（MySQL）：
// DELETE FROM `users` WHERE `id` IN (?) AND `active` = ?
```

调用 `userService.removeInactiveUser(id)` 后，再执行 `userMapper.selectById(id)` 将返回 `null`。

如果业务确实只需要按主键删除、不需要额外状态条件，显式传入 `Wrapper.ofDelete(UserEntity.class).keyOnly()` 即可（完整示例、批量删除与边界规则见 [写入、更新与删除](/mybatis-strict/guide/write-update-delete)）。

## 7. 可选实验：跳过停用直接删除

在没有外层事务的测试里再新建一个启用用户，跳过 `deactivateUser` 直接调用 `removeInactiveUser`，验证框架如何拦截不符合前置条件的删除：

```java
Long activeId = userService.createUser("bob");
RuntimeException error = assertThrows(RuntimeException.class,
    () -> userService.removeInactiveUser(activeId));
UnexpectedRowCountException cause = StrictExceptions.find(error, UnexpectedRowCountException.class);
assertNotNull(cause);
assertEquals("MS-R-0002", StrictExceptions.errorCode(error));
assertEquals(1, cause.getExpectedRows());
assertEquals(0, cause.getActualRows());
assertTrue(userMapper.selectRequiredById(activeId).getActive());
```

外层异常包装机制见 [外层异常包装与错误码捕获](/mybatis-strict/reference/error-codes#causes)。此时异常错误码为 [`MS-R-0002`](/mybatis-strict/reference/error-codes#ms-r-0002)，目标记录仍然保持启用状态，未被误删。

## 完整示例工程

如果不想从零搭建，可以直接运行主仓库自带的 Spring Boot 4 示例模块 [mybatis-strict-sample](https://github.com/subtrum/mybatis-strict/tree/main/mybatis-strict-sample)（需 JDK 17+ 与 Maven 3.9+）：

1. 在目标库中执行 `mybatis-strict-sample/src/main/resources/schema-mysql.sql`（或 `schema-postgresql.sql`）初始化 `strict_user` 与 `strict_order` 表。
2. 在仓库根目录打包示例模块及其依赖：

```sh
mvn -pl mybatis-strict-sample -am package -DskipTests
```

3. 通过环境变量传入数据库连接并启动生成的可执行 JAR（按实际生成的 JAR 文件名替换版本号）：

```sh
STRICT_JDBC_URL='jdbc:mysql://127.0.0.1:3306/demo?useSSL=false&allowPublicKeyRetrieval=true' \
STRICT_JDBC_USER='demo_user' \
STRICT_JDBC_PASSWORD='your_password' \
java -jar mybatis-strict-sample/target/mybatis-strict-sample-0.1.0-SNAPSHOT.jar
```

`SampleApplication` 会在事务内依次演示新增、`Part<E>` 部分列查询、`Wrapper` 分页、XML 自动分页、条件更新与条件删除，控制台输出 `Part name:`、`Wrapper page:` 与 `XML page:`，并在结束时通过 `tx.setRollbackOnly()` 自动回滚，不留测试脏数据。

## 核心用法参考

- [实体与对象注解](/mybatis-strict/guide/entity-annotations)：掌握 9 个强类型列注解、默认值、只读列与 Jakarta 校验规则。
- [Wrapper 用法详解](/mybatis-strict/guide/query-and-projection)：查看 Select / Update / Delete 状态机、指定列查询（`Row` / `Part<E>`）与分页。
- [写入、更新与删除](/mybatis-strict/guide/write-update-delete)：了解批量写入、切片（`*Split`）、`keyOnly()` 与事务回滚原则。
- [自定义 XML 与分页](/mybatis-strict/guide/xml-and-pagination)：了解多表联查、XML 自动分页及手写 XML 的防护边界。
