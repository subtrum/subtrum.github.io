# Runtime Execution Pipeline & Guardrails

At runtime, `mybatis-strict` installs no interceptors that secretly rewrite business SQL and uses no `ThreadLocal` hidden state. Every `Mapper` call follows a clear, predictable execution pipeline with an explicit boundary between **built-in Mapper / Wrapper paths** and **hand-written XML paths**.

## End-to-End Execution Pipeline

<div class="subtrum-diagram">
<svg viewBox="0 0 820 500" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="MyBatis Strict runtime execution pipeline diagram">
  <defs>
    <marker id="arr-rt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-brand-1)"/>
    </marker>
    <marker id="arr-rt-gray" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>

  <!-- Step 1 -->
  <rect x="24" y="14" width="772" height="46" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="44" y="34" font-size="13.5" font-weight="600" fill="var(--vp-c-brand-1)">1. Caller invokes Mapper method</text>
  <text x="44" y="51" font-size="12" fill="var(--vp-c-text-2)">Passes PKs, entity, immutable Wrapper request (built-in) or custom XML parameters</text>

  <!-- Step 2 -->
  <rect x="24" y="78" width="772" height="46" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="44" y="98" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">2. Input Boundary Check (BoundaryValidator) — Shared by Built-in &amp; XML</text>
  <text x="44" y="115" font-size="11.5" fill="var(--vp-c-text-2)">Checks @NotNull / @NotEmpty / @Size / @Min / @Max on params &amp; elements (→ MS-Q-0008)</text>

  <!-- Step 3 -->
  <rect x="24" y="142" width="772" height="46" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="44" y="162" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">3. Write Transaction &amp; Non-BATCH Guard (Writes Only) — Shared by Built-in &amp; XML</text>
  <text x="44" y="179" font-size="11.5" fill="var(--vp-c-text-2)">Checks caller-managed transaction (MS-R-0003) and rejects ExecutorType.BATCH (MS-R-0004)</text>

  <!-- Left Branch: Framework Built-in -->
  <rect x="24" y="210" width="500" height="276" rx="10" fill="none" stroke="var(--vp-c-brand-1)" stroke-opacity="0.4" stroke-dasharray="5 4"/>
  <text x="40" y="230" font-size="12.5" font-weight="700" fill="var(--vp-c-brand-1)">Built-in Mapper / Wrapper Path</text>

  <rect x="40" y="242" width="468" height="50" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="56" y="263" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">4. Entity Rules + Snowflake ID (Inserts) + Parameterized SQL</text>
  <text x="56" y="282" font-size="11.5" fill="var(--vp-c-text-2)">Validate insert entity → assign Snowflake ID → SqlRenderer renders SQL</text>

  <rect x="40" y="308" width="468" height="44" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="56" y="328" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">5. Native MyBatis Executor runs JDBC</text>
  <text x="56" y="344" font-size="11.5" fill="var(--vp-c-text-2)">Standard PreparedStatement + TypeHandler, zero hidden SQL rewrites</text>

  <rect x="40" y="368" width="228" height="104" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="389" font-size="12.5" font-weight="600" fill="var(--vp-c-brand-1)">6A. Post-Read Guardrails</text>
  <text x="54" y="411" font-size="11" fill="var(--vp-c-text-2)">· Multi-row check (MS-R-0005)</text>
  <text x="54" y="432" font-size="11.5" fill="var(--vp-c-text-2)">· Required-row check (MS-R-0001)</text>
  <text x="54" y="453" font-size="11.5" fill="var(--vp-c-text-2)">· Row Jakarta check (MS-R-0006)</text>

  <rect x="280" y="368" width="228" height="104" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="294" y="389" font-size="12.5" font-weight="600" fill="var(--vp-c-brand-1)">6B. Post-Write Guardrails</text>
  <text x="294" y="411" font-size="11.5" fill="var(--vp-c-text-2)">· AUTO ID write-back check</text>
  <text x="294" y="432" font-size="11.5" fill="var(--vp-c-text-2)">· Exact JDBC row-count check</text>
  <text x="294" y="453" font-size="11.5" fill="var(--vp-c-text-2)">· Throw for rollback (MS-R-0002)</text>

  <!-- Right Branch: Hand-written XML -->
  <rect x="544" y="210" width="252" height="276" rx="10" fill="none" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="560" y="230" font-size="12.5" font-weight="700" fill="var(--vp-c-text-2)">Hand-Written XML Path</text>

  <rect x="560" y="242" width="220" height="66" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="574" y="264" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Raw XML / Auto-Paging</text>
  <text x="574" y="283" font-size="11.5" fill="var(--vp-c-text-2)">Plain XML goes straight to</text>
  <text x="574" y="299" font-size="11" fill="var(--vp-c-text-2)">Executor; Page&lt;R&gt; auto-pages</text>

  <rect x="560" y="326" width="220" height="146" rx="7" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)"/>
  <text x="574" y="348" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Caller-Owned Boundaries</text>
  <text x="574" y="370" font-size="11.5" fill="var(--vp-c-text-2)">· Write return type (e.g., int)</text>
  <text x="574" y="391" font-size="11.5" fill="var(--vp-c-text-2)">· Caller checks affected rows</text>
  <text x="574" y="412" font-size="11" fill="var(--vp-c-text-2)">· Partition keys &amp; limits</text>
  <text x="574" y="433" font-size="11.5" fill="var(--vp-c-text-2)">· Returned-row validation</text>

  <!-- Connectors -->
  <line x1="410" y1="60" x2="410" y2="78" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="410" y1="124" x2="410" y2="142" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="274" y1="188" x2="274" y2="242" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="670" y1="188" x2="670" y2="242" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-rt-gray)"/>
  <line x1="274" y1="292" x2="274" y2="308" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="154" y1="352" x2="154" y2="368" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="394" y1="352" x2="394" y2="368" stroke="var(--vp-c-brand-1)" stroke-width="1.4" marker-end="url(#arr-rt)"/>
  <line x1="670" y1="308" x2="670" y2="326" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-rt-gray)"/>
</svg>
</div>

## Pipeline Breakdown

### 1. Strongly Typed Dispatch & Immutable Request Tokens

Every terminal product of `Wrapper` (`OneSelect`, `ListSelect`, `PageSelect`, `ExistsSelect`, `CountSelect`, `ExpectedUpdate`, `DeleteCondition`) extends the package-private `AbstractRequest` and is immutable.

- Inside `StrictInterceptor`, built-in methods dispatch via the strongly typed `FrameworkOperation` enum rather than fragile method-name strings. Hand-written XML methods only pass through the shared boundary (input validation, write-transaction guard, and auto-pagination when `Page<R>` + `@Param("_page") Paging` is declared).
- Internal `QueryAccess` ensures only genuine request classes from the `wrapper` package can register and unwrap `QuerySpec` / `UpdateSpec`, blocking forged requests or state-machine bypasses.
- Builders (`BuilderState`) are **single-threaded, single-use** mutable constructors: deriving a child builder or calling a terminal method immediately freezes the parent and snapshots predicates, preventing sibling branches from mutating each other (while the finished request object itself is immutable).

### 2. Parameterized SQL Rendering, Pre-Insert IDs & Dialect Delegation

Built-in single-table operations are rendered into parameterized `RenderedSql` by `SqlRenderer`. Table/column quoting, placeholders, pagination syntax, JSON casts, and `EXISTS` wrappers are all delegated to the startup-bound built-in `Dialect`:

- **Insert ID timing**: `IdStrategy.SNOWFLAKE` assigns IDs via `IdGenerator.nextId()` **before** SQL rendering and JDBC execution; `IdStrategy.AUTO` verifies **after** JDBC execution that the database populated the generated key.
- **`one()`**: Automatically appends `LIMIT 2`, fetching at most 2 rows to detect and reject multi-row matches with `TooManyResultsException`.
- **`page()`**: Explicitly runs `SELECT COUNT(*)` plus a stably ordered page query (appending primary key and partition key `DESC` when absent) without any `ThreadLocal` interceptor.
- **`insert`**: Automatically omits `readOnly = true` columns and emits SQL `DEFAULT` for `dbDefault = true` columns whose Java value is `null`.
- **`*Split`**: `SplitExecutor` executes sequentially in chunks of ≤ 200 items. Split writes (`insertListSplit` and `deleteByIdsSplit`) run within the caller-managed transaction and assert exact row counts per chunk—never using `ExecutorType.BATCH` or opening a new transaction. Split reads (`selectByIdsSplit`) need no transaction and return whichever rows match without row-count assertions.

### 3. Transaction Guard & Row-Count Assertions

- **Native MyBatis**: Checks that the current JDBC `Connection` has `autoCommit == false`.
- **Spring**: `SpringTransactionGuard` verifies that the active write connection is bound to a local transaction on the target `DataSource` (`@Transactional` or `TransactionTemplate`). In multi-datasource apps, a transaction on datasource A will never accidentally authorize a write on datasource B.
- **Exact row-count assertions (built-in writes)**: Single writes expect 1 row, batch writes expect the exact collection size, and conditional updates expect `.expectOne()` / `.expect(n)`. Any JDBC mismatch immediately logs a warning and throws `UnexpectedRowCountException` so the outer transaction rolls back.

## Caching & Hot-Path Performance {#caching}

Because strict checks run on every read and write boundary, metadata, lambda resolution, and validation rules are resolved once and cached:

- **`EntityMetadata` (`ClassValue` cache)**: Caches table names, column specs, keys, and accessors per Entity class, allowing clean GC when classloaders unload.
- **`LambdaResolver` (`ClassValue` cache)**: Caches unbound JavaBean getter method-reference resolution to avoid repeated serialized-lambda reflection on hot paths.
- **`RowMappingResolver` (nested `ClassValue` cache)**: Caches `Row` projection mapping validation per `(Entity, Row)` pair.
- **`BoundaryValidator` & `ReadResultValidator`**: Cache compiled parameter constraints and returned-row validation rules in instance-level `ConcurrentHashMap`s so hot-path lookups hit cache directly.

## End-to-End Error Codes

All framework exceptions and warnings fall into 4 categories (see [Error Codes & Exception Handling](/en/mybatis-strict/reference/error-codes)):

| Category | Prefix | Primary Sources | Typical Handling |
|---|---|---|---|
| Bootstrap & Contract | `MS-B-*` | `register()` / `validate()` checks, dialect detection, first `Row` mapping check | Aggregated startup failure; immediate throw on invalid `Row` build |
| Startup Schema Reconciliation | `MS-S-*` | Live `validate()` metadata reconciliation | Blocks startup on breaks; logs `MS-S-9xxx` on forward-compatible drift |
| Query Construction & Access | `MS-Q-*` | Wrapper building, Mapper input bounds, insert entity check, `Part` unselected access | Immediate rejection pinpointing the offending field or constraint |
| Runtime Execution & Guardrails | `MS-R-*` | Transaction guard, no-`BATCH`, ID gen, row constraints, multi-row/miss, row-count assertions | Semantic exception (inspect via `StrictExceptions`); write failures roll back |
