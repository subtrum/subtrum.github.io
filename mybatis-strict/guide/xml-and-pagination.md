# 自定义 XML 与分页

`mybatis-strict` 将 80% 的单表高频操作收口在强类型 `Wrapper` 与 `Mapper` 上，把复杂联表、聚合统计、子查询、`OR` 分支与数据库特有函数干干净净留给原生 XML，并彻底禁用 `@Select` / `@Update` / `@Insert` / `@Delete` 等 SQL 注解。普通表和分区表均可在 Mapper 接口中声明自定义 XML 方法。

## Wrapper 与手写 XML 的防护边界 {#guards}

| 防护项 | 框架 Mapper / Wrapper | 手写 XML |
|---|---|---|
| 写事务强制检查与禁止 `BATCH` | 强制 | 强制（依据 `insert`/`update`/`delete` 或 `affectData="true"`） |
| 精确影响行数断言 | 强制（返回 `void`） | 由业务自行判断返回值 |
| 分区键条件强制 | 强制 | 由业务 SQL 自行负责 |
| 查询行数上限 | 强制（`list <= 2000`、`page <= 200`） | 自动分页限 `pageSize <= 200`，其余由业务控制 |
| 返回行 Entity Jakarta 约束校验 | 强制 | 由业务自行负责 |

## 自定义 XML 方法的接口约束

- 只允许声明抽象方法，禁止重载方法名，禁止覆盖框架内置方法名；
- 参数上支持声明 `@NotNull`、`@NotEmpty`、`@Size`、`@Min`、`@Max` 及单泛型集合元素约束（如 `Set<@NotNull Long>`），框架在入口自动校验声明的参数约束（缓存与热路径机制见 [运行期执行链路与护栏](/mybatis-strict/architecture/runtime-execution#caching)）；
- 以下划线 `_` 开头的参数名为框架保留，目前唯一公开的是自动分页参数 `@Param("_page") Paging`。

## XML 自动分页

只要自定义方法返回 `Page<R>` 且声明 `@Param("_page") Paging paging`，XML 里只需写主查询和 `ORDER BY`，不需要手写 `COUNT(*)` 和 `LIMIT / OFFSET`：

```java
public interface OrderMapper extends PartitionMapper<OrderEntity, Long> {

    Page<OrderSummaryRow> selectUserOrderPage(
        @Param("tenantId") @NotNull Long tenantId,
        @Param("minAmount") @NotNull BigDecimal minAmount,
        @Param("_page") @NotNull Paging paging
    );
}
```

对应的 XML：

```xml
<select id="selectUserOrderPage" resultType="com.example.row.OrderSummaryRow">
    SELECT o.id, o.amount, u.user_name
    FROM orders o
    JOIN users u ON u.id = o.user_id
    WHERE o.tenant_id = #{tenantId}
      AND o.amount &gt;= #{minAmount}
    ORDER BY o.id DESC
</select>
```

自动分页执行时，框架把原查询包装为 `SELECT COUNT(*) FROM (...) strict_count` 保留联表、去重与分组语义，再按方言拼接分页片段；**框架不猜测主键，也不替 XML 补排序**，排序完全由业务 XML 显式控制。

如果不想走自动分页（例如复杂报表需要定制单独的 count SQL），把方法返回值改为 `List<R>` 并传入普通名称的 `Paging` 参数，由业务手写 `LIMIT / OFFSET` 和 `count` 即可。

## XML 写入与影响行数判断

手写 XML 写操作同样受事务守卫（缺事务抛 [`MS-R-0003`](/mybatis-strict/reference/error-codes#ms-r-0003)）与禁止 `ExecutorType.BATCH` 约束，但框架不接管其返回值，影响行数由业务自行判断。

以在普通表 `UserMapper` 中声明一个自定义条件更新为例：

```java
int disableIfEnabled(@Param("id") @NotNull Long id);
```

对应的 XML：

```xml
<update id="disableIfEnabled">
    UPDATE users
    SET status = 0
    WHERE id = #{id}
      AND status = 1
</update>
```

调用方在已开启的事务内执行后，应显式检查返回行数：如果业务要求恰好更新 1 行，则在 `rows != 1` 时抛出异常让外层事务回滚，不要把 0 行静默当作成功。对于会修改数据且返回结果集的 SQL（如 PostgreSQL `INSERT ... RETURNING`），请按 MyBatis 约定在 XML 节点上标注 `affectData="true"`，以便事务守卫准确识别（详见 [事务边界与回滚原则](/mybatis-strict/guide/write-update-delete#事务边界与回滚原则)）。
