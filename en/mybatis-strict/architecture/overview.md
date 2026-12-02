# Modules & Layered Architecture

`mybatis-strict` applies the same "narrow boundaries, strict contracts" discipline to its own internals: unidirectional module dependencies, zero Spring or Lombok in the core module, a strict acyclic DAG inside `internal.*`, and automated build gates that stop architectural drift as the codebase evolves.

## Module Layout & Dependency Boundaries

The repository is split into **7 published modules** (1 BOM + 6 JARs) and **2 unpublished modules** (tests and sample):

<div class="subtrum-diagram">
<svg viewBox="0 0 820 370" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="MyBatis Strict module dependency architecture diagram">
  <defs>
    <marker id="arr-mod" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>
  <!-- BOM banner -->
  <rect x="20" y="14" width="780" height="48" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="410" y="35" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-bom (unified version management, zero runtime deps)</text>
  <text x="410" y="53" text-anchor="middle" font-size="12" fill="var(--vp-c-text-3)">Aligns versions across all 6 published JARs</text>

  <!-- Starters -->
  <rect x="30" y="84" width="360" height="56" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="210" y="107" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-brand-1)">mybatis-strict-spring-boot3-starter</text>
  <text x="210" y="128" text-anchor="middle" font-size="12" fill="var(--vp-c-text-2)">Spring Boot 3.5.x aggregator starter</text>

  <rect x="430" y="84" width="360" height="56" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="610" y="107" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-brand-1)">mybatis-strict-spring-boot4-starter</text>
  <text x="610" y="128" text-anchor="middle" font-size="12" fill="var(--vp-c-text-2)">Spring Boot 4.2.x aggregator starter</text>

  <!-- Autoconfigure -->
  <rect x="180" y="164" width="460" height="52" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1.2"/>
  <text x="410" y="186" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-spring-boot-autoconfigure</text>
  <text x="410" y="205" text-anchor="middle" font-size="12" fill="var(--vp-c-text-2)">Shared StrictAutoConfiguration (zero custom properties)</text>

  <!-- Spring -->
  <rect x="180" y="236" width="460" height="48" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1.2"/>
  <text x="410" y="257" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-spring</text>
  <text x="410" y="275" text-anchor="middle" font-size="12" fill="var(--vp-c-text-2)">SpringTransactionGuard + StrictSpring programmatic wiring</text>

  <!-- Core & Annotation -->
  <rect x="30" y="306" width="370" height="52" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="215" y="328" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-brand-1)">mybatis-strict-core</text>
  <text x="215" y="347" text-anchor="middle" font-size="12" fill="var(--vp-c-text-2)">Public API / SPI / internal engine (zero Spring)</text>

  <rect x="440" y="306" width="350" height="52" rx="8" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="615" y="328" text-anchor="middle" font-size="13.5" font-weight="600" fill="var(--vp-c-text-1)">mybatis-strict-annotation</text>
  <text x="615" y="347" text-anchor="middle" font-size="11.5" fill="var(--vp-c-text-2)">@DbTable / @DbId / 9 column annotations (JDK 17)</text>

  <!-- Arrows -->
  <line x1="210" y1="140" x2="320" y2="164" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="610" y1="140" x2="500" y2="164" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="410" y1="216" x2="410" y2="236" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="320" y1="284" x2="240" y2="306" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
  <line x1="400" y1="332" x2="440" y2="332" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-mod)"/>
</svg>
</div>

Module responsibilities and dependency boundaries:

| Module | Responsibility | Dependency Boundary |
|---|---|---|
| `mybatis-strict-bom` | Aligns versions across all published modules | Zero runtime dependencies |
| `mybatis-strict-annotation` | `@DbTable`, `@DbId`, `@DbPartitionKey`, `IdStrategy`, and 9 typed column annotations | Pure JDK 17 (zero third-party deps); safe for domain/model modules |
| `mybatis-strict-core` | Public API, SPI, and `internal.*` strict execution engine | Plain MyBatis + Jakarta Validation API only; **zero Spring, zero Lombok** |
| `mybatis-strict-spring` | `SpringTransactionGuard` and `StrictSpring` programmatic wiring | `core` + Spring JDBC / TX |
| `mybatis-strict-spring-boot-autoconfigure` | Shared `StrictAutoConfiguration` (zero custom YAML properties) | `spring`; Boot and MyBatis-Spring-Boot are `provided` |
| `mybatis-strict-spring-boot3-starter` | Spring Boot 3.5.x aggregator starter | `autoconfigure` + Boot 3 `mybatis-spring-boot-starter` |
| `mybatis-strict-spring-boot4-starter` | Spring Boot 4.2.x aggregator starter | `autoconfigure` + Boot 4 `mybatis-spring-boot-starter` |
| `mybatis-strict-tests` | Cross-database (MySQL / PostgreSQL / H2) contract, ArchUnit, and doc-integrity tests | Test-only, unpublished |
| `mybatis-strict-sample` | Runnable Spring Boot 4 sample application | Demo-only, unpublished |

Every published JAR declares a stable JPMS `Automatic-Module-Name` in `META-INF/MANIFEST.MF`. Keeping `annotation` pure JDK 17 lets multi-module DDD projects annotate entities without dragging MyBatis or Spring into model modules; keeping the Boot 3 and Boot 4 starters thin lets both generations share one auto-configuration module.

## `mybatis-strict-core` Package Architecture (Strict Acyclic DAG)

The public surface narrows down to `StrictMybatis` + 5 API packages + `spi`. All implementation code lives under `io.github.subtrum.mybatisstrict.internal.*` in a 5-layer top-down acyclic DAG with zero upward or circular dependencies:

<div class="subtrum-diagram">
<svg viewBox="0 0 820 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="mybatis-strict-core five-layer acyclic DAG package diagram">
  <defs>
    <marker id="arr-dag" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--vp-c-text-3)"/>
    </marker>
  </defs>

  <!-- Public API Layer -->
  <rect x="20" y="14" width="780" height="64" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <text x="38" y="36" font-size="13.5" font-weight="700" fill="var(--vp-c-brand-1)">Public Packages (API &amp; SPI)</text>
  <text x="38" y="60" font-size="13" fill="var(--vp-c-text-1)">StrictMybatis · annotation · exception · mapper · page · wrapper · spi</text>

  <!-- Internal Container -->
  <rect x="20" y="98" width="780" height="356" rx="10" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="38" y="120" font-size="12.5" font-weight="600" fill="var(--vp-c-text-3)">internal.* (Strict Acyclic DAG — top-down dependencies only)</text>

  <!-- Layer 5 -->
  <rect x="38" y="134" width="744" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="155" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 5 · internal.mybatis</text>
  <text x="54" y="174" font-size="12" fill="var(--vp-c-text-2)">Only StrictEngine is public; interceptor, registrar &amp; executors are package-private</text>

  <!-- Layer 4 -->
  <rect x="38" y="198" width="468" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="219" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 4 · internal.validation</text>
  <text x="54" y="238" font-size="12" fill="var(--vp-c-text-2)">Input bounds, returned-row checks &amp; live schema reconciler</text>

  <rect x="522" y="198" width="260" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="538" y="219" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 4 · internal.sql</text>
  <text x="538" y="238" font-size="12" fill="var(--vp-c-text-2)">SqlRenderer (parameterized SQL)</text>

  <!-- Layer 3 -->
  <rect x="38" y="262" width="744" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="283" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 3 · internal.query</text>
  <text x="54" y="302" font-size="12" fill="var(--vp-c-text-2)">QuerySpec / UpdateSpec / RowMapping / PartitionPolicy / QueryAccess</text>

  <!-- Layer 2 -->
  <rect x="38" y="326" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="347" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 2 · internal.metadata</text>
  <text x="54" y="366" font-size="12" fill="var(--vp-c-text-2)">EntityMetadata / FieldMetadata / ColumnSpec</text>

  <rect x="418" y="326" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="434" y="347" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 2 · internal.dialect</text>
  <text x="434" y="366" font-size="12" fill="var(--vp-c-text-2)">Built-in MySQL / PostgreSQL / H2 dialects</text>

  <!-- Layer 1 & 0 -->
  <rect x="38" y="390" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="54" y="411" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 1 · internal.lambda</text>
  <text x="54" y="430" font-size="12" fill="var(--vp-c-text-2)">LambdaResolver (getter method-ref parsing)</text>

  <rect x="418" y="390" width="364" height="48" rx="7" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="434" y="411" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Layer 0 · internal.error (zero-dep base)</text>
  <text x="434" y="430" font-size="12" fill="var(--vp-c-text-2)">StrictErrorCode (centralized 9-char catalog)</text>

  <!-- Vertical flow indicators -->
  <line x1="410" y1="78" x2="410" y2="134" stroke="var(--vp-c-text-3)" stroke-width="1.4" marker-end="url(#arr-dag)"/>
  <line x1="272" y1="182" x2="272" y2="198" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="652" y1="182" x2="652" y2="198" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="272" y1="246" x2="272" y2="262" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="652" y1="246" x2="652" y2="262" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="220" y1="310" x2="220" y2="326" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="600" y1="310" x2="600" y2="326" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="220" y1="374" x2="220" y2="390" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
  <line x1="600" y1="374" x2="600" y2="390" stroke="var(--vp-c-text-3)" stroke-width="1.3" marker-end="url(#arr-dag)"/>
</svg>
</div>

The boundary between public and internal packages stays intentionally tight:

- **`StrictMybatis`**: The sole bootstrap entry point for native MyBatis (`register` / `validate`).
- **`exception` / `mapper` / `page` / `wrapper` / `spi`**: The only public types application code touches, with zero `internal.*` types leaking into public signatures.
- **`internal.mybatis`**: Even as the top internal layer, only `StrictEngine` is `public`; the interceptor, contract registrar, XML validator, and split executors stay package-private so callers cannot bypass the public API and couple to internals.

## Automated Architecture & Quality Gates

This layering is not enforced by goodwill. Whether a change comes from a human or an AI agent, Maven runs five automated gates during `validate` and `test`—breaking any rule fails the build:

1. **Maven Enforcer (`validate`)**: Locks the JDK 17+ and Maven 3.9+ baseline.
2. **Spotless (`validate`)**: Enforces Palantir Java Format (120 columns, 4-space indentation) and strips unused imports.
3. **Checkstyle (`validate`)**: Bans ternary operators (`AvoidInlineConditionals`), wildcard imports (`AvoidStarImport`), and braceless blocks (`NeedBraces`).
4. **ArchUnit (`ArchitectureGuardTest`)**:
   - Exact-package acyclic DAG and strict 5-layer top-down dependencies inside `internal.*`;
   - Zero `org.springframework..` imports in `mybatis-strict-core`;
   - Zero `internal.*` leakage in public signatures, and `StrictEngine` as the sole `public` type in `internal.mybatis`;
   - Pure abstract interfaces only (no `default` method implementations).
5. **Documentation Integrity Test (`DocumentationIntegrityTest`)**: Scans repo Markdown, `llms.txt`, and the Agent `SKILL.md` to verify every referenced `io.github.subtrum.mybatisstrict.*` class exists and blocks retired symbols from creeping back in.
