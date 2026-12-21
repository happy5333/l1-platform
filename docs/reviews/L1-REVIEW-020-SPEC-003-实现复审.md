# L1-REVIEW-020 SPEC-003 实现复审

| 项目 | 内容 |
| --- | --- |
| 评审编号 | L1-REVIEW-020 |
| 评审对象 | L1_PLATFORM 的 SPEC-003 实现及 L1-REVIEW-019 问题修复 |
| 需求基线 | [L1-REQ-003-应用注册与产品授权.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/requirements/L1-REQ-003-应用注册与产品授权.md) v0.4，已评审通过 |
| 规格基线 | [L1-SPEC-003-应用注册与产品授权.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md) v0.3，已评审通过 |
| 前轮评审 | [L1-REVIEW-019-SPEC-003-实现评审.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/reviews/L1-REVIEW-019-SPEC-003-实现评审.md)：不通过，P0=0、P1=6、P2=5 |
| 评审日期 | 2026-12-21 |
| 评审方式 | 只读静态复审；未执行任何命令、测试、构建、Git 或数据库操作 |
| 执行结果口径 | 修复方报告的后端 226/226、真实 MySQL 68/68、前端 17 文件 166/166、type-check、build 与健康检查结果均**未经本次运行验证** |
| 前轮问题汇总 | P1：已闭环 6、部分闭环 0、未闭环 0；P2：已闭环 4、部分闭环 1（仅测试标题编号残留，见 P2-新-01）、未闭环 0 |
| 新发现问题 | P0=0、P1=0、P2=3 |
| **明确结论** | **通过**：前轮 6 项 P1 全部闭环，无新增阻断问题；可进入联调与收尾阶段 |

## 1. 结论与发布判断

1. 前轮 6 项 P1 已逐项找到实现与测试证据，全部闭环。
2. 前轮 5 项 P2 中 4 项完全闭环；P2-04 主体（测试标题、前端文件名、并发 `updated_at` 断言）已修复，仅 [app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285) 与 [同文件:L340](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L340) 仍残留 AC 编号与用例内容不符的标题瑕疵，降级为新的 P2-新-01，不阻断。
3. 本轮新发现 3 项 P2（测试标题编号、1 处恒真断言、AC-13 顺序集成用例补强建议），无 P0/P1，不阻断合入或联调。
4. 依据 `.trae/rules/project_rules.md` 第 4.3 节，P2 可后续处理；结论为「通过」，可进入联调与收尾阶段。

## 2. 评审边界与交付结果采信说明

### 2.1 本次评审实际完成的工作

- 对照 L1-REQ-003 v0.4、L1-SPEC-003 v0.3（§9.7、§11.1、§12.4、§14.2、§14.3、§14.4、§14.5、§15）逐条核对 L1-REVIEW-019 的 6 项 P1 与 5 项 P2 修复点。
- 静态阅读路由、服务、模型、仓储、错误处理、`.env.example`、迁移测试、后端单元/集成测试与前端测试。
- 搜索业务源码与测试中的 `console.log`、`debugger`、`TODO`、`FIXME`、`.only(`、`.skip(`；确认 `process.env` 只在 `server/src/config/env.js` 读取；确认无临时调试文件（`*.tmp/*.log/*.bak/*.orig/*.swp` 无命中）。
- 未修改任何业务代码、测试代码、需求、规格、规则或锁文件；本次仅新增本评审报告。

### 2.2 交付方报告的结果（未经本次运行验证）

- 后端 `npm test`：226 通过 / 0 失败。
- 后端 `npm run test:integration`：68 通过 / 0 失败（含 AC-04/06/10/16/17/18/19 等）。
- 前端 `npm run test`：17 个测试文件 166 通过 / 0 失败；`npm run type-check`、`npm run build` 通过。
- 服务重启后后端 `http://localhost:3101/health` 正常，前端 `http://localhost:5181` 返回 200。

### 2.3 本次未能独立核验的事项

- reviewer 角色无 Shell / Git 权限，未能执行 `git status` / `git diff --stat`；改动范围与禁区结论基于当前文件内容、`migrations.test.js` 固定基线与源码搜索，不构成对全部历史变更过程的独立证明。
- 所有测试是否实际通过、服务健康检查是否实际成功，均以交付方报告为准，本次未运行验证。

## 3. 前轮问题逐项核验

### 3.1 P1 核验总表

| 编号 | 核验结论 | 实现与测试证据 | 本轮判定说明 |
| --- | --- | --- | --- |
| P1-01 授权列表接口校验先于鉴权 | **已闭环** | [tenant.routes.js:L45-L51](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L45-L51) 已改为 `...authenticated → validate(tenantOnlyParamsSchema,'params') → validate(grantListQuerySchema,'query') → grantController.listByTenant`；应用侧 [app.routes.js:L32-L38](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/app.routes.js#L32-L38) 同样鉴权在前；[app-security.test.js:L110-L125](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-security.test.js#L110-L125) 对两个列表接口断言匿名 + 非法参数得 401/4010、已认证 + 非法参数得 400/4000、合法请求 200。 | 与 SPEC §11.1「鉴权(5) → 写限流(6) → zod(7)」一致；用例可区分「先鉴权」与「先校验」，非空断言。 |
| P1-02 AC-17 缺真实 MySQL 可控重叠证据 | **已闭环** | [app-concurrency.test.js:L177-L209](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L177-L209) 用 `createBarrier(2)` 在 `afterGrantPrecheckBeforeLock` 构造并发停用，断言仅 1 次 `updateStatus`、1 条审计、`updated_at` 仅推进一次且两响应时间一致；[同文件:L211-L253](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L211-L253) 构造开通×停用重叠（两种初始状态），断言 `outcome` 仅 `restored/unchanged`、审计链首尾连续、`updateCalls === audits.length`。钩子位于 [app-grant.service.js:L104](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L104) 预检后、锁对象前。 | 无 sleep、无宽集合断言；同一目标状态竞争不写重复审计或不推进时间已由 L177-L209 验证。 |
| P1-03 AC-18 方向 A 断言过宽且缺应用侧 | **已闭环** | [app-concurrency.test.js:L255-L483](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L255-L483) 覆盖方向 A 四组（租户/应用 × created/restored，均断言 409 + 4096/4097、`data` 为 null、记录与时间不变、无审计残留）与方向 B 四组（租户/应用 × created/restored，断言授权保持 enabled、`currentEffective` 为 false、授权审计仅 1 条且链连续），另加应用重新启用重叠 [L455-L483](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L455-L483)。 | 方向 A 暂停点为 `afterGrantPrecheckBeforeLock`，方向 B 暂停点为 `afterTenantStatusPrecheckBeforeTenantLock` / `afterAppStatusPrecheckBeforeAppLock`（见 [tenant.service.js:L113-L114](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L113-L114)、[app.service.js:L61-L65](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app.service.js#L61-L65)）；断言锁定单一状态码，不再接受 `[200,201,409]`。 |
| P1-04 AC-19 缺真实 MySQL 回滚断言 | **已闭环** | [app-mysql.test.js:L429-L495](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L429-L495) 在真实库对应用新建、应用启停、授权开通/恢复、授权停用四条写路径注入审计失败，断言 500/5000、对应表零残留、`updated_at` 不变、审计零残留；对 `unchanged` 断言 200 且审计 insert 调用数为 0（L491-L494）。 | 覆盖 §14.3「断言回滚范围不得只检查响应码」。 |
| P1-05 AC-16 集团归属独立无证据 | **已闭环** | [app-mysql.test.js:L380-L427](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L380-L427) 用快照对比授权行（含微秒时间）、授权审计总数与列表 `currentEffective`，覆盖归属新增/替换/解除与集团停用/启用，全部 `deepEqual`；并验证未归属租户仍可开通。测试上下文已装配集团/成员仓储与服务 [app-test-context.js:L130-L146](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-test-context.js#L130-L146)。 | 直接覆盖 AC-16 与 §14.3.2「完全独立」。 |
| P1-06 前端状态矩阵测试缺失 | **已闭环** | 新增 [AppFormDialog.spec.ts:L55-L194](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/AppFormDialog.spec.ts#L55-L194)（6 个用例）与 [app-states.spec.ts:L164-L1040](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/app-states.spec.ts#L164-L1040)，按 §12.4 状态矩阵覆盖：加载中/空态（L297、L350、L368）、4010/4030（L397、L451）、4043/4044（L507、L539）、4095/4096/4097（L562、L587）、unchanged（L644）、4000 字段错误（L687）、4290（L739、L759）、网络异常/5000（L808、L883）、提交中（L947、L972、L997、L1018）。 | 均为组件级断言（testid、文案、禁用状态、请求次数、不泄露原始错误），非仅调用 mock。 |

### 3.2 P2 核验总表

| 编号 | 核验结论 | 实现与测试证据 | 本轮判定说明 |
| --- | --- | --- | --- |
| P2-01 列表未输出布尔 `currentEffective` | **已闭环** | [app-grant.js:L62-L66](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/models/app-grant.js#L62-L66) 新增 `mapGrantListItem`，以 `Boolean(Number(row.current_effective))` 输出布尔值；[tenant-app-grant.repository.js:L10](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-app-grant.repository.js#L10)、[L53](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-app-grant.repository.js#L53) 以 SQL `GRANT_CURRENT_EFFECTIVE_SQL AS current_effective` 后统一映射。 | 列表有效性与 SQL 定义一致，并被 AC-14/AC-15 双向断言覆盖。 |
| P2-02 1062 冲突两轮后缺最终锁内重取 | **已闭环** | [app-grant.service.js:L11](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L11) `MAX_INSERT_ATTEMPTS = 2`；[L52-L55](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L52-L55) `decideLocked` 支持 `allowInsert=false`；[L107-L125](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L107-L125) 第 2 次 1062 后调用 `decideLocked(..., { allowInsert:false })` 做最终锁内重取，有记录则返回决策，仍为空才 `logger.warn` 并抛原错（由 [error-handler.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/middlewares/error-handler.js) 映射 5000）。[app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js) 覆盖一次冲突重取与两轮后 5000。 | 与 SPEC §9.7 L806-L811 的「重取 → 重试一次 INSERT → 再重取 → 仍为空 500」一致，无递归或无限重试。 |
| P2-03 `.env.example` 缺写限流参数 | **已闭环** | [.env.example:L13](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/.env.example#L13)、[L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/.env.example#L15) 已补 `WRITE_RATE_LIMIT_WINDOW_MS=60000`、`WRITE_RATE_LIMIT_MAX=30`，与 [env.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js) 默认值一致。 | 模板完整，无真实密钥。 |
| P2-04 测试 AC 标注、文件名与断言瑕疵 | **部分闭环（残留转 P2-新-01）** | [app-mysql.test.js:L320](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L320) 标题已改为时间戳说明；[L357](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L357) 标题已改为 AC-06；前端测试已更名为 [AppListView.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/AppListView.spec.ts)、[AppDetailView.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/AppDetailView.spec.ts)、[TenantAppGrantDrawer.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/TenantAppGrantDrawer.spec.ts)，旧名文件已不存在；[app-concurrency.test.js:L139-L143](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L139-L143) 已补 `updated_at` 仅推进一次与两响应时间一致的断言。**残留**：[app-mysql.test.js:L285](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285)、[L340](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L340) 标题仍误用 AC-13（详见 P2-新-01）。 | 除标题编号外全部闭环，不影响结论。 |
| P2-05 AC-10 直插重复授权未断言 1062 | **已闭环** | [app-mysql.test.js:L366-L378](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L366-L378) 直插重复授权断言 `errno === 1062`（`uk_tenant_app_grants_tenant_app`）。 | 断言精确到 errno 与唯一索引名。 |

### 3.3 新增/修改测试抽查（真假通过判断）

- 后端并发 [app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js)：共 15 个用例（L93、L114、L146、L177、L211、L255、L277、L302、L324、L349、L374、L401、L428、L455），全部通过 `createBarrier` / `createDeferred` 暂停点构造可控重叠；全文件搜索无 `setTimeout` / `sleep` / `delay`；每个用例均有状态码、记录状态、审计条数与审计链连续性断言，未发现与实现同源导致的假通过。
- 后端真实库 [app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js)：17 个用例覆盖建表约束（L38）、CHECK（L104）、RESTRICT（L133）、AC-01～AC-19；断言含 `deepEqual` 快照与行级/审计级计数。
- 前端 [app-states.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/app-states.spec.ts)：28 个 `it`，逐条对应 §12.4 状态矩阵；断言包括 DOM testid、按钮禁用、请求次数与不泄露原始错误，未发现空断言；[AppFormDialog.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/AppFormDialog.spec.ts) 覆盖字段、校验、提交、禁用、错误与重置。
- 仅发现 1 处恒真断言：[app-concurrency.test.js:L241](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L241)，已记录为 P2-新-02，不影响该用例核心不变量的成立。

## 4. 新发现问题（本轮）

### 4.1 P0

无。

### 4.2 P1

无。

### 4.3 P2

| 编号 | 位置 | 问题 | 依据 | 修复建议 |
| --- | --- | --- | --- | --- |
| P2-新-01 | [app-mysql.test.js:L285](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285)、[L340](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L340) | 测试标题 AC 编号与内容不符：L285 标题写 `AC-13/AC-14`，实际覆盖租户侧/应用侧授权列表（AC-14/AC-15）；L340 标题写 `AC-07/AC-13`，实际只停用应用（AC-07），未涉及租户停用（AC-13）。 | SPEC §14.4 AC-13（L1072）为租户停用不级联授权；AC-14（L1073）、AC-15（L1074）为两侧列表。 | 将 L285 改为 `AC-14/AC-15`；L340 去掉 `AC-13`（AC-13 的真实库证据在 [app-concurrency.test.js:L349](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L349)、[L374](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L374)）。 |
| P2-新-02 | [app-concurrency.test.js:L241](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L241) | `assert.equal(disableResponse.body.data.status, 'disabled')` 对停用接口恒为真（真实转换与幂等均返回 disabled），不构成对锁顺序或终态的判别。 | 评审要求中「空断言、恒真断言」检查；核心不变量已由 L250-L251 的审计链与 `updateCalls === audits.length` 承担。 | 删除该行，或改为断言终态与最后一次真实写入一致（例如结合 `row.status` 与审计末条 `after_status`）。 |
| P2-新-03 | [app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js) 整体 | 真实库缺少「停用租户（含多条 enabled/disabled 授权）→ 再启用」的顺序用例；AC-13 当前由单元 [app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js)、集成并发方向 B（[app-concurrency.test.js:L349](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L349)、[L374](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L374)）与列表用例（[app-mysql.test.js:L285](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285)）组合覆盖。 | SPEC §14.4 AC-13（L1072）要求停用期间全部无效、再启用后仅 enabled 且应用 enabled 的记录有效、记录状态/时间/审计不变。 | 建议补一条顺序集成用例：停用租户 → 断言列表 `currentEffective` 全为 false 且授权行/时间/审计不变 → 再启用 → 断言恢复规则。非阻断。 |

### 4.4 观察项（不计入问题计数）

1. [tenant.routes.js:L28-L44](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L28-L44) 既有租户路由（SPEC-001/002）仍为 zod 校验先于 `...authenticated`，与本轮 P1-01 修正后的 app-grants 路由顺序不一致。该部分不属于 SPEC-003 变更范围，本轮未作要求；建议后续统一为「鉴权 → 校验」。
2. [migrations.test.js:L22-L33](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L22-L33) 仅对迁移 001/002 固定 SHA-256，003/004 为结构与回滚断言；与前轮评审口径一致，本次未独立计算哈希。

## 5. 规格一致性与规则合规复核

### 5.1 规格一致性

- 接口路径/方法/请求体/响应体/错误码未变，P2-01 只补充列表布尔字段；P2-02 行为落在 SPEC §9.7 裁决表内。
- 数据模型与迁移 004 未改动；表结构、约束与回滚由 [app-mysql.test.js:L38-L152](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L38-L152) 覆盖。
- 未发现规格未覆盖的新增实现。

### 5.2 分层与禁区

- 依赖方向：routes → controllers → services → repositories 未变；service 仍无 SQL 与 HTTP 细节；SQL 仍集中在 repositories。
- 密钥与调试残留：`server/src`、`client/src` 无 `console.log` / `debugger` / `TODO` / `FIXME`；`process.env` 仅出现在 [env.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js)；新增测试无真实密钥。
- 测试文件：§14.5 列出的后端与前端测试文件均存在；无 `.only` / `.skip`；无临时文件。
- 迁移：001/002 SHA 基线由 `migrations.test.js` 固定（交付报告 `npm test` 通过），003 结构/回滚断言保留，004 为既有新增；本次未触碰。

### 5.3 Git 检查

- reviewer 无 Shell 权限，无法执行 `git status` / `git diff --stat`；以目录清单、文件命名与静态搜索替代，未发现临时调试文件或旧命名残留。

## 6. 质量自查

- [x] 已对照 project_rules.md 全部检查项
- [x] 每个问题都有文件+行号证据
- [x] 每个问题都标注了级别与依据
- [x] 结论明确，与问题分级一致（无 P0/P1，P2 可后续处理）
- [x] 报告已写入 docs/reviews/，编号 L1-REVIEW-020 可追溯

## 7. 结论

**通过**。前轮 6 项 P1 全部闭环；5 项 P2 中 4 项完全闭环，P2-04 主体闭环、仅残留测试标题编号瑕疵（记为 P2-新-01）。本轮问题计数：**P0=0、P1=0、P2=3**。可进入联调与收尾阶段，3 项 P2 建议在收尾提交中一并处理。
