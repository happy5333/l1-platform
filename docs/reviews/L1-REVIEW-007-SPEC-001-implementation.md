# L1-REVIEW-007：L1-SPEC-001 v0.2 实现最终复审

- 评审对象：`L1_PLATFORM` 当前同一最终工作树中的 `server/`、`client/` 实现、迁移与测试
- 需求基线：L1-REQ-001 v0.3（已评审通过）
- 规格基线：L1-SPEC-001 v0.2（已评审通过）
- 前次实现评审：L1-REVIEW-006（不通过，保留原文作为历史）
- 规则基线：当前工作区 `project_rules.md`、`backend.md`、`frontend.md`、`database.md`、`security.md`、`deployment.md`、`code_naming.md`
- 评审日期：2026-12-20
- 评审方式：只读静态复审；本 reviewer 无 Shell，未执行命令、测试、构建、迁移、审计、Git 或生产部署
- 本报告行号：以本次读取的当前工作树为准

## 一、范围与证据边界

本次逐项重新阅读 L1-REVIEW-006 的 P1-01、P1-02、P2-01～P2-04 对应当前实现和断言，并复核 AC-01～AC-14、分层、接口契约、敏感信息、禁区、测试配置及本轮回归风险。没有以主线程描述的“已修复”或测试数量替代代码审查。

L1-REVIEW-006 原文未修改。本轮只新增本报告，没有修改代码、测试、配置、需求、规格或规则，也没有提交 Git。

以下执行结果均为**主线程提供的证据，不是本 reviewer 亲自运行或独立复验**：

| 项目 | 主线程最新结果 | 本评审的使用方式 |
| --- | --- | --- |
| 服务端默认测试 | `npm test`：71/71，0 跳过 | 与当前测试文件和具体断言交叉核对 |
| 真实 MySQL 集成 | `npm run test:integration`：临时 MySQL 8.0.46，15 个子场景加父测试，TAP 16/16 | 作为迁移、CHECK、并发、限流、清理和 AC14 的动态证据；当前文件确有 15 个 `t.test` 子场景 |
| 前端默认测试 | `npm test -- --maxWorkers=2`：8 个文件，39/39 | 与 `vmThreads` 配置及现有测试覆盖交叉核对 |
| 前端静态与构建 | `vue-tsc --noEmit` 和 `vite build` 通过 | 作为类型与构建证据；sourcemap 另由静态配置确认 |
| 差异格式 | `git diff --check` 无输出 | 仅作为空白/格式检查证据，不等同于完整禁区 diff 审查 |
| 依赖审计 | 前后端 `npm audit --omit=dev` 均 0；前端全依赖仍有 4 个 moderate | 按生产与开发依赖边界分别记录，详见第七节 |

## 二、L1-REVIEW-006 问题逐项闭环

### 2.1 P1-01：限流 CHECK 的大小写与 PAD SPACE 语义——已闭环

当前 [002_auth_and_tenants_constraints.up.sql:L8-L12](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L8-L12) 对 `scope_type`、`scope_key` 以及正则模式串均使用 `BINARY`：

```sql
(BINARY scope_type = 'account_ip' AND BINARY scope_key REGEXP BINARY '^account-ip:...')
OR (BINARY scope_type = 'ip' AND BINARY scope_key REGEXP BINARY '^ip:...')
```

真实 MySQL 断言位于 [mysql.test.js:L402-L448](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L402-L448)：

1. 第 403～415 行实际插入两类合法 `account_ip` 与 `ip` 键，覆盖 IPv4 和压缩小写 IPv6；第 416～418 行断言恰有 4 行后清理 fixture。
2. 第 420～432 行列出 11 个非法变体，覆盖 `ACCOUNT_IP`、`IP`、`account_ip `/`ip `、大写键前缀、大写账号、大写 IPv6 和尾空格。
3. 第 433～444 行对每个变体执行真实 INSERT，并逐条断言 MySQL `errno === 3819`；第 446～447 行断言最终零行，不是只检查约束名称或错误信息。
4. 主线程 TAP 16/16 包含该子场景。当前应用侧仍由 [crypto.js:L29-L44](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/crypto.js#L29-L44) 使用 `ipaddr.js` 规范化 IP 并生成小写 scope，数据库精确比较与应用规范化形成一致约束。

原 P1 的数据库表达式和真实负例缺口均已消除，未再发现该修复引入的新 P0/P1。

### 2.2 P1-02：AC-01 同账号竞争及赢者凭据归属——已闭环

单元层新增 [admin-bootstrap.test.js:L116-L129](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/admin-bootstrap.test.js#L116-L129)，同账号不同密码并发后明确断言：恰一个成功、恰一个失败、仅一个管理员，且保存的 `passwordHash` 等于成功索引对应的输入密码哈希。不同账号用例也在 [admin-bootstrap.test.js:L101-L114](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/admin-bootstrap.test.js#L101-L114) 增加了赢者账号和密码哈希归属断言。

真实 MySQL 层不是复用统一 fake verifier 假装通过：

1. [mysql.test.js:L499-L526](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L499-L526) 分别执行不同账号、同账号不同密码两轮竞争，两轮均把真实 `hashPassword` 传给初始化服务；不同账号场景在第 507～511 行清理会话、限流和管理员隔离数据后，再执行同账号场景。
2. 公共验证函数 [mysql.test.js:L450-L497](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L450-L497) 断言恰一个成功、一个 `ADMIN_ALREADY_EXISTS`、仅一个管理员，且数据库 ID 与成功 Promise 返回 ID 相同。
3. 第 468～469 行直接用真实 `verifyPassword` 验证数据库哈希：赢者初始密码为 true，另一初始密码为 false。
4. 第 471～474 行创建使用真实 `verifyPassword` 和真实 Argon2id 虚拟哈希的认证服务；第 475～486 行验证赢者账号配另一密码失败，不同账号场景还验证另一账号不能登录。
5. 第 487～494 行在失败尝试后断言零会话，再用赢者初始密码真实登录并断言恰好一个会话；第 495 行退出，避免污染后续场景。

实现仍在慢哈希后才取得专用连接、命名锁和事务，见 [admin-bootstrap.service.js:L9-L24](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/admin-bootstrap.service.js#L9-L24)。AC-01 原缺失分支已有可追踪且非恒真的真实断言。

### 2.3 P2-01：集成 runner 环境读取集中化——已闭环

- [env.js:L44-L68](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js#L44-L68) 新增 runner 专用 zod schema、`parseIntegrationRunnerEnv(source)` 与 `loadIntegrationRunnerEnv()`；zod 对象只输出白名单字段，`DOCKER_BIN` 与继承环境分离。
- [run-docker.js:L12-L54](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L12-L54) 改为接收已解析 source，第 54 行通过 `loadIntegrationRunnerEnv()` 装配；当前文件不再读取 `process.env`，也不再完整展开原始进程环境。
- [run-docker.js:L30-L51](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/run-docker.js#L30-L51) 仅向 Docker 和测试子进程注入白名单环境及临时容器需要的变量。
- [migrations.test.js:L65-L84](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L65-L84) 使用注入式输入并以 `deepEqual` 精确限定输出对象；输入中的 `DB_PASSWORD`、`TEST_DB_PASSWORD` 均不出现在 `baseEnvironment`。
- 全 `server/**/*.js` 静态检索仅在 [env.js:L39-L87](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js#L39-L87) 检出 `process.env`，原旁路已消失。

### 2.4 P2-02：`enable + NULL + enabled` 审计负例——已闭环

[mysql.test.js:L528-L560](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L528-L560) 的 `invalidAudits` 同时包含第 534 行 `enable + NULL + enabled` 和第 535 行 `disable + NULL + disabled`。每条记录均真实插入并断言 3819，最后断言 fixture 租户零审计。当前公共约束 [002_auth_and_tenants_constraints.up.sql:L20-L32](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/002_auth_and_tenants_constraints.up.sql#L20-L32) 的 `before_status IS NOT NULL` 与两类动态负例一致。

### 2.5 P2-03：同时间次排序与最大安全页码——已闭环

[mysql.test.js:L602-L668](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L602-L668) 已补齐两项真实数据验证：

1. 第 605～606 行令 acme、beta 的 `created_at` 完全相同；第 634～640 行断言 beta 在 acme 前，并用 `BigInt` 明确证明 beta ID 更大，排除了仅靠 fixture 顺序假通过。
2. 第 665～667 行以 `Number.MAX_SAFE_INTEGER`、`pageSize=100` 调用真实 service/repository，断言真实 `total === 4` 和 `items: []`。

当前 [tenant.service.js:L9-L17](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L9-L17) 使用 BigInt 计算十进制 offset，[tenant.repository.js:L34-L46](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant.repository.js#L34-L46) 固定 `created_at DESC, id DESC`，并在 offset 已超过 total 时于 COUNT 后安全返回空页。因此该用例验证的是当前实现的真实越界路径；不把它描述为执行了不必要的巨大 OFFSET SELECT。

### 2.6 P2-04：16 KB 与 16385 字节登录请求——已闭环

[auth-security.test.js:L161-L193](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-security.test.js#L161-L193) 使用合法凭据 JSON 加合法 JSON 空白构造请求：

- 第 171～173 行计算并用 `Buffer.byteLength` 断言请求体恰好 16384 字节；第 174～181 行断言 HTTP 200、一次验密和恰好一个会话。
- 第 183～191 行在完全相同的请求后增加一个字节，断言 16385 字节请求为 HTTP 413、业务码 4000，且验密次数和会话数均不增加。
- 第 192 行还断言错误响应不回显密码。当前 [app.js:L29-L34](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/app.js#L29-L34) 保持 `express.json({ limit: '16kb', strict: true })`，实现与测试边界一致。

## 三、本轮前端测试配置回归检查

[vite.config.ts:L13-L26](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/vite.config.ts#L13-L26) 仅将测试 pool 固定为 `vmThreads`；`environment: 'jsdom'`、`tests/**/*.spec.ts` 和 `tests/setup.ts` 均保留，没有设置 `isolate: false`，也没有排除原测试文件。生产 `sourcemap: false` 保持不变。

主线程默认前端测试仍为 8 文件 39/39，随后类型检查与构建通过。该配置调整没有删除 AC 覆盖或降低断言，不构成新问题。非 4010 会话恢复仍有 [auth-router.spec.ts:L68-L86](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/auth-router.spec.ts#L68-L86) 的 `-1/5000` 参数化断言，逐项验证错误页、身份保留和主动重试原路径。

## 四、AC-01～AC-14 最终覆盖结论

| 验收项 | 最终结论 | 当前实现与有效断言 |
| --- | --- | --- |
| AC-01 首个管理员初始化 | **通过** | 命名锁外哈希、TTY 不回显、重复拒绝及两类真实并发均有断言；赢者哈希与真实登录归属见本报告 2.2。 |
| AC-02 账号密码边界与存储 | **通过** | [auth.test.js:L24-L35](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth.test.js#L24-L35) 覆盖账号规范化和密码边界；[migrations.test.js:L94-L107](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L94-L107) 验证 Argon2id、独立盐及 32 字节哈希；16 KB/超限见 2.6。 |
| AC-03 登录成功与失败 | **通过** | [auth.test.js:L37-L86](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth.test.js#L37-L86) 覆盖成功、恢复、退出、未知账号/错误密码统一 4011、虚拟哈希及失败不设置 Cookie；[mysql.test.js:L670-L702](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L670-L702) 验证真实 BIGINT 与 UTC 会话。 |
| AC-04 鉴权、会话失效与退出 | **通过** | [auth-security.test.js:L36-L118](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-security.test.js#L36-L118) 覆盖逐接口凭据矩阵、4030、撤销失败保留 Cookie 和成功退出后失效；[mysql.test.js:L740-L811](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L740-L811) 覆盖真实双超时与清理。 |
| AC-05 登录限流 | **通过** | [auth.test.js:L88-L177](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth.test.js#L88-L177) 覆盖顺序/并发阈值、清理单 scope、双 scope 回滚、失败关闭、锁重试及窗口重置；[mysql.test.js:L704-L738](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L704-L738) 真实验证 6/21 路并发；CHECK 闭环见 2.1。 |
| AC-06 正常创建 | **通过** | [tenant-create.test.js:L25-L48](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-create.test.js#L25-L48) 断言 201、完整字段、trim、默认 enabled 和原子创建审计。 |
| AC-07 并发编码唯一 | **通过** | [mysql.test.js:L562-L582](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L562-L582) 对两个真实 Promise 断言一成功、一 4090、一租户、一创建审计及字符串 BIGINT。 |
| AC-08 输入校验 | **通过** | [tenant-create.test.js:L60-L90](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-create.test.js#L60-L90) 覆盖非法编码、空白/超长字段、未知字段和显式 status，且断言无写入。 |
| AC-09 列表、筛选与分页 | **通过** | [tenant-list.test.js:L28-L77](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-list.test.js#L28-L77) 覆盖分页、OR/AND、大小写和通配符；真实排序、筛选、越界与最大安全页码见 2.5。 |
| AC-10 查看详情 | **通过** | [tenant-list.test.js:L79-L108](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-list.test.js#L79-L108) 覆盖完整只读字段、uint64 最大值、溢出前拒绝和 Number 精度边界；[tenant.schema.js:L3-L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/schemas/tenant.schema.js#L3-L15) 保留 BigInt 范围校验。 |
| AC-11 启停、幂等与停用语义 | **通过** | [tenant-status.test.js:L35-L84](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-status.test.js#L35-L84) 覆盖双向转换、重复状态不 UPDATE/审计/改时间及 4041；[mysql.test.js:L584-L600](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L584-L600) 验证真实并发只写一次转换审计。 |
| AC-12 审计事务与并发状态变更 | **通过** | [tenant-audit.test.js:L7-L67](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-audit.test.js#L7-L67) 和创建故障注入覆盖状态、审计同回滚、UTC 与只追加边界；真实并发证据同 AC-11。 |
| AC-13 独立登录页、安全回跳与统一主题 | **通过** | [LoginView.spec.ts:L55-L130](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/LoginView.spec.ts#L55-L130) 覆盖独立入口、防重、错误和安全回跳；[auth-router.spec.ts:L42-L118](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/auth-router.spec.ts#L42-L118) 覆盖恢复、4010、非 4010 和退出；主题见 6.3。 |
| AC-14 Cookie/CSRF/HTTPS | **通过，但仅限本地生产等价边界** | [auth-security.test.js:L120-L159](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/auth-security.test.js#L120-L159) 覆盖跨站登录、租户写、退出无副作用及 Secure Cookie；[mysql.test.js:L150-L219](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L150-L219) 真实验证 TLS、受保护写、跨站 4031 未落库和 HTTP 308。边界详见第七节。 |

## 五、新发现问题

本轮未发现新的需要登记的问题：

- P0：0 项。
- P1：0 项。
- P2：0 项。

L1-REVIEW-006 的 2 个 P1 和 4 个 P2 均已闭环。本轮迁移、真实集成、runner 环境白名单、精确请求体测试与 Vitest pool 调整没有引入可确认的反向依赖、循环依赖、规格回退、敏感信息泄露或测试覆盖削弱。

## 六、分层、禁区与安全检查

### 6.1 分层与接口

- 后端依赖方向仍为 `routes → controllers → services → repositories`；服务层不处理 req/res 或 HTTP 状态码，CLI/composition 只负责装配。
- 全 `server/src` SQL 关键字检索仅命中五个 repository；[migrations.test.js:L45-L53](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L45-L53) 还对 controllers/services/routes/middlewares 执行跨层 SQL 防守断言。
- repository 未检出引用 services/controllers/routes；未检出反向或循环依赖，P0 为 0。
- 登录、当前会话、退出及租户列表、新建、详情、启停的路径、方法、响应结构和主要错误码与 SPEC 一致。参数化筛选、固定排序及 BigInt offset 当前实现见 [tenant.repository.js:L34-L46](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant.repository.js#L34-L46)。

### 6.2 配置、敏感信息与调试残留

- 全 `server/**/*.js` 的 `process.env` 仅存在于 `config/env.js`；runner 原旁路已消失。
- [server/.env.example:L1-L11](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/.env.example#L1-L11) 的 `DB_PASSWORD` 与 `SESSION_SECRET` 为空白占位，未发现真实硬编码密钥或连接串。集成测试中的固定 `sessionSecret` 明确只用于临时测试库，不是生产凭据。
- `server/src`、`client/src` 未检出 `console.log` 或 `debugger`；客户端源码未使用 localStorage/sessionStorage 保存会话。
- Axios 仍只在 [http.ts:L1-L2](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/api/http.ts#L1-L2) 直接导入，组件没有绕过 API 封装。
- [logger.js:L3-L23](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/logger.js#L3-L23) 保留密码、token、Cookie 和密钥字段 redaction；[error-handler.js:L18-L24](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/middlewares/error-handler.js#L18-L24) 仅记录白名单上下文并向客户端隐藏堆栈、SQL 和内部路径。
- [session-cookie.js:L17-L34](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/session-cookie.js#L17-L34) 保持 Path、HttpOnly、SameSite、Max-Age 与生产 Secure；[require-origin.js:L3-L18](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/middlewares/require-origin.js#L3-L18) 对所有 API 写方法执行严格 Origin 等值校验。

### 6.3 主题、构建、健康检查与禁区

- [main.ts:L1-L8](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/main.ts#L1-L8) 只从主题包导入公共主题入口；[theme.spec.ts:L11-L26](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/theme.spec.ts#L11-L26) 断言无本地公共变量副本，并锁定主题 commit。
- [package-lock.json:L693-L699](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/package-lock.json#L693-L699) 固定 `@happy5333/suite-theme` 到 `7ebecd0da9be59006c02094269a12870cf2f4188`；[vite.config.ts:L13-L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/vite.config.ts#L13-L15) 关闭生产 sourcemap。
- [health.test.js:L7-L20](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/health.test.js#L7-L20) 验证无鉴权 `/health`、标准 404 和隐藏 `x-powered-by`；[server.js:L12-L23](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/server.js#L12-L23) 保持启动前数据库 ping、失败不监听及连接池关闭。
- [.gitignore:L1-L6](file:///c:/Users/Administrator/Documents/L1_PLATFORM/.gitignore#L1-L6) 忽略依赖、构建产物、覆盖率和 `.env`。本 reviewer 未修改任何禁区文件。
- 主线程只提供 `git diff --check` 无输出，本 reviewer 未获得完整 Git diff 或受控环境迁移执行历史，故不能独立保证所有历史改动均未触碰禁区。若 002 已在受控非临时环境执行，仍须按规则使用追加迁移而非改写历史；本轮没有看到这类已执行事实，不能据此虚构 P0。

## 七、依赖审计与本地生产等价 HTTPS 边界

### 7.1 依赖审计

以下均为主线程执行证据，本 reviewer 未运行 audit，也未读取完整审计 JSON：

- 前端、后端 `npm audit --omit=dev` 均为 0，当前没有主线程报告的生产依赖已知审计告警。
- 前端全依赖仍有 4 个 moderate，链路为 `@vue/test-utils → js-beautify → editorconfig/glob/minimatch`，属于开发测试依赖链。
- 当前没有证据表明这 4 项由本轮修改引入，或形成生产运行时可利用路径；未为清零数字而强制升级避免引入未验证回归。该项作为后续常规开发依赖维护信息记录，不另计本轮新 P2，更不阻断本次 SPEC 实现交付。

### 7.2 AC14 证据边界

[mysql.test.js:L88-L229](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L88-L229) 创建临时本地 TLS 反向代理、生产模式 Express 应用和 HTTP 308 服务；客户端使用临时证书作为显式 CA 且 `rejectUnauthorized: true`，并断言证书授权、TLS 协议、Secure Cookie、受保护写入和跨站无副作用。主线程报告本次实际协商为 TLSv1.3。

该结果只证明**本地临时生产等价 TLS 反向代理冒烟**，不表示以下事项已经验证：

- 真实生产 Nginx/Ingress/网关及其受信代理拓扑；
- 公网 DNS、公网可信 CA 证书、公网 HTTPS 可达性；
- 生产防火墙、数据库网络隔离、操作系统定时清理调度；
- 独立生产进程的探活、优雅关闭或发布回滚。

这些属于部署发布验证边界，不把本地 AC14 通过扩展解释为生产上线验收。

## 八、最终结论

**结论：通过。是否允许交付：是，允许当前 L1-SPEC-001 实现交付。**

- L1-REVIEW-006：P1-01、P1-02、P2-01～P2-04 全部闭环。
- 新发现：P0 = 0，P1 = 0，P2 = 0。
- AC-01～AC-14 均有当前实现和可追踪断言；AC14 通过范围严格限定于本地生产等价冒烟。
- 主线程报告的 71/71、TAP 16/16、前端 39/39、类型检查、构建、差异格式检查和生产依赖审计结果已记录，但不是本 reviewer 亲自执行。
- SPEC 第 13.9 条要求的 P0/P1 全部闭环现已满足。上述“允许交付”指当前需求/规格实现交付，不等同于真实生产发布批准；生产发布仍须完成对应部署验证和完整 Git/迁移历史核对。

## 九、质量自查

- [x] 保留 L1-REVIEW-006 原文，只新增 L1-REVIEW-007。
- [x] 逐项读取并核对 L1-REVIEW-006 的 2 个 P1 与 4 个 P2 当前实现及真实断言。
- [x] AC-01～AC-14 均有最终覆盖结论，没有以测试数量替代静态审查。
- [x] 已复核分层、接口、安全、调试残留、禁区证据及本轮新回归风险。
- [x] 新发现 P0/P1/P2 均为 0，结论与问题分级一致。
- [x] 主线程执行证据与 reviewer 静态结论明确分离。
- [x] 依赖审计与本地生产等价 HTTPS 边界均已明确。
- [x] 未修改任何业务代码、测试、配置、需求、规格或规则，未提交 Git。
