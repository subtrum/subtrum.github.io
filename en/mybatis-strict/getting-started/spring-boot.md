# Spring Boot Quick Start

This guide walks through a zero-configuration setup of `mybatis-strict` on **Spring Boot 3.x** or **Spring Boot 4.x**—from an empty table through inserting, reading back, deactivating, and conditionally deleting your first `Entity`, plus a deliberate failure test that triggers a row-count assertion mismatch.

## 1. Add Dependencies

Import the BOM (recommended to keep versions aligned), then add the Starter matching your Spring Boot major version:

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

```xml [Spring Boot 3.x (baseline 3.5.x)]
<dependencies>
  <dependency>
    <groupId>io.github.subtrum</groupId>
    <artifactId>mybatis-strict-spring-boot3-starter</artifactId>
  </dependency>
</dependencies>
```

```xml [Spring Boot 4.x (baseline 4.2.x)]
<dependencies>
  <dependency>
    <groupId>io.github.subtrum</groupId>
    <artifactId>mybatis-strict-spring-boot4-starter</artifactId>
  </dependency>
</dependencies>
```

:::

```xml
<!-- In multi-module repos, pure entity/model modules only need the annotations artifact -->
<dependencies>
  <dependency>
    <groupId>io.github.subtrum</groupId>
    <artifactId>mybatis-strict-annotation</artifactId>
  </dependency>
  <!-- Add only if your entities use Jakarta constraints like @NotBlank -->
  <dependency>
    <groupId>jakarta.validation</groupId>
    <artifactId>jakarta.validation-api</artifactId>
  </dependency>
</dependencies>
```

## 2. Zero Framework Configuration & Minimal Table

`mybatis-strict` exposes **zero `mybatis-strict.*` configuration properties**. Once the Starter, JDBC driver, and standard Spring datasource are configured, auto-configuration handles everything:

- Registers `StrictInterceptor` and the default lightweight Snowflake `IdGenerator`.
- Validates every registered Mapper's `Entity` contract, Mapper interface, XML bindings, and live database schema at startup.
- Enables `returnInstanceForEmptyRow` and `callSettersOnNulls` on the target MyBatis `Configuration` (ensuring accurate null semantics for `Part` and `Row` projections; **this also applies to hand-written XML queries sharing the same `Configuration`**).
- Standard MyBatis snake_case-to-camelCase mapping is recommended; override individual column names with `column` on `@Db*` annotations when needed.

Example MySQL setup (requires `com.mysql:mysql-connector-j` at runtime; replace `demo_user` with a user who has read/write access and set `DB_PASSWORD`):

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

Minimal MySQL DDL matching the examples below:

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

## 3. Define the Entity and Mapper

Define a standard JavaBean entity (recommended `*Entity` suffix) using typed `@Db*` annotations, then extend `IdMapper<E>`. (This quick start uses `display_name` to illustrate explicit `column` overrides; the Core Usage guides use a separate `user_name` / `email` / `ext_json` model.)

```java
@DbTable("users")
public class UserEntity {
    @DbId // Ordered Long PK; Snowflake by default, or @DbId(IdStrategy.AUTO) for DB auto-increment
    private Long id;

    @DbString(value = 64, column = "display_name") // VARCHAR(64), explicit column name, NOT NULL by default
    @NotBlank // Jakarta constraint: automatically validated on returned rows
    private String userName;

    @DbInt(dbDefault = true) // INT, NOT NULL; null on insert emits SQL DEFAULT, setNull forbidden on update
    private Integer status;

    @DbDecimal(precision = 18, scale = 2, dbDefault = true) // DECIMAL(18, 2), null on insert uses DB DEFAULT
    private BigDecimal balance;

    @DbBool(dbDefault = true) // Boolean column, null on insert uses DB DEFAULT
    private Boolean active;

    @DbJson(nullable = true) // JSON/JSONB column, explicitly nullable
    private String profileJson;

    @DbTime(readOnly = true) // DB-managed read-only timestamp: must be null on insert, forbidden on update
    private Instant createdAt;

    // No-arg constructor + standard getters / setters
}
```

Create `UserMapper.java` in your application's root package or sub-package (or point `@MapperScan` to it):

```java
@Mapper
public interface UserMapper extends IdMapper<UserEntity> {}
```

## 4. Insert and Read Back

Place the write methods below in a Spring-managed Service bean (injecting `UserMapper` via constructor) and invoke them from another bean or test so the `@Transactional` proxy takes effect. Every write—including hand-written XML writes—must run inside an active caller-managed transaction, or `TransactionException` ([`MS-R-0003`](/en/mybatis-strict/reference/error-codes#ms-r-0003)) is thrown.

```java
@Transactional(rollbackFor = Exception.class)
public Long createUser(String userName) {
    UserEntity user = new UserEntity();
    user.setUserName(userName);
    // id must be null before insert (Snowflake assigns it pre-insert; AUTO populates it post-insert)
    // readOnly columns (created_at) are omitted; dbDefault = true columns with null emit SQL DEFAULT
    userMapper.insert(user);
    return user.getId();
}

// Generated SQL (MySQL; status / balance / active are null and fall back to DB DEFAULT):
// INSERT INTO `users` (`id`, `display_name`, `status`, `balance`, `active`, `profile_json`)
// VALUES (?, ?, DEFAULT, DEFAULT, DEFAULT, ?)
```

Read the inserted record back by primary key via `UserMapper` (for conditional queries and projections, see [Wrapper API & Projections](/en/mybatis-strict/guide/query-and-projection)):

```java
Long id = userService.createUser("alice");
// Required single-row lookup: throws RecordNotFoundException if missing; use selectById(id) if nullable
UserEntity saved = userMapper.selectRequiredById(id);

// Generated SQL (MySQL):
// SELECT `id` AS `id`, `display_name` AS `userName`, `status` AS `status`, `balance` AS `balance`,
//        `active` AS `active`, `profile_json` AS `profileJson`, `created_at` AS `createdAt`
// FROM `users` WHERE `id` IN (?)
```

On read-back, `saved.getActive()` is `true` and `saved.getStatus()` is `1`, populated by the database `DEFAULT`s.

## 5. Deactivate the User

Built-in Mapper/Wrapper conditional updates must run inside a caller-managed transaction and explicitly declare the expected affected row count. On mismatch, the framework throws `UnexpectedRowCountException` ([`MS-R-0002`](/en/mybatis-strict/reference/error-codes#ms-r-0002))—let it propagate so the outer transaction rolls back cleanly (for hand-written XML boundaries, see [Custom XML & Pagination](/en/mybatis-strict/guide/xml-and-pagination#guards)).

```java
@Transactional(rollbackFor = Exception.class)
public void deactivateUser(Long id) {
    // Deactivate the user created above; throws UnexpectedRowCountException if affected rows != 1
    ExpectedUpdate<UserEntity> updateOne = Wrapper.ofUpdate(UserEntity.class)
        .set(UserEntity::getStatus, 0)
        .set(UserEntity::getActive, false)
        .eq(UserEntity::getId, id)
        .eq(UserEntity::getActive, true)
        .expectOne();
    userMapper.updateBy(updateOne);
}

// Generated SQL (MySQL):
// UPDATE `users` SET `status` = ?, `active` = ? WHERE `id` = ? AND `active` = ?
```

After calling `userService.deactivateUser(id)`, reading the row back confirms `active` is `false` and `status` is `0`.

## 6. Conditionally Delete the Deactivated User

`mybatis-strict` intentionally **omits a keyless `DeleteWrapper`** to prevent accidental mass deletes from a mistyped predicate. Built-in deletes always require primary keys (plus the partition key on partitioned tables). When deletion depends on business state or ownership, put that check into `DeleteCondition<E>` so the same `DELETE` statement enforces it atomically; `.keyOnly()` scopes by key alone without checking business state.

Delete the deactivated user using an `active = false` precondition:

```java
@Transactional(rollbackFor = Exception.class)
public void removeInactiveUser(Long userId) {
    // Atomic PK + precondition delete: if another request deleted it or re-activated it, 0 rows match
    // Throws UnexpectedRowCountException so the outer transaction rolls back
    DeleteCondition<UserEntity> condition = Wrapper.ofDelete(UserEntity.class)
        .eq(UserEntity::getActive, false)
        .build();
    userMapper.deleteById(userId, condition);
}

// Generated SQL (MySQL):
// DELETE FROM `users` WHERE `id` IN (?) AND `active` = ?
```

After calling `userService.removeInactiveUser(id)`, `userMapper.selectById(id)` returns `null`.

If your business logic genuinely only needs a primary-key delete with no extra state precondition, pass `Wrapper.ofDelete(UserEntity.class).keyOnly()` explicitly (for full examples, batch deletes, and rules, see [Inserts, Updates & Deletes](/en/mybatis-strict/guide/write-update-delete)).

## 7. Optional Experiment: Skip Deactivation and Delete Directly

In a test with no outer transaction, create another active user and call `removeInactiveUser` directly without deactivating first to see the precondition guardrail in action:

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

See [Exception Wrapping & Error Code Extraction](/en/mybatis-strict/reference/error-codes#causes) for how outer exceptions wrap semantic causes. Here the error code is [`MS-R-0002`](/en/mybatis-strict/reference/error-codes#ms-r-0002), and the active user remains untouched.

## Runnable Sample Project

If you prefer running a complete setup right away, use the repository's Spring Boot 4 sample module [mybatis-strict-sample](https://github.com/subtrum/mybatis-strict/tree/main/mybatis-strict-sample) (requires JDK 17+ and Maven 3.9+):

1. Initialize `strict_user` and `strict_order` using `mybatis-strict-sample/src/main/resources/schema-mysql.sql` (or `schema-postgresql.sql`).
2. Build the sample module and its dependencies from the repository root:

```sh
mvn -pl mybatis-strict-sample -am package -DskipTests
```

3. Pass the JDBC environment variables to the Java process and run the generated executable JAR (replace the version suffix with your actual JAR filename):

```sh
STRICT_JDBC_URL='jdbc:mysql://127.0.0.1:3306/demo?useSSL=false&allowPublicKeyRetrieval=true' \
STRICT_JDBC_USER='demo_user' \
STRICT_JDBC_PASSWORD='your_password' \
java -jar mybatis-strict-sample/target/mybatis-strict-sample-0.1.0-SNAPSHOT.jar
```

`SampleApplication` runs an insert, a `Part<E>` partial projection, a `Wrapper` page query, an XML auto-paged query, a conditional update, and a conditional delete inside one transaction—printing `Part name:`, `Wrapper page:`, and `XML page:` before calling `tx.setRollbackOnly()` so no sample rows remain in your database.

## Core Usage Guides

- [Entities & Column Annotations](/en/mybatis-strict/guide/entity-annotations): Covers the 9 typed column annotations, defaults, read-only columns, and Jakarta validation rules.
- [Wrapper API & Projections](/en/mybatis-strict/guide/query-and-projection): Explore the Select / Update / Delete state machines, `Row` / `Part<E>` projections, and pagination.
- [Inserts, Updates & Deletes](/en/mybatis-strict/guide/write-update-delete): Learn batch writes, `*Split` chunking, `.keyOnly()`, and transaction rollback rules.
- [Custom XML & Pagination](/en/mybatis-strict/guide/xml-and-pagination): See multi-table joins, XML auto-pagination, and hand-written XML guardrails.
