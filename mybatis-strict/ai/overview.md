# AI 协作开发

`mybatis-strict` 不靠堆长 Prompt 叮嘱模型别犯错，而是靠收窄 API、编译期状态机、启动期对账和统一错误码，把常见的持久化契约误用直接拦在编译、启动和单测阶段，让开发者和 AI 都能第一时间定位修复。

## 一键接入官方 Skill 与 `llms.txt`

在业务项目中配合 Cursor、Claude Code、Codex、Windsurf 等 AI 编程工具使用时，推荐安装官方 Skill：

```sh
# 安装 mybatis-strict Skill
npx skills add subtrum/mybatis-strict

# 后续更新至最新版本
npx skills update
```

也可以直接将主仓库根目录的 `llms.txt` 作为上下文文档喂给模型。

## 为什么这套约束对 AI 特别有效

1. **写法唯一，不随上下文跑偏**：单表收口为 Lambda 方法引用 `Wrapper`，复杂 SQL 收口为 XML，禁用注解 SQL、`Map` 条件、实体探针和字符串列名。哪怕不同成员用不同模型、不同会话记忆，生成的持久层代码也会自然收敛成同一套风格。
2. **源码即契约，减少防御性废话**：实体上的 `@Db*` 注解直接标明了每个字段的类型、长度、精度、可空性、`dbDefault` 和 `readOnly`；单查直接对称提供 `select*` 和 `selectRequired*`。AI 读到实体和 Mapper 签名，就知道哪些列不可能为 `null`、哪些查询直接走 `selectRequired*`，不再满屏写无意义的 `defaultString` 或在业务类里反复抽 `requireUser` 这类私有方法。
3. **错误前移，靠编译器和单测给 AI 兜底**：与其指望模型凭记忆背住几十条团队规范，不如让它一写错就在编译、启动或单测里直接撞墙，拿到明确错误码后当场改对。

## AI 常见幻觉如何被框架直接拦住

AI 训练语料里大量是 MyBatis-Plus、JPA 和原生 MyBatis 的混合写法，初次接入时经常会下意识“串台”。下表列出最常见的几类 AI 幻觉以及框架的拦截方式：

| AI 常见幻觉 | 拦截机制 / 类别 | 框架实际反应 |
|---|---|---|
| 习惯性写出 `updateById(entity)`、`DeleteWrapper`、`likeLeft`、`@Select` 注解，或对数值列误用 `likePrefix` | Java 编译期 / 启动契约（`B` 类） | 编译直接报错（`javac`，如方法不存在或 `Integer` 无法匹配 `Getter<E, String>`）；写 SQL 注解启动期抛 `[MS-B-0011]` |
| 忘记加 `WHERE` 条件就直接查全表或全表更新 | Java 编译期 | `SelectBuilder` / `UpdateBuilder` 未加条件不暴露终结方法；`UpdateBuilder` 无 `.noWhere()` |
| OceanBase 分区表查删漏传分区键，或对分区表调 `.noWhere()` | Java 编译期 / 请求构造（`Q` 类） | `PartitionMapper` 签名强制双键；`Wrapper` 缺分区键条件抛 `[MS-Q-0006]` |
| 对 `@DbJson` 字符串列误用 `likePrefix`，或把 `between(start, end)` 写反 | 请求构造（`Q` 类） | 直接抛 `[MS-Q-0004]`，不向数据库发无效 SQL |
| 查了部分列却去读没选中的字段 | 结果访问时（`Q` 类） | `Part<E>` 读取未选列直接抛 `[MS-Q-0007]`，绝不静默返回 `null` |
| 编造不存在的列名、库列容量小于代码声明或猜错 `nullable` | 启动对账（`S` 类） | 连库 `COMPATIBLE` 对账阻断启动（`[MS-S-0003]` / `[MS-S-0007]` / `[MS-S-0009]`）；库列宽于代码声明则放行并打 `[MS-S-9001]` `WARN` |
| 写操作忘加 `@Transactional`，或并发下更新 0 行却静默通过 | 运行执行（`R` 类） | 缺事务抛 `[MS-R-0003]`；内置写操作影响行数不符抛 `[MS-R-0002]`（附带预期与实际行数） |

## 团队落地 AI 协作的 3 条实操建议

1. **先装官方 Skill，再补充团队局部规范**：官方 Skill 和 `llms.txt` 已经覆盖框架的核心契约，业务仓库只需补充自己的分包规则、表命名，以及类似“所有 `Wrapper` 单独定义成显式类型变量再传入 `Mapper`”这类团队约定。
2. **让 AI 改完代码必跑带数据库的集成单测**：单测里接上 H2（或本地 Docker MySQL / PostgreSQL），确保每次改动都真实跑过 `StrictMybatis.validate(...)` 启动对账、事务写入路径以及核心业务断言。
3. **把 `[MS-X-NNNN]` 错误码和必要上下文喂回给 AI**：框架语义异常统一采用“先码后文”格式，排查时直接贴错误码、对应 Mapper 方法和关键字段定义即可；注意先脱敏，不要把带业务数据或连接信息的完整异常栈直接发给外部模型。
