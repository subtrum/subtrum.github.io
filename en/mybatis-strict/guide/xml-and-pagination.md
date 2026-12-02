# Custom XML & Pagination

`mybatis-strict` channels the 80% of repetitive single-table operations through strongly typed `Wrapper` and `Mapper` APIs, while leaving complex joins, aggregations, subqueries, `OR` branches, and database-specific functions cleanly in standard XML—and banning `@Select` / `@Update` / `@Insert` / `@Delete` SQL annotations outright. Both regular and partitioned Mappers can declare custom XML methods.

## Guardrail Boundaries: `Wrapper` vs. Hand-Written XML {#guards}

| Guardrail | Built-in Mapper / Wrapper | Hand-Written XML |
|---|---|---|
| Active write transaction & no `BATCH` | Enforced | Enforced (based on `insert`/`update`/`delete` or `affectData="true"`) |
| Exact affected row-count assertion | Enforced (returns `void`) | Caller checks return value |
| Mandatory partition-key predicate | Enforced | Caller controls SQL predicates |
| Query row-count ceiling | Enforced (`list <= 2000`, `page <= 200`) | Auto-paging caps `pageSize <= 200`; caller controls all other queries |
| Returned-row Entity Jakarta validation | Enforced | Caller validates returned rows |

## Custom XML Method Contract

- Only abstract methods are allowed; method overloading and overriding built-in framework methods are forbidden.
- Parameters support `@NotNull`, `@NotEmpty`, `@Size`, `@Min`, `@Max`, and single-generic collection element constraints (e.g., `Set<@NotNull Long>`), automatically validated at the Mapper boundary (see [Runtime Execution Pipeline & Guardrails](/en/mybatis-strict/architecture/runtime-execution#caching) for caching details).
- Parameter names starting with `_` are reserved by the framework; currently the only public one is `@Param("_page") Paging` for XML auto-pagination.

## XML Auto-Pagination

Declare a custom method returning `Page<R>` with `@Param("_page") Paging paging`, and your XML only needs the main query and `ORDER BY`—no hand-written `COUNT(*)` or `LIMIT / OFFSET`:

```java
public interface OrderMapper extends PartitionMapper<OrderEntity, Long> {

    Page<OrderSummaryRow> selectUserOrderPage(
        @Param("tenantId") @NotNull Long tenantId,
        @Param("minAmount") @NotNull BigDecimal minAmount,
        @Param("_page") @NotNull Paging paging
    );
}
```

Corresponding XML:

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

At runtime, the framework wraps the original query in `SELECT COUNT(*) FROM (...) strict_count` to preserve joins, `DISTINCT`, and `GROUP BY` semantics, then appends dialect-specific pagination clauses. **The framework never guesses primary keys or injects `ORDER BY` into XML**—ordering is 100% under your XML's control.

If you need custom count SQL (for example, on heavy reporting queries), change the return type to `List<R>` with a regular `Paging` parameter and write your own `LIMIT / OFFSET` and count queries.

## Hand-Written XML Writes & Row-Count Checks

Hand-written XML writes are still protected by the transaction guard (throws [`MS-R-0003`](/en/mybatis-strict/reference/error-codes#ms-r-0003) if no caller-managed transaction is active) and the `ExecutorType.BATCH` ban, but the framework leaves the return type and row-count check to the caller.

Example custom conditional update on `UserMapper`:

```java
int disableIfEnabled(@Param("id") @NotNull Long id);
```

Corresponding XML:

```xml
<update id="disableIfEnabled">
    UPDATE users
    SET status = 0
    WHERE id = #{id}
      AND status = 1
</update>
```

After running inside an active transaction, explicitly check the returned row count: if your business logic expects exactly 1 row, throw an exception when `rows != 1` so the outer transaction rolls back rather than treating 0 rows as success. For SQL statements that mutate data while returning a result set (such as PostgreSQL `INSERT ... RETURNING`), mark the XML element with `affectData="true"` per MyBatis convention so the transaction guard recognizes it as a write (see [Transaction Boundaries & Rollback Rules](/en/mybatis-strict/guide/write-update-delete#transaction-boundaries)).
