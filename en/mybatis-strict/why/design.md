# What I Wanted to Build

Before I wrote a single line of code, my goal was clear: build a narrow, strict extension layer on top of MyBatis that keeps the transparency of raw SQL, channels the 80% of repetitive single-table operations through strongly typed APIs, and leaves the remaining 20% of complex joins and aggregations cleanly in XML.

The blueprint breaks down into three parts: **my core goals**, **hard red lines I refuse to cross**, and **staying narrow and focused**.

## 1. Core Goals

- **One canonical style, zero hidden magic**: Strip away `Map` criteria, entity probes, raw string column names, and parallel fluent APIs so every single-table operation has exactly one standard form. No interceptors quietly rewriting business SQL, no `ThreadLocal` hidden state, and no logical-delete, multi-tenant, or dynamic-table rules buried in YAML flags or entity annotations. What you write in Java is the exact SQL semantics sent to the database.
- **Enhance persistence only—stay out of the business layer**: Respect DDD boundaries. No misplaced service-layer base classes; enhancements stay squarely in the `Mapper` layer. Nor does the framework wrap transactions behind your back—transaction control belongs 100% to the caller.
- **Shift DMS-style SQL governance into code**: Modeled on SQL review platforms like **Alibaba Cloud DMS**, shift data-layer risks that used to surface only during manual review, release approval, or production incidents into compile-time, startup-time, and runtime checks.
- **First-class OceanBase partitioned tables and AI collaboration**: Our team runs fully on OceanBase, where partitioned table primary keys must include the partition key, so partitioned tables were a first-class design target from day one. At the same time, encoding schema constraints directly in strongly typed source code gives humans, IDEs, and AI assistants a single source of truth—less guessing, fewer bugs.

## 2. Hard Red Lines

Deciding what popular features *not* to build mattered just as much as deciding what to include:

- **No Java DSL for multi-table `JOIN`s**: Several community frameworks (such as MyBatis-Plus-Join or MyBatis-Flex) let you chain multi-table joins in Java. Packing table aliases, compound `ON` clauses, and projected columns into nested Java lambdas produces code that is painful to mentally decompile—making code review and ongoing maintenance miserable. So DBAs and engineers can read join logic at a glance, multi-table `JOIN`s always stay in XML:

```java
// Deliberately rejected: chaining multi-table JOINs in a Java DSL tangles aliases, ON clauses, and columns
new MPJLambdaWrapper<Order>()
    .select(Order::getId, Order::getAmount)
    .selectAs(User::getName, OrderView::getUserName)
    .leftJoin(User.class, User::getId, Order::getUserId)
    .leftJoin(Merchant.class, on -> on
        .eq(Merchant::getId, Order::getMerchantId)
        .eq(Merchant::getStatus, 1))
    .eq(Order::getStatus, 2);
```

- **No logical deletes, multi-tenant SQL rewrites, `PageHelper`-style pagination, or dynamic datasource switching**: All of these rely on interceptors or `ThreadLocal` mutating SQL under the hood—a breeding ground for subtle bugs (and logical deletes clash with standard unique indexes). Pass pagination parameters explicitly; wire multiple databases as separate datasources. Everything stays visible.
- **No batch modes that swallow affected row counts**: Any execution mode that cannot reliably report exact per-statement affected row counts (such as `ExecutorType.BATCH`) contradicts strict row-count verification and is disabled outright.
- **No external dialect SPI, and no switch to disable startup validation**: Dialects are deeply coupled to metadata reconciliation and belong inside the framework so behavior stays deterministic. As for why there's no flag to turn off startup validation, Spring Boot's circular-reference switch (`spring.main.allow-circular-references=true`) is the classic cautionary tale: the moment someone flips it on to hit a deadline, nobody ever goes back to untangle the cycle and turn it off again. Safety checks are no different—leave an escape hatch, and the guardrail quickly becomes decorative.

## Staying Narrow and Focused

`mybatis-strict` isn't for everyone.

It was never designed to accommodate every personal coding preference or to become a universal framework for every database and platform. I'd rather have adopters adapt to a tight set of guardrails than bloat the framework with escape hatches and knobs to please everyone.

I'm completely fine with this being a **narrow, sharply focused** tool. If it serves teams that share the same distaste for codebase rot and gladly trade unrestricted flexibility for long-term predictability, it's done its job.
