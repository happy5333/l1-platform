# L1-REVIEW-005：L1-SPEC-001 v0.2 实现评审

- 评审对象：`L1_PLATFORM/server/`、`L1_PLATFORM/client/` 当前未提交实现及测试
- 实施基线：`L1-SPEC-001-租户管理.md` v0.2、`L1-REQ-001-租户管理.md` v0.3
- 前置评审：L1-REVIEW-003、L1-REVIEW-004
- 规则基线：BPC_001 工作区 `project_rules.md`、`backend.md`、`frontend.md`、`database.md`、`security.md`、`code_naming.md`
- 评审日期：2026-12-20
- 评审方式：只读静态评审；未执行命令、测试、构建、迁移、audit 或生产冒烟
- 快照说明：评审期间工作树发生过并发更新。本报告行号以写入前最后读取的版本为准；后续改动必须重新复核，不能沿用本报告结论。

## 一、明确结论

**结论：不通过。是否允许交付：否。**

- P0：0 项。
- P1：5 项，均未闭环。
- P2：3 项，可在 P1 闭环后安排处理。
- 未发现硬编码真实密钥、反向依赖、循环依赖或 Origin 绕过。
- 核心登录编排、会话撤销、前端安全回跳和主题固定 commit 的静态实现方向正确，但不能抵消下述数据库约束缺陷和验收缺口。
- 提交的“后端 67/67、前端 37/37、类型/build 通过、生产 audit 0”等信息仅作为交付声明记录。本评审没有复验这些结果，也不以测试数量替代代码正确性。
- 真实 MySQL 集成测试虽然已经交付脚本，但当前清理用例存在确定性的唯一键冲突，且未向本评审提供最终执行结果，不能视为集成验收通过。

P0/P1 修复后必须重新评审；在 P1 未闭环、真实 MySQL 与生产 HTTPS 验收未形成可追溯通过结果前，禁止标记完成或交付。

## 二、实现链路摘要

```mermaid
flowchart LR
    A[两次只读限流预检] --> B[事务外查询管理员并执行真实或虚拟 Argon2]
    B --> C[最终事务：固定 ip 后 account_ip 行锁]
    C --> D{锁内重检与密码结果}
    D -->|失败| E[两维计数提交后返回 4011]
    D -->|成功| F[清 account_ip、创建会话并提交]
    F --> G[Controller 设置 l1_session Cookie]
    C -.1213/1205 有界重试.-> C
    H[002 CHECK 约束] --> I[P1：NULL 与排序规则缺口]
    J[真实 MySQL 集成] --> K[P1：清理用例重复唯一键]

    classDef ok fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20;
    classDef bad fill:#ffebee,stroke:#c62828,color:#b71c1c;
    class A,B,C,D,E,F,G ok;
    class H,I,J,K bad;
```

该图表示代码链路及本次发现的问题，不表示测试已经执行通过。

## 三、P1 问题清单

### P1-01：非创建审计在 `before_status=NULL` 时可通过 CHECK，破坏审计状态转换约束

- **位置**：
  - [002_auth_and_tenants_constraints.up.sql:L20-L29](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L20-L29)
  - [001_auth_and_tenants.up.sql:L53-L65](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/001_auth_and_tenants.up.sql#L53-L65)
- **依据**：L1-SPEC-001 第 5.5 节规定创建审计 `before_status` 为空，启停审计必须记录变更前后状态；第 12 节完成门槛要求 CHECK 实际拒绝非法数据。
- **证据与影响**：`before_status` 是可空列。对 `action='enable'、before_status=NULL、after_status='enabled'`：
  1. 创建分支因 `action='create'` 为 FALSE 而整体为 FALSE；
  2. 启停分支中的 `before_status IN (...)` 和 `before_status <> after_status` 均为 UNKNOWN；
  3. 第二个 OR 分支因此为 UNKNOWN，整个 CHECK 为 `FALSE OR UNKNOWN = UNKNOWN`；
  4. MySQL CHECK 只在条件为 FALSE 时拒绝，UNKNOWN 会被接受。

  因而“启用”但缺少变更前状态的审计可被写入；“禁用”且 `after_status='disabled'` 存在同类问题。这不是单纯测试缺口，而是约束逻辑本身不符合规格。
- **现有测试为何未暴露**：集成测试只验证约束名称及一个租户 `'unknown'` 状态，没有执行非法审计插入，见 [mysql.test.js:L165-L184](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L165-L184)（若后续并发修改造成行号变化，以该用例内容定位）。
- **最小修复建议**：在启停分支显式加入 `before_status IS NOT NULL`，使整个表达式对非法输入稳定得到 FALSE；保留创建审计允许 NULL 的既有设计。真实 MySQL 集成中至少增加以下两类必须失败的写入：`enable + NULL + enabled`、`disable + NULL + disabled`。

### P1-02：状态与审计 CHECK 沿用 `utf8mb4_general_ci`，不能精确拒绝大小写及尾部空格变体

- **位置**：
  - [001_auth_and_tenants.up.sql:L39-L65](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/001_auth_and_tenants.up.sql#L39-L65)
  - [002_auth_and_tenants_constraints.up.sql:L14-L29](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L14-L29)
- **依据**：L1-SPEC-001 第 5.2、5.5、8.2、8.4 节将状态和审计动作定义为精确小写枚举；database.md 要求 CHECK 与字段约束承载数据完整性。
- **证据与影响**：两张表均使用 `utf8mb4_general_ci`，CHECK 中直接执行 `status IN (...)`、`action = ...` 等字符串比较。该排序规则不区分大小写并采用 PAD SPACE 比较语义，因此数据库约束不能把 `'ENABLED'`、`'enabled '` 等值与规格允许值严格区分。应用 zod 虽会拒绝这些 API 输入，但不能使数据库层“CHECK 实际拒绝非法数据”的承诺成立。
- **现有测试为何未暴露**：当前集成负例只使用 `'unknown'`，它能被拒绝并不能证明大小写和尾部空格变体也会被拒绝。
- **最小修复建议**：对枚举 CHECK 使用明确的逐字节比较，例如以 `BINARY status`、`BINARY action`、`BINARY before_status`、`BINARY after_status` 构造精确条件，或采用经真实 MySQL 验证可达到同等语义的表达式。不要仅依赖列级大小写不敏感比较。增加 `'ENABLED'`、`'enabled '`、大写审计动作等真实拒绝用例。

### P1-03：真实 MySQL 清理集成用例重复插入成功登录已创建的 IP 限流行

- **位置**：
  - [mysql.test.js:L361-L396](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L361-L396)
  - [auth.service.js:L61-L86](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/auth.service.js#L61-L86)
  - [login-throttle.repository.js:L28-L40](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/login-throttle.repository.js#L28-L40)
  - [001_auth_and_tenants.up.sql:L26-L37](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/001_auth_and_tenants.up.sql#L26-L37)
- **依据**：project_rules.md 第 4.1 节要求自动化测试通过；L1-SPEC-001 第 9.4 节要求清理保留活跃限流窗口，第 12 节要求真实 MySQL 集成证据。
- **证据与影响**：
  1. 清理用例先以 `10.60.0.1` 成功登录；
  2. 最终事务会调用 `ensureAndLock`，通过 upsert 建立 `('ip', 'ip:10.60.0.1')` 行；
  3. 成功登录只清除 `account_ip`，保留 IP 行；
  4. 测试随后又向具有唯一键 `(scope_type, scope_key)` 的表插入完全相同的 `('ip', 'ip:10.60.0.1')`。

  该第二次 INSERT 将触发 `ER_DUP_ENTRY/1062`，清理逻辑尚未执行，后续断言及 down 回归也无法由本次运行完成。这是由当前代码路径和唯一键可确定推出的测试失败，不需要虚构运行结果。
- **最小修复建议**：利用成功登录已经创建的 `ip:10.60.0.1` 活跃行，只额外插入 `ip:10.60.0.2` 的过期行；保留后续“活跃行存在、过期行删除”的断言。修复后重新执行完整 `test:integration`，交付真实通过输出。

### P1-04：认证清理 CLI 失败时没有记录实际错误，且提示检查不存在的服务日志

- **位置**：
  - [cleanup-auth.js:L13-L36](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/cli/cleanup-auth.js#L13-L36)
  - [auth-cleanup.service.js:L6-L26](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/auth-cleanup.service.js#L6-L26)
  - [auth-cleanup.test.js:L87-L93](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-cleanup.test.js#L87-L93)
- **依据**：L1-SPEC-001 第 9.4.5 节要求单批失败记录不含敏感信息的错误并非零退出；第 11 节要求 pino 结构化日志；security.md 要求不泄露密码、token 等敏感字段。
- **证据与影响**：`runAuthCleanup` 只有成功 `logger.info`，没有 catch 中的 `logger.error`。服务把批次错误向上抛出后，主入口捕获但不记录任何错误对象，只输出“请检查服务日志”并设置退出码。非零退出行为正确，但实际失败原因没有进入 pino 或其他错误日志，现有测试也只验证回滚，没有验证 CLI 失败日志。
- **最小修复建议**：在 `runAuthCleanup` 的数据库关闭 `finally` 之前增加 catch，记录白名单字段（如 `errorName`、数据库 `code`）后原样抛出；继续保留主入口的非零退出。增加批次失败测试，断言有关键错误日志且日志不包含账号、密码、原始 token 或连接串。

### P1-05：SPEC 明确要求的生产 HTTPS 冒烟尚无交付证据，Secure Cookie 单测不能替代

- **位置**：
  - [auth-security.test.js:L142-L159](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-security.test.js#L142-L159)
  - [server.js:L12-L18](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/server.js#L12-L18)
- **依据**：L1-SPEC-001 第 6.4 节要求生产 HTTPS 冒烟；第 12 节及 AC-14 将其列为完成条件；security.md 要求生产 HTTPS 和 HTTP 跳转。
- **证据与影响**：现有“production”测试仍是 Supertest 直接调用 Express，只证明配置为生产时 Set-Cookie 含 Secure；没有 TLS 握手、HTTPS 登录/写请求或 HTTP 外部跳转结果。应用使用普通 `app.listen` 本身不构成缺陷，因为 TLS 可以由 Nginx/网关承担，但当前范围没有相应部署冒烟证据，不能据此宣称 AC-14 完成。
- **最小修复建议**：不必为了测试把 TLS 强行移入应用。由部署/测试任务提供一次可追溯的生产等价冒烟：HTTPS 登录、受保护写请求、Secure Cookie 和 HTTP 外部跳转均通过，并记录目标配置来源及结果。若由外部网关承担，应明确责任边界。

## 四、P2 问题清单

### P2-01：真实 MySQL 集成没有执行租户列表 SQL，现有 mock 无法覆盖原生 prepare 行为

- **位置**：
  - [tenant.repository.js:L33-L45](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant.repository.js#L33-L45)
  - [tenant-list.test.js:L109-L139](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-list.test.js#L109-L139)
  - [mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js)
- **依据**：L1-SPEC-001 第 8.1 节及 AC-10 要求过滤、LIKE 转义和参数化 LIMIT/OFFSET。
- **证据与影响**：repository 的直接测试使用自定义 `pool.execute`，只检查 SQL 文本和参数；真实集成文件当前没有 `tenantRepository.list` 或 `tenantService.list` 调用。因此 mock 会接受任何 SQL 和参数类型，不能验证 MySQL 原生 prepare 对字符串 offset、LIKE 默认反斜杠转义以及 COUNT/SELECT 的实际行为。
- **当前代码判断**：最新 repository 对 `\`、`%`、`_` 的转义方向正确，SQL 值也均参数化；本项不是已证实的 LIKE 注入或语法漏洞，只记录真实执行覆盖不足。
- **最小修复建议**：在真实 MySQL 集成中增加含 `%`、`_`、`\` 的租户数据及列表查询，覆盖大小写匹配、状态组合、第二页和超出页，并显式验证最大安全范围内的分页参数。

### P2-02：路由守卫吞掉所有会话恢复异常，网络或服务端故障也被静默当作未登录

- **位置**：
  - [router/index.ts:L43-L58](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/router/index.ts#L43-L58)
  - [auth-router.spec.ts:L41-L65](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/auth-router.spec.ts#L41-L65)
- **依据**：frontend.md 要求统一错误处理与边界状态处理；L1-SPEC-001 第 10.2 节只把 4010 定义为清身份并回登录的触发条件。
- **证据与影响**：空 catch 同时吞掉 4010、网络错误和 5000，随后统一跳登录页。store 本身只针对 4010 清会话的设计是正确的，但路由层使其他故障没有可见错误或直接重试入口。现有测试只覆盖恢复成功和 4010。
- **最小修复建议**：仅 4010 走现有安全回跳；其他异常交统一错误处理并保留明确重试能力。补充恢复接口网络失败、5000 时不被误判为凭证失效的测试。

### P2-03：集成运行器直接读取 `process.env`，绕过集中配置入口

- **位置**：[run-docker.js:L9-L28](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L9-L28)
- **依据**：backend.md“配置管理”要求环境变量只在 `config/env.js` 读取。
- **证据与影响**：运行器直接读取 `DOCKER_BIN`、`WSL_DISTRO_NAME`、`WSLENV` 并展开 `process.env`。当前未因此形成密钥泄露，但配置入口不一致。
- **最小修复建议**：由集中配置模块解析并注入测试运行所需字段，再显式传给 Docker 子进程；无需为此调整业务服务。

## 五、八项重点复核结论

| 专项 | 结论 | 关键证据 |
| --- | --- | --- |
| 1. 真实登录 repository、锁顺序、重试、Argon2 边界 | 静态实现符合主要契约；真实集成结果待闭环 | [auth.service.js:L40-L106](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/auth.service.js#L40-L106) 显示预检短路、事务外查询/Argon2、固定 `ip → account_ip`、提交后 4011；[database.js:L28-L69](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/database.js#L28-L69) 区分提交未知并重置自有连接；真实 repository 使用 upsert 与 `FOR UPDATE`。 |
| 2. Cookie、撤销、touch、双超时、退出故障 | 未发现 P0/P1 实现缺陷 | [session-cookie.js:L4-L34](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/session-cookie.js#L4-L34) 严格解析 32 字节 token；[session.repository.js:L47-L73](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/session.repository.js#L47-L73) 的条件 touch/撤销正确；有效会话撤销错误向上传递，controller 成功后才清 Cookie。 |
| 3. Origin 与 X-Origin | 后端安全边界正确；X-Origin 不构成绕过 | [require-origin.js:L5-L17](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/middlewares/require-origin.js#L5-L17) 只接受请求头 Origin 与配置的完整字符串精确相等；前端 X-Origin 只是冗余自定义头，不参与认证判定。 |
| 4. MySQL 迁移、约束、索引、up/down | 不通过 | up/down 顺序和参数化迁移执行方式静态可读，但 P1-01、P1-02 使 CHECK 不符合规格；P1-03 阻断当前集成闭环。 |
| 5. SQL 参数化、LIKE、BIGINT | 未发现注入；真实列表执行覆盖需加强 | tenant ID 始终十进制字符串；查询值参数化，LIKE 元字符转义。P2-01 记录原生 prepare 未实测，不将其夸大为已证实漏洞。 |
| 6. 前端恢复、安全回跳、查询、错误、退出 | 主链路符合，存在 P2 错误分类问题 | [redirect.ts:L5-L28](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/utils/redirect.ts#L5-L28) 仅允许两个命名租户路由；列表/详情保留查询，退出失败保留状态。P2-02 处理恢复异常过宽。 |
| 7. 主题 commit 与本地变量副本 | 通过静态检查 | [package-lock.json:L693-L696](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/package-lock.json#L693-L696) 固定到 `7ebecd0da9be59006c02094269a12870cf2f4188`；`main.ts` 只从包导入主题，未发现本地公共变量副本。 |
| 8. 测试假通过风险 | 不能判定测试验收通过 | fake 的 Promise 串行不等于 MySQL 行锁；文本/正则迁移断言不等于真实 CHECK；P1-01、P1-02 给出了实际漏检例，P1-03 是当前集成套件的确定性失败点。 |

## 六、规则与测试有效性检查

### 6.1 分层、接口和安全

- 路由、controller、service、repository 的主依赖方向未见反向依赖或循环依赖；业务 SQL 集中在 repository 与迁移脚本。
- 登录、创建、详情、启停、会话接口的路径、方法、主要响应体和错误码与规格一致。
- 登录慢哈希位于最终事务外，管理员读取不占用限流行锁；失败计数提交后才返回 4011，提交结果未知不重试、不设置 Cookie。
- 无效源 IP 在管理员查询与 Argon2 前拒绝；生产 Secure Cookie、会话 HMAC、数据库 UTC 双超时均有真实实现。
- 当前 `server/src`、`client/src` 未检出 `console.log` 或 `debugger`；业务代码未发现硬编码真实密钥。测试中的固定伪 secret 与集成随机密码不视为真实密钥泄露。
- 本评审未获得完整 Git diff，且无权执行 Git 命令，因此不对“全部禁区文件均未改动”作超出证据的保证；已读锁文件变更属于依赖锁定内容。

### 6.2 测试有效性

- 后端 fake 用例对锁顺序、阈值、第二 scope 失败、一次死锁重试、提交未知、双超时和撤销故障有明确断言，不是恒真断言；但它们只证明编排逻辑。
- 真实 MySQL 集成已覆盖迁移、约束元数据、并发初始化、并发创建/启停、真实登录/限流、双超时和清理的设计框架，覆盖方向正确。
- 但 CHECK 负例不足已经对应两个实际约束缺陷；清理用例存在 P1-03；最终真实执行结果未交付。因此不得把“有集成文件”写成“集成通过”。
- 前端 37 个展开用例的数量声明与 `it.each` 结构可以相容，但本评审未复验执行、类型检查或 build。安全回跳、查询保留、退出失败等关键断言本身明确。

## 七、重新提交评审的最小条件

1. 修复 P1-01、P1-02，并用真实 MySQL 证明 NULL、大小写和尾部空格非法值均被拒绝。
2. 修复 P1-03，完整执行 `test:integration`，提供 001/002 up、全部集成用例、002/001 down 的真实通过结果。
3. 修复 P1-04，补充清理批次失败的安全错误日志与非零退出验证。
4. 按 P1-05 交付生产或生产等价 HTTPS 冒烟证据。
5. 交付后端单元、前端测试、类型检查和 build 的最终执行结果；声明必须对应修复后的同一工作树。
6. P2 可另行闭环，但涉及代码改动后仍须确认没有引入 P0/P1 回归。

## 八、质量自查

- [x] 已按 project_rules.md 及所引用技术规则检查本次可读实现。
- [x] 每个问题均给出当前文件与行号证据。
- [x] 每个问题均标注 P0/P1/P2、依据和最小修复建议。
- [x] 结论与分级一致：存在未闭环 P1，因此不通过且不允许交付。
- [x] 报告编号可追溯至 L1-SPEC-001；未修改业务代码、测试、REQ、SPEC 或规则文件。
