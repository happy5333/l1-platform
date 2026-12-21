# L1-REVIEW-006：L1-SPEC-001 v0.2 实现复审

- 评审对象：`L1_PLATFORM` 当前最终工作树中的 `server/`、`client/` 实现、迁移和测试
- 需求基线：L1-REQ-001 v0.3（已评审通过）
- 规格基线：L1-SPEC-001 v0.2（已评审通过）
- 前次实现评审：L1-REVIEW-005
- 规则基线：当前工作区 `project_rules.md`、`backend.md`、`frontend.md`、`database.md`、`security.md`、`deployment.md`、`code_naming.md`
- 评审日期：2026-12-20
- 评审方式：只读静态复审；未执行命令、测试、构建、迁移、Git 或生产部署
- 本报告行号：以本次写入前最后读取的当前工作树为准

## 一、评审对象与范围

本次必须阅读并对照的文件均已阅读：

1. [L1-REQ-001-租户管理.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/requirements/L1-REQ-001-租户管理.md) v0.3；
2. [L1-SPEC-001-租户管理.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-001-租户管理.md) v0.2；
3. [L1-REVIEW-005-SPEC-001-implementation.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/reviews/L1-REVIEW-005-SPEC-001-implementation.md)；
4. `server/src`、`server/migrations`、`server/tests`、服务端依赖与配置模板；
5. `client/src`、`client/tests`、前端依赖锁、Vite 与 TypeScript 配置。

复审范围包括：L1-REVIEW-005 的 5 个 P1 与 3 个 P2、SPEC 的 AC-01～AC-14、接口与数据模型、分层依赖、SQL 与敏感信息、测试有效性、禁区及交付门槛。未修改需求、规格、代码、测试、配置或规则文件。

## 二、执行证据边界

以下结果全部来自主线程在同一最终工作树提供的执行证据，不是本 reviewer 亲自运行；本 reviewer 无 Shell，也未独立复验退出码或 TAP/Vitest 输出：

| 项目 | 主线程提供的最终结果 | 本评审的使用方式 |
| --- | --- | --- |
| 服务端单元/接口测试 | `npm test`：69/69，0 跳过 | 作为执行证据记录；仍逐项检查断言是否覆盖规格，不以数量替代静态审查 |
| 真实 MySQL 集成 | `npm run test:integration`：临时 MySQL 8.0.46，TAP 14/14（13 个子场景加父测试） | 作为 001/002 up、002/001 down、并发、限流、双超时、清理和 AC14 的执行证据；另行检查未覆盖的约束与分支 |
| 初始化与并发 | 覆盖并发初始化、并发创建、并发启停 | 不同账号初始化竞争已有证据；同账号竞争和仅赢者初始凭据可登录仍按当前断言单独判断 |
| 登录限流 | 覆盖 6 路账号+IP、21 路 IP 并发限流及双超时 | 与 `auth.service.js` 的最终事务、锁顺序和重试实现交叉核对 |
| AC14 本地冒烟 | `NODE_ENV=production`、`TRUST_PROXY_HOPS=1`、TLSv1.3、证书校验通过、HTTPS 登录 200、受保护写入 201、Secure/HttpOnly/SameSite=Strict Cookie、跨站写 403/4031 且未落库、HTTP 308 | 仅认可为本地临时生产等价 TLS 反向代理冒烟 |
| 前端 | 8 个测试文件 39/39；`vue-tsc` 类型检查和 `vite build` 通过 | 作为最终执行证据；继续静态检查路由、错误分类、回跳、主题和 sourcemap 配置 |

明确边界：

- AC14 的证据范围仅为本地临时 TLS 反向代理；不表示真实生产部署、真实 Nginx/网关配置、公网可信 CA 证书或公网 HTTPS 可达性已经验证。
- 本评审未读取真实 `.env`，未连接开发或生产数据库，未执行 Git diff，因而不会对未提供的完整历史 diff、迁移历史或生产状态作保证。
- 主线程全部通过的执行结果与本文发现的问题不矛盾：新增 P1 分别对应当前测试未覆盖的非法限流枚举写入，以及 SPEC 明确列出但未实现的 AC-01 验收断言。

## 三、L1-REVIEW-005 逐项复核

| 前次编号 | 复核结论 | 当前证据与说明 |
| --- | --- | --- |
| P1-01：启停审计 `before_status=NULL` 因 UNKNOWN 通过 | **实现已闭环；回归矩阵余留 P2-02** | [002_auth_and_tenants_constraints.up.sql:L20-L32](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L20-L32) 在启停公共分支显式加入 `before_status IS NOT NULL`，使 `enable/disable + NULL` 均稳定为 FALSE，不再落入 UNKNOWN 放行。[mysql.test.js:L431-L462](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L431-L462) 已在真实 MySQL 负例中验证 `disable + NULL + disabled` 被拒绝；但前次要求的 `enable + NULL + enabled` 动态负例未列入，单列为 P2-02。 |
| P1-02：状态与审计枚举受大小写/PAD SPACE 影响 | **原范围已闭环；同族限流 CHECK 缺口转为新 P1-01** | [002_auth_and_tenants_constraints.up.sql:L14-L31](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L14-L31) 对 `status/action/before_status/after_status` 使用 `BINARY` 精确比较；[mysql.test.js:L377-L388](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L377-L388) 覆盖 `'ENABLED'`、`'enabled '`、`'Disabled'`，[mysql.test.js:L435-L456](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L435-L456) 覆盖大写动作及前后状态变体。限流 `scope_type/scope_key` 尚未采用同等精确语义，见新 P1-01。 |
| P1-03：清理集成重复插入成功登录已有 IP 行 | **已闭环** | [mysql.test.js:L674-L708](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L674-L708) 复用成功登录产生的活跃 `ip:10.60.0.1`，仅额外插入过期的 `ip:10.60.0.2`，不再重复唯一键；随后断言活跃行保留、过期行删除。主线程真实 MySQL TAP 通过。 |
| P1-04：清理 CLI 无安全错误日志 | **已闭环** | [cleanup-auth.js:L26-L37](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/cli/cleanup-auth.js#L26-L37) 仅记录 `errorName/databaseCode/databaseErrno/sqlState` 白名单字段并原样抛出；[auth-cleanup.test.js:L122-L154](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-cleanup.test.js#L122-L154) 明确断言敏感值不进入日志、原错误重抛且连接池关闭。[cleanup-auth.js:L40-L47](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/cli/cleanup-auth.js#L40-L47) 主入口捕获后设置 `process.exitCode=1`，非零退出路径静态明确。 |
| P1-05：缺少生产 HTTPS 冒烟 | **在本地生产等价范围内已闭环** | [mysql.test.js:L88-L229](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L88-L229) 建立临时 HTTPS 反向代理和 HTTP 308 服务，执行真实 TLS 请求并验证 Cookie、受保护写入、跨站拒绝及未落库；[mysql.test.js:L711-L719](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L711-L719) 将证据写入诊断。主线程报告 TLSv1.3 和证书校验通过。不扩展解释为真实生产或公网证书验证。 |
| P2-01：真实 MySQL 未执行列表 SQL | **核心缺口已闭环；边界补强见 P2-03** | [mysql.test.js:L504-L566](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L504-L566) 通过真实 `tenantService.list` 执行 COUNT/SELECT，覆盖 `%`、`_`、反斜杠字面匹配、大小写不敏感、状态组合、第二页和越界页，且断言列表不含备注。 |
| P2-02：非 4010 恢复异常被吞并误判未登录 | **已闭环** | [auth.ts:L33-L54](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/stores/auth.ts#L33-L54) 仅对 4010 清身份并返回 null，其他错误继续抛出；[router/index.ts:L47-L66](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/router/index.ts#L47-L66) 将其他异常导向 `session-error`；[SessionErrorView.vue:L13-L20](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/SessionErrorView.vue#L13-L20) 提供防重复主动重试。[auth-router.spec.ts:L68-L86](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/auth-router.spec.ts#L68-L86) 对网络错误码 -1 和服务端 5000 均验证不清身份、不跳登录且可重试原路径。 |
| P2-03：集成运行器直接读取 `process.env` | **未闭环，保留为新 P2-01** | [run-docker.js:L11-L27](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L11-L27) 仍以 `process.env` 为默认 source 并读取/展开运行环境，[run-docker.js:L53-L54](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L53-L54) 无参调用该默认值。`loadIntegrationEnv()` 只集中了 TEST_DB 参数，没有接管 runner 配置。 |

## 四、AC-01～AC-14 覆盖结论

| 验收项 | 结论 | 实现与测试证据 |
| --- | --- | --- |
| AC-01 首个管理员初始化 | **不通过：P1-02** | [admin-bootstrap.service.js:L9-L24](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/admin-bootstrap.service.js#L9-L24) 在慢哈希后使用同一连接命名锁和事务复查；[init-admin.js:L64-L89](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/cli/init-admin.js#L64-L89) 强制 TTY、校验输入并关闭连接池。不同账号真实并发恰一个成功已有证据，但 SPEC 第 12.1 节明确要求的“同账号竞争、仅赢者可登录”未形成当前断言。 |
| AC-02 账号密码边界与存储 | **实现符合；测试边界余留 P2-04** | [auth.schema.js:L3-L14](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/schemas/auth.schema.js#L3-L14) 规范化账号且不 trim 密码；[crypto.js:L5-L18](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/crypto.js#L5-L18) 使用 Argon2id、16 字节随机盐和 32 字节哈希；[migrations.test.js:L71-L83](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L71-L83) 有实际哈希/校验断言。16 KB 超限已由 Supertest 覆盖，恰好 16 KB 的接收边界未覆盖。 |
| AC-03 登录成功与失败 | **通过** | [auth.service.js:L42-L106](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/auth.service.js#L42-L106) 对未知账号使用虚拟哈希，失败计数提交后才抛 4011，成功提交后才返回原始 token 给 controller；[auth.test.js:L37-L86](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth.test.js#L37-L86) 验证成功、恢复、退出、统一 4011 和失败不设置 Cookie。 |
| AC-04 鉴权、会话失效与退出 | **通过** | [session.repository.js:L47-L73](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/session.repository.js#L47-L73) 对 touch/revoke 同时检查撤销和双超时；[auth.service.js:L109-L153](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/auth.service.js#L109-L153) 不延长绝对有效期；[auth-security.test.js:L35-L118](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-security.test.js#L35-L118) 覆盖四类操作的凭据矩阵、4030 和撤销故障保留 Cookie；真实 MySQL 双超时亦有主线程证据。 |
| AC-05 登录限流 | **运行行为通过；关联 P1-01 数据约束缺陷** | [auth.service.js:L45-L100](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/auth.service.js#L45-L100) 实现只读预检、事务外哈希、固定 `ip → account_ip` 锁顺序、锁内重检及有界重试；真实 MySQL 6/21 路并发由主线程验证。数据库 CHECK 对非规范限流枚举的精确拒绝仍有 P1-01。 |
| AC-06 正常创建 | **通过** | [tenant.service.js:L26-L44](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L26-L44) 创建与审计同事务，actor 来自认证主体；[tenant-create.test.js:L24-L47](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-create.test.js#L24-L47) 断言完整字段、trim、默认 enabled 和创建审计。 |
| AC-07 并发编码唯一 | **通过** | [001_auth_and_tenants.up.sql:L39-L50](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/001_auth_and_tenants.up.sql#L39-L50) 有 `uk_tenants_code`；[mysql.test.js:L464-L484](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L464-L484) 真实并发断言一成功、一 4090、一租户、一创建审计。 |
| AC-08 输入校验 | **通过** | [tenant.schema.js:L17-L31](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/schemas/tenant.schema.js#L17-L31) 严格限制字段和格式；[tenant-create.test.js:L60-L89](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-create.test.js#L60-L89) 覆盖非法编码、空白/超长字段、显式 status、未知字段及无写入。 |
| AC-09 列表、筛选与分页 | **实现符合；测试完整性余留 P2-03** | [tenant.repository.js:L5-L46](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant.repository.js#L5-L46) 参数化过滤、转义 LIKE，固定 `created_at DESC, id DESC` 和参数化 LIMIT/OFFSET；单元及真实 MySQL 测试覆盖主要筛选分页。相同创建时间的 ID 次序和最大安全页码仍未动态构造。 |
| AC-10 查看详情 | **通过** | [tenant.schema.js:L3-L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/schemas/tenant.schema.js#L3-L15) 在数据库访问前校验 uint64；[tenant-list.test.js:L79-L108](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-list.test.js#L79-L108) 覆盖完整字段、最大值、溢出和 Number 精度边界。 |
| AC-11 启停、幂等与停用语义 | **通过** | [tenant.service.js:L47-L62](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L47-L62) 行锁后仅在实际变化时 UPDATE/审计；当前无下游 client 调用；[tenant-status.test.js:L34-L83](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-status.test.js#L34-L83) 覆盖双向启停、重复状态无 UPDATE/审计/时间变化及真实并发。 |
| AC-12 审计事务与并发状态变更 | **通过** | [tenant-audit.test.js:L7-L67](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-audit.test.js#L7-L67) 覆盖状态与审计同回滚、UTC 映射、无 UPDATE/DELETE repository 和 HTTP 路由；真实 MySQL 并发启停只写一次转换审计。 |
| AC-13 独立登录页、安全回跳与统一主题 | **通过** | [redirect.ts:L5-L28](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/utils/redirect.ts#L5-L28) 仅允许命名租户路由；[LoginView.spec.ts:L55-L130](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/LoginView.spec.ts#L55-L130) 覆盖独立入口、加载防重、错误和安全回跳；[theme.spec.ts:L10-L26](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/theme.spec.ts#L10-L26) 验证唯一主题来源及固定 commit。 |
| AC-14 认证传输与跨站防护 | **通过，但仅限本地生产等价冒烟边界** | [session-cookie.js:L17-L34](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/session-cookie.js#L17-L34) 统一设置 Cookie 属性；[require-origin.js:L3-L18](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/middlewares/require-origin.js#L3-L18) 对所有 API 写方法严格校验 Origin；[mysql.test.js:L150-L219](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L150-L219) 有真实 HTTPS 登录、写入、跨站拒绝、未落库和 HTTP 308 断言。不代表真实生产部署或公网可信证书已验收。 |

## 五、新增问题清单

### P1-01：限流 CHECK 仍可接受大小写和尾空格变体，未达到精确数据模型约束

- **级别**：P1（规格不一致、数据库完整性约束缺口）。
- **位置**：
  - [002_auth_and_tenants_constraints.up.sql:L8-L12](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L8-L12)
  - [001_auth_and_tenants.up.sql:L26-L37](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/001_auth_and_tenants.up.sql#L26-L37)
  - [mysql.test.js:L344-L355](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L344-L355)
- **依据**：SPEC 第 5.3 节限定 `scope_type` 仅为 `account_ip/ip`，`scope_key` 分别为规范化的 `account-ip:<account>|<ip>` 和 `ip:<ip>`；第 13.6 节要求真实验证 CHECK 拒绝非法数据。L1-REVIEW-005 P1-02 已指出同类 `utf8mb4_general_ci` 比较风险。
- **证据**：表使用 `utf8mb4_general_ci`，CHECK 直接执行 `scope_type = 'ip'` 和非二进制 `scope_key REGEXP ...`。按 MySQL 8.0 非二进制字符串比较及 REGEXP 继承排序规则的语义，等值比较不区分大小写且采用 PAD SPACE，正则也未被强制为逐字节匹配。因此 `scope_type='IP'`、`scope_type='ip '` 或大写 `scope_key='IP:10.60.0.1'` 不属于 SPEC 的规范值，却不能由当前表达式可靠排除。状态和审计已改为 `BINARY`，限流分支没有同步修复。
- **测试缺口**：真实集成仅检查 `chk_auth_login_throttles_scope` 名称存在，没有插入上述非法限流行；因而 14/14 通过不能证明该 CHECK 精确有效。
- **影响**：当前 API 生成的 scope 已经过小写规范化，故没有证据表明可通过现有 HTTP 请求直接绕过限流；但数据库不再独立保证 SPEC 声明的限流键格式，直接 SQL、迁移或未来写入路径可留下非规范数据，且完成门槛“CHECK 实际拒绝非法数据”未满足。
- **修复建议**：对 `scope_type` 等值判断和 `scope_key` 正则输入均采用经真实 MySQL 验证的逐字节语义（例如适当的 `BINARY`/二进制转换）；保留合法规范化 IPv4、压缩小写 IPv6 和账号+IP 键的正例。增加 `IP`、`ip `、`ACCOUNT_IP`、大写键前缀/账号/IPv6 及尾空格负例，并断言 MySQL 3819、无行写入。

### P1-02：AC-01 的同账号竞争及“仅赢者可登录”没有可追踪验收断言

- **级别**：P1（测试缺失 SPEC 明确列出的关键验收分支）。
- **位置**：
  - [admin-bootstrap.test.js:L70-L98](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/admin-bootstrap.test.js#L70-L98)
  - [mysql.test.js:L402-L429](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L402-L429)
  - [mysql.test.js:L305-L316](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L305-L316)
  - [mysql.test.js:L568-L600](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L568-L600)
- **依据**：SPEC 第 12.1 节 AC-01 明确要求“不同合法账号并发恰一个成功、仅赢者可登录且仅一个管理员；另测同账号竞争”；第 13.3 节要求 AC-01～AC-14 有可追踪断言。
- **证据**：单元与真实 MySQL 初始化竞争均只使用两个不同账号。真实集成将初始化密码哈希固定为 `integration-password-hash`，登录 verifier 又只接受统一的 `correct-password`；后续登录只使用赢者账号和该统一密码，没有使用各初始化输入的初始密码，也没有断言失败者初始密码不可登录。当前测试文件不存在另一个同账号初始化竞争场景。
- **影响**：69/69 和真实 MySQL 14/14 不能证明同账号、不同密码竞争时唯一约束与命名锁组合后的凭据归属正确，也不能证明最终保存的哈希只允许赢者初始密码登录。该验收分支即使回归，现有测试仍可全部通过。
- **修复建议**：在独立空库/隔离 schema 中同时保留两类竞争：不同账号竞争，以及同账号不同密码竞争。使用真实 Argon2id 哈希与校验或等价真实认证链路，断言恰一个初始化成功、仅一个管理员、赢者初始密码可登录、另一密码/另一账号不可登录且不建立额外会话；不要以统一 fake password/verifier 代替“仅赢者可登录”的验收。

### P2-01：集成 runner 的环境读取仍未集中化

- **级别**：P2（配置一致性，前次 P2-03 未闭环）。
- **位置**：[run-docker.js:L11-L27](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L11-L27)、[run-docker.js:L42-L53](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L42-L53)。
- **依据**：backend.md“环境变量只在 config/env.js 中读取”；SPEC 第 4 节同样限定集中读取。
- **证据与影响**：`createIntegrationRunnerConfig(source = process.env, ...)` 和无参调用仍直接访问进程环境，`baseEnvironment` 还完整展开 source。`env.js` 的 `loadIntegrationEnv()` 仅集中 TEST_DB 五项，并未消除 runner 的旁路。当前没有证据显示真实密钥泄露，故维持 P2。
- **修复建议**：由 `config/env.js` 提供 runner 专用解析/加载入口，集中处理 `DOCKER_BIN`、WSL 字段及需要继承的环境，再向 Docker 和子进程显式注入；为 runner 配置增加注入式单元测试，避免测试运行时散落读取。

### P2-02：`enable + NULL` 的 CHECK 回归负例未落实

- **级别**：P2（前次修复的测试矩阵补强；当前静态约束本身正确）。
- **位置**：[mysql.test.js:L431-L462](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L431-L462)。
- **依据**：L1-REVIEW-005 P1-01 的最小修复建议明确要求真实 MySQL 同时覆盖 `enable + NULL + enabled` 和 `disable + NULL + disabled`。
- **证据与影响**：当前 `invalidAudits` 只有 `disable + NULL + disabled`，没有对应的 enable NULL 负例。002 的公共 `before_status IS NOT NULL` 已同时约束两种动作，因此不是现行实现缺陷；但若未来拆分支并只破坏 enable 路径，现有测试可能漏检。
- **修复建议**：补入 `enable + NULL + enabled`，与 disable NULL 一样断言 3819 和最终零审计。

### P2-03：真实列表测试未覆盖同时间次排序及最大安全页码

- **级别**：P2（前次真实列表覆盖的边界补强；当前 SQL 静态正确）。
- **位置**：[mysql.test.js:L504-L566](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L504-L566)、[tenant-list.test.js:L7-L12](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-list.test.js#L7-L12)。
- **依据**：SPEC 第 8.1 节固定 `created_at DESC, id DESC`；第 12.1 节 AC-09 要求确定性排序；L1-REVIEW-005 P2-01 建议显式验证最大安全范围内分页参数。
- **证据与影响**：单元和真实数据集的四条 fixture 分别使用 08:01、08:02、08:03、08:04，没有相同 `created_at`；真实越界页仅为 `page=999`。因此二级 ID 倒序及大 offset 的原生 prepare 行为尚无动态证据。当前 repository 的 ORDER BY 和 BigInt offset 计算静态符合规格，故不提升为 P1。
- **修复建议**：至少让两条真实数据具有完全相同的 `created_at` 并断言较大 ID 在前；增加 `Number.MAX_SAFE_INTEGER` 页码配合合法 pageSize 的真实查询，断言空 items、真实 total 且不发生精度或 prepare 错误。

### P2-04：16 KB 登录请求仅测超限，未测恰好边界

- **级别**：P2（验收边界补强；当前声明式 limit 配置正确）。
- **位置**：[auth-security.test.js:L161-L177](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-security.test.js#L161-L177)、[app.js:L32-L34](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/app.js#L32-L34)。
- **依据**：SPEC 第 12.1 节 AC-02 明确要求“16 KB 与超限”。
- **证据与影响**：当前测试只以约 17 KB 密码验证 413，未验证恰好 16 KB 的合法 JSON 不会被误拒。若将来 limit 被错误调小，现有测试仍可能通过。实现当前为 `express.json({ limit: '16kb', strict: true })`，静态值符合规格。
- **修复建议**：用合法凭据 JSON 加合法 JSON 空白构造精确 16384 字节请求并断言正常业务结果，再以 16385 字节断言 413、业务未执行且不建立会话。

## 六、分层、接口、禁区与交付门槛检查

### 6.1 分层与依赖

- 后端主依赖方向符合 `routes → controllers → services → repositories`；middleware 通过注入的 `authService` 认证，未直接访问 repository。
- 服务层未感知 req/res 或 HTTP 状态码；controller 只做参数转交与响应封装；业务 SQL 仅检出在五个 repository 和迁移脚本中，测试 SQL 不属于业务跨层。
- repository 不包含 HTTP 响应文案；模型/utils 未引用上层业务模块。未检出反向依赖或循环依赖，P0 为 0。
- CLI/composition 负责装配 repository、service 和数据库，不属于业务 routes 跨层调用。

### 6.2 接口、数据与安全

- 登录、当前会话、退出、租户列表、新建、详情和启停的路径、方法及主要业务码与 SPEC 一致。
- 列表未知参数拒绝、创建显式 status 字段错误、uint64 字符串绑定、4090 唯一冲突、4041 未找到、4010/4011/4030/4031/4291 均有实现和相应断言。
- Cookie 不进入 JSON/URL；数据库只保存 HMAC 摘要；密码哈希不出现在领域对象。日志调用的静态字段未发现密码、原始 token、Cookie 或连接串输出。
- `server/src`、`client/src` 未检出 `console.log`、`debugger`；`.env.example` 的 DB 密码和 SESSION_SECRET 为空白占位，未发现硬编码真实密钥。
- `client/dist/` 当前存在构建产物，且 [.gitignore:L1-L5](file:///c:/Users/Administrator/Documents/L1_PLATFORM/.gitignore#L1-L5) 已忽略 `dist/` 和 `.env`。主线程 build 可解释该产物的存在；仅凭当前文件树不能推断其被手工修改或将进入提交。
- 未获得完整 Git diff，无法独立证明全部历史改动均未触碰锁文件、已执行迁移、CI 或其他禁区；本评审未修改任何禁区文件。锁文件中主题 commit 固定属于依赖锁定内容。

### 6.3 测试有效性与完成门槛

- 已通过静态阅读确认关键断言不是恒真断言：限流计数、回滚状态、Cookie 清除时机、真实列表结果、CHECK 负例、HTTPS 状态和前端重试均有明确预期。
- fake 测试证明编排，真实 MySQL 测试证明若干原生约束、锁和 prepare 行为，两者不能相互替代。本文 P1/P2 正是当前通过集合之外的规格缺口。
- 主题依赖在 [package-lock.json:L693-L699](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/package-lock.json#L693-L699) 固定到 commit `7ebecd0da9be59006c02094269a12870cf2f4188`；[main.ts:L1-L8](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/main.ts#L1-L8) 只从主题包导入公共入口，未发现本地公共变量副本。
- [vite.config.ts:L13-L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/vite.config.ts#L13-L15) 明确关闭生产 sourcemap；前端类型检查和 build 通过属于主线程证据。
- `/health` 有独立 Supertest 断言；未提供独立生产进程探活证据，不以本地 AC14 冒烟替代真实生产健康检查。
- 因仍有未闭环 P1，SPEC 第 13.9 条“P0/P1 全部闭环”不满足，禁止标记完成或交付。

## 七、最终结论

**结论：不通过。是否允许交付：否。**

- P0：0 项。
- P1：2 项（新 P1-01、P1-02），必须修复并重新评审。
- P2：4 项（新 P2-01～P2-04），其中 P2-01 是 L1-REVIEW-005 P2-03 未闭环项。
- L1-REVIEW-005 的 CHECK NULL、状态/审计大小写与尾空格、清理唯一键、清理安全日志、本地 AC14 HTTPS 冒烟、真实列表 SQL 和非 4010 会话恢复处理均已有实质修复；这些闭环不能抵消限流 CHECK 和 AC-01 明确验收缺口。
- 主线程报告的 69/69、TAP 14/14、前端 39/39、类型检查和 build 通过予以记录，但不构成对未覆盖分支的豁免。

最小重新送审条件：

1. 修复限流 CHECK 的精确比较，并用真实 MySQL 证明非法大小写/尾空格限流键被拒绝。
2. 补齐同账号初始化竞争及仅赢者初始凭据可登录的真实验收断言。
3. 重新执行服务端、真实 MySQL、前端测试及前端类型/build，确保修复后的同一工作树全部通过。
4. P2 可随后处理，但涉及迁移或配置改动时必须一并复核是否引入新的 P0/P1。

## 八、未覆盖边界

1. 未验证真实生产部署、生产 Nginx/Ingress、公网 DNS、可信 CA 证书、公网 HTTPS 可达性或生产防火墙；AC14 仅限本地临时生产等价 TLS 反向代理。
2. 未亲自执行任何测试或命令；所有运行结果均来自主线程证据。
3. 未获得完整 Git diff 和迁移执行历史，无法判断历史禁区改动或 002 是否已在任何受控环境执行过；后续合入仍需由有权限的流程核对。
4. 清理 CLI 的非零退出由当前主入口静态代码确认，未提供独立子进程失败注入的退出码输出；安全日志与重抛已有单元断言。
5. 未验证真实操作系统定时器每 5 分钟调度 `auth:cleanup`，仅评审命令实现与清理语义。

## 九、质量自查

- [x] 已对照 project_rules.md 及所引用技术规则检查当前可读实现。
- [x] 已逐项复核 L1-REVIEW-005 的 5 个 P1 和 3 个 P2。
- [x] 每个问题均有当前文件和准确行号、级别、依据、影响与修复建议。
- [x] AC-01～AC-14 均有覆盖结论，未以测试数量代替静态审查。
- [x] 结论与分级一致：存在未闭环 P1，因此不通过。
- [x] 报告编号可追溯至 L1-SPEC-001；未修改业务代码、测试、需求、规格、配置或规则文件。
