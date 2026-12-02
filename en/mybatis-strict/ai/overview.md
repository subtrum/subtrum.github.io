# AI-Assisted Development

`mybatis-strict` doesn't try to make AI behave by piling on longer prompts telling the model to "be careful." Instead, it narrows the API surface, encodes rules in compile-time state machines, reconciles live schemas at startup, and emits structured error codes. Persistence contract mistakes get caught during compilation, startup, and unit tests so both developers and AI assistants fix them on the spot.

## Official Skill & `llms.txt`

When using Cursor, Claude Code, Codex, Windsurf, or similar AI coding tools, install the official Skill:

```sh
# Install the mybatis-strict Skill
npx skills add subtrum/mybatis-strict

# Update to the latest version later
npx skills update
```

You can also feed the `llms.txt` file at the root of the main repository directly into your model's context.

## Why These Guardrails Work So Well with AI

1. **One canonical style prevents context drift**: Single-table operations go through Lambda method-reference `Wrapper`s and complex SQL goes into XML—no annotation SQL, `Map` criteria, entity probes, or string column names. Even across different developers, models, and chat sessions, generated persistence code converges on one clean style.
2. **Source code as the schema contract eliminates defensive clutter**: `@Db*` annotations encode every column's type, length, precision, nullability, `dbDefault`, and `readOnly` semantics, while single-row lookups come in symmetric `select*` and `selectRequired*` pairs. Reading the entity and Mapper tells the AI which columns are never `null` and when to call `selectRequired*`—no more walls of pointless `defaultString` fallbacks or duplicate `requireUser` helpers scattered across services.
3. **Fail fast so the compiler and tests keep AI in bounds**: Rather than hoping a model remembers dozens of team conventions, let mistakes hit a wall immediately at compile time, startup, or unit test time with an exact error code the AI can act on right away.

## How Common AI Hallucinations Are Blocked

AI training data is heavily saturated with MyBatis-Plus, JPA, and plain MyBatis idioms, so models frequently "cross-wire" APIs at first. Here is how the framework catches the most common hallucinations:

| Common AI Hallucination | Guardrail / Category | Framework Response |
|---|---|---|
| Writing `updateById(entity)`, `DeleteWrapper`, `likeLeft`, `@Select`, or `likePrefix` on a numeric column | Java compiler / Bootstrap (`B`) | Fails `javac` immediately (missing method or `Integer` cannot match `Getter<E, String>`); SQL annotations throw `[MS-B-0011]` at startup |
| Forgetting `WHERE` on a table scan or update | Java compiler | `SelectBuilder` / `UpdateBuilder` do not expose terminal methods before predicates; `UpdateBuilder` has no `.noWhere()` |
| Omitting the partition key on an OceanBase partitioned table or calling `.noWhere()` | Java compiler / Query (`Q`) | `PartitionMapper` enforces dual-key signatures; missing partition-key predicate in `Wrapper` throws `[MS-Q-0006]` |
| Calling `likePrefix` on a `@DbJson` string column or inverting `between(start, end)` | Query construction (`Q`) | Immediately throws `[MS-Q-0004]` before sending invalid SQL |
| Selecting partial columns and reading an unselected field | Result access (`Q`) | Reading an unselected field on `Part<E>` throws `[MS-Q-0007]` instead of silently returning `null` |
| Hallucinating column names, narrower DB capacities, or wrong `nullable` flags | Startup schema (`S`) | Live `COMPATIBLE` reconciliation blocks boot (`[MS-S-0003]` / `[MS-S-0007]` / `[MS-S-0009]`); wider DB columns pass with `[MS-S-9001]` `WARN` |
| Forgetting `@Transactional` on writes, or letting a 0-row concurrent update pass silently | Runtime (`R`) | Missing transaction throws `[MS-R-0003]`; row-count mismatch throws `[MS-R-0002]` with expected vs. actual counts |

## Three Practical Tips for AI Workflows

1. **Install the official Skill first, then add only repo-specific rules**: The official Skill and `llms.txt` already cover the framework contract. Your repo only needs to document local conventions like package layout, table naming, or style rules such as declaring every `Wrapper` as a standalone explicitly typed variable before passing it to a `Mapper`.
2. **Require AI to run database-backed integration tests after every edit**: Hook up H2 (or local Docker MySQL / PostgreSQL) in your test suite so every change actually runs `StrictMybatis.validate(...)` schema reconciliation, transactional write paths, and core assertions.
3. **Feed `[MS-X-NNNN]` error codes and minimal context back to the AI**: Semantic exceptions put the error code first. Paste the error code, Mapper method, and relevant field definitions when debugging—just sanitize first so you never send raw customer data or connection strings in full stack traces to external models.
