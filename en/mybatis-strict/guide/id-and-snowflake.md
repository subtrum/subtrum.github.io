# Built-in Snowflake ID Generator

`mybatis-strict` ships with a lightweight built-in Snowflake generator, `SnowflakeIdGenerator` (`IdStrategy.SNOWFLAKE`), designed as a **zero-dependency, B+Tree-friendly out-of-the-box primary-key strategy**.

## Why Snowflake by Default

- **B+Tree index friendly**: 64-bit roughly time-ordered `Long` keys avoid the page splits, write amplification, and secondary index bloat caused by random UUIDs or string primary keys.
- **Zero external dependencies**: No need to stand up a dedicated ID-generation service just to bootstrap a new microservice—add the Starter and go.
- **Pre-insert generation**: IDs are assigned in application memory before SQL executes, fitting batch inserts and partitioned tables naturally.

## `1 + 41 + 16 + 6` Bit Layout & Mechanics

| Field | Bits | Range / Meaning |
| :--- | :---: | :--- |
| Sign bit | 1 bit | Fixed `0`, guaranteeing positive `Long` values |
| Millisecond timestamp | 41 bits | Relative to epoch `2026-01-01T00:00:00Z` (~**69.7 years**, through 2095) |
| Node ID (`nodeId`) | 16 bits | `0..65535` (**65,536** slots); picked via `SecureRandom` at startup when uncoordinated |
| Per-ms sequence | 6 bits | `0..63` (up to 64 IDs/ms); starts at a random offset in `[0, 15]` on each new ms or rollover |

- **Two-layer collision mitigation**: 16-bit random `nodeId` expands the slot space to 65,536, while randomizing the starting sequence in `[0, 15]` on millisecond transitions reduces low-concurrency first-ID collision odds within the same node and millisecond by a factor of **16** (down to 1 in 16) without breaking monotonicity. The database primary-key unique constraint remains the final safety net and never silently overwrites rows.
- **Backward clock jump protection**: Tolerates backward clock jumps of ≤ 5 ms; waits using monotonic `System.nanoTime()` with a hard **15 ms** timeout so a broken system clock never hangs threads indefinitely.

## Node Collision Probability Formula

Without central coordination, when `N` instances start and each independently draws a `nodeId` via `SecureRandom` from `M = 2^16 = 65536` slots, the probability that at least two instances pick the same `nodeId` follows the birthday problem:

```text
Exact:       P(nodeId collision) = 1 - ∏(i = 0 .. N-1) (1 - i / 65536)
Approximated: P(nodeId collision) ≈ 1 - exp( -N × (N - 1) / (2 × 65536) )
```

> A `nodeId` collision doesn't immediately cause a primary-key conflict: two instances sharing a `nodeId` only collide if they generate an ID in the **exact same millisecond** and hit the **exact same sequence number**, cutting low-concurrency single-write collision probability by another **16×** (down to `6.25%`).

### Collision Probability & Theoretical Capacity

| Instances (`N`) | `nodeId` Collision Probability | Theoretical Cluster Capacity | Engineering Guidance |
| :---: | :---: | :---: | :--- |
| 2 | **0.0015%** | 98k – 128k / sec | Use default generator directly |
| 5 | **0.015%** | 245k – 320k / sec | Use default generator directly |
| 10 | **0.069%** | 490k – 640k / sec | Safe for typical small-to-medium clusters |
| 20 | **0.29%** | 980k – 1.28M / sec | Usable with PK unique constraint as safety net |
| 50 | **1.85%** | 2.45M – 3.2M / sec | Recommend plugging in an external `workerId` allocator |
| 100 | **7.28%** | 4.9M – 6.4M / sec | Strongly recommend coordinated `workerId` or external ID service |

> **Throughput & backward clock jumps**: Generation runs purely in memory via `synchronized` with zero network I/O, yielding a theoretical single-node ceiling of 49,000 – 64,000 IDs/sec (waiting for the next millisecond when per-ms slots fill up). Minor backward NTP adjustments (`≤ 5 ms`) wait for the clock to catch up; clocks moving backward by `> 5 ms` or waits exceeding `15 ms` fail fast with `[MS-R-0008]` to prevent hung threads.

## Scaling Out for Large Production Clusters

To eliminate `nodeId` collisions in large multi-instance clusters, declare a custom `IdGenerator` `@Bean` in Spring to override the default—passing a coordinated `workerId` (ensuring restarts don't reuse the same ID within an overlapping timestamp window) or bridging to Leaf, CosId, Tinyid, or your internal ID service:

```java
@Bean
public IdGenerator strictIdGenerator(WorkerIdAllocator allocator) {
    return new SnowflakeIdGenerator(allocator.nextWorkerId());
}
```
