# What Problems Did We Hit?

Once our team went all-in on AI coding assistants, churning out everyday CRUD got noticeably faster, and the side effects showed up just as fast.

I'm a bit of a neat freak in code review. Watching a single repository's persistence layer sprout five incompatible query styles, walls of defensive null-fallback boilerplate, unbounded table scans, and writes that ignore affected row counts was more than I could stand. "It runs" isn't a bar. Without tight guardrails, a codebase rots fast—until even humans can't stand reading it.

## Case 1: Style Drift Driven by Session Context

With multiple engineers across multiple services, coding habits already vary. Add AI assistants into the mix, and every developer's chat memory, prompts, Skills, and whichever reference files happen to land in context directly shape the generated code.

Before long, a single service mixes completely different idioms:

```java
// Style A: copied from an old endpoint using @Select annotation SQL
@Select("SELECT * FROM users WHERE status = #{status} LIMIT 1")
User findLatest(Integer status);

// Style B: another ticket used raw string column names + .last()
QueryWrapper<User> queryWrapper = new QueryWrapper<User>()
    .eq("status", 1)
    .last("LIMIT 200");
userMapper.selectList(queryWrapper);

// Style C: a different session pulled in LambdaQueryChainWrapper
new LambdaQueryChainWrapper<>(userMapper).eq(User::getUserName, name).one();
```

Each snippet works on its own. Together in one repo, the next time those files are fed back to an AI assistant as context, the style fragmentation compounds.

## Case 2: High-Risk Queries and Blind Writes Passing Unit Tests, Failing in Production

When a framework leaves the guardrails off, AI happily writes code that passes with three rows in a unit test and blows up under production volume:

```java
// 1. Unbounded full-table scan
List<User> all = userMapper.selectList(null);

// 2. Empty dynamic filter silently wipes the entire table
LambdaQueryWrapper<Order> wrapper = new LambdaQueryWrapper<>();
if (tenantId != null) {
    wrapper.eq(Order::getTenantId, tenantId);
}
orderMapper.delete(wrapper);

// 3. Ignored write return value: concurrent 0-row update silently succeeds
LambdaUpdateWrapper<User> updateWrapper = new LambdaUpdateWrapper<User>()
    .set(User::getStatus, 2)
    .eq(User::getId, id)
    .eq(User::getStatus, 1);
userMapper.update(null, updateWrapper);
```

## Case 3: Schema Contracts Hidden from AI, Spawning Walls of Defensive Clutter

Plain entity classes only show field names—not which columns are `NOT NULL`, how wide they are, what their precision is, or which ones are database-defaulted or read-only. Unable to read the schema contract, assistants like **Codex** assume the worst case ("every field might be `null`") and bury every mapping in `defaultString` and `if-else` fallbacks:

```java
// In reality, user_name, status, and balance are all NOT NULL—but the AI has no way to know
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

On top of that, selecting partial columns with `select(User::getUserName)` still returns a full `User` entity, so downstream code can't tell whether `status == null` means "the database value is `NULL`" or "the column was never selected"—triggering yet another round of defensive null checks until real business logic disappears underneath the noise.

## Three Root Causes

AI isn't the whole story. The deeper issue is that existing persistence frameworks offer too much freedom and too many implicit contracts:

1. **Too many legal ways to write the same thing**: Give humans five idioms and a team already drifts; give AI five idioms and it oscillates based on whatever happens to be in the context window.
2. **Schema contracts live outside the source code**: Constraints exist only in DDL scripts and remote databases. Because Java code does not express nullability, widths, precision, or defaults, AI has no choice but to guess defensively.
3. **No hard guardrails on high-risk operations**: Frameworks permit unconditioned deletes, updates, and full-table scans, let callers drop affected row counts, and return half-populated entities. None of these fail at compile time or startup—they wait until production to blow up.
