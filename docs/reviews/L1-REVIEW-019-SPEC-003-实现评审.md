# L1-REVIEW-019 SPEC-003 实现评审

| 项目 | 内容 |
| --- | --- |
| 评审编号 | L1-REVIEW-019 |
| 评审对象 | L1-SPEC-003《应用注册与产品授权》实现、迁移与测试（后端 + 前端） |
| 需求基线 | L1-REQ-003 v0.4，已评审通过 |
| 规格基线 | L1-SPEC-003 v0.3，已评审通过 |
| 前置评审 | L1-REVIEW-017（需求通过）、L1-REVIEW-018（规格通过） |
| 评审日期 | 2026-12-21 |
| 评审方式 | 只读静态评审；未执行命令、SQL、测试、构建或 Git 操作 |
| **明确结论** | **不通过** |
| 问题统计 | **P0：0；P1：6；P2：5** |

## 1. 结论与发布判断

当前实现不能标记完成，也不能发布。主要原因如下：

1. 新增租户侧授权列表接口 `GET /api/system/tenants/:id/app-grants` 把 zod 校验放在鉴权之前，违反规格 §11.1 明确规定的「鉴权(5) → 写限流(6) → zod(7)」顺序；未认证请求携带非法参数会先得到 4000 而不是 4010。
2. 规格要求真实 MySQL 可控重叠证据的并发 AC 未按规格落地：AC-17 缺少「开通×停用」重叠与幂等不推进 `updated_at` 断言；AC-18 缺少应用侧停用/重新启用与恢复分支，且方向 A 断言接受 `[200, 201, 409]`，属于可让缺少锁内复核的实现通过的假通过风险。
3. AC-19 的审计失败回滚仅在内存假仓储事务中验证，真实 MySQL 集成用例没有对四条写路径注入审计失败并断言四表无残留，不满足 §14.3 的「断言回滚范围不得只检查响应码」。
4. AC-16「集团归属完全独立」在单元与集成测试中均无用例，规格要求的自动化证据缺失。
5. 前端缺少 §14.5 明确列出的 `AppFormDialog.spec.ts` 与 `app-states.spec.ts`；AC-20 指定由 `app-states.spec.ts` 覆盖的十类界面状态（含 4290、5000 等）在现有前端测试中无组件级断言。

存在未闭环 P1，依据 `.trae/rules/project_rules.md` 第 4.3 节及 L1-SPEC-003 §15 完成门槛，结论必须为「不通过」。P2 可后续处理，但不改变本次阻断结论。

## 2. 评审边界与交付结果采信说明

### 2.1 本次评审实际完成的工作

- 阅读 L1-REQ-003 v0.4、L1-SPEC-003 v0.3、L1-SPEC-001 §6.2 与既有评审 L1-REVIEW-014 格式。
- 静态检查迁移 004 up/down、模型/schema/仓储/服务/控制器/路由/中间件、`app.js`/`composition.js`/`config/env.js`、`.env.example`、前端类型/API/路由/布局/视图/组件/i18n/错误映射，以及后端与前端测试。
- 搜索业务源码中的 `console.log`、`debugger`、`TODO`、`FIXME` 等调试或临时残留，未命中；确认 `process.env` 只在 `server/src/config/env.js` 读取。
- 未修改实现、测试、规格、规则、锁文件或 Git 状态；本次仅新增本评审报告。

### 2.2 交付方报告的结果

以下均为实现/测试交付方提供的结果，**执行结果未经本次评审运行验证**：

- 后端单元/API 测试 225/225 通过。
- 真实 MySQL 集成测试 57/57 通过（`RUN_DB_TESTS=1`）。
- 前端 `type-check`、`build` 通过，Vitest 141/141 通过。
- 迁移 004 已在开发库执行。

### 2.3 本次未能独立核验的事项

- 无 Git 与 Shell 权限，无法独立确认迁移 001～003 字节未变。静态可见 [migrations.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L23-L31) 对 001/002 固定了 SHA-256 基线，[migrations.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L60-L87) 对 003 保留结构与回滚断言；该测试是否实际执行未经本次评审运行验证。
- 所有测试是否实际通过、迁移 004 是否已实际执行，均以交付方报告为准，本次未运行验证。

## 3. 规则与实现总览

| 检查项 | 结论 | 证据 |
| --- | --- | --- |
| 分层与依赖方向 | 合规：routes → controllers → services → repositories → models；services 无 req/res/HTTP 状态码；SQL 仅在 repositories 与 migrations；无反向依赖或循环依赖证据 | [app.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/app.routes.js#L21-L38)、[tenant.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L45-L67)、[app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L1-L150) |
| 禁区文件与密钥 | 静态阅读未发现触碰 `.env`、锁文件、构建产物、`.trae`；未发现硬编码密钥、连接串或 token；`.env.example` 仅占位 | [env.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js#L17-L39)、[.env.example](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/.env.example#L1-L15) |
| 调试残留 | 未命中 `console.log`、`debugger`、`TODO`、`FIXME` | 全量搜索 `server/src`、`client/src` |
| 迁移 004 与规格 §4 | 逐项一致：四表、索引、唯一键、CHECK、7 个 RESTRICT 外键、utf8mb4、DATETIME(6)、COMMENT；down 逆序删表不伤既有表 | `server/migrations/004_apps_and_grants.up.sql` / `.down.sql`、[migrations.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L104-L106) |
| 单一使生效入口与 outcome 三态 | 合规：无独立恢复端点；`created`/`restored`/`unchanged` 分支清晰；`unchanged` 不校验主数据状态、不 UPDATE、不审计 | [app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L52-L82)、[app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L17-L70) |
| 4096/4097 优先级与 4044 | 合规：租户先于应用；4096/4097 仅在无记录或恢复分支校验；4044 仅用于停用不存在授权 | [app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L47-L50)、[L99-L102](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L99-L102)、[L130-L136](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L130-L136) |
| 幂等不写审计/不推进时间、不级联 | 合规：应用与授权同状态直接返回；停用租户/应用不触碰授权表 | [app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L68-L70)、[L137-L139](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L137-L139)、[app-status.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-status.test.js#L97-L112) |
| `currentEffective` | 不落库、不参与筛选；列表 SQL 派生列与纯函数并存；映射未消费 SQL 派生列（见 P2-01） | [app-grant.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/models/app-grant.js#L26-L64)、[tenant-app-grant.repository.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-app-grant.repository.js#L4-L10) |
| 锁顺序与事务边界 | 合规：租户行 → 应用行 → 授权行；钩子在预检之后、加锁之前；审计与业务同连接同事务 | [app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L84-L120) |
| 1062 裁决 | 基本合规：同事务同连接重取、两轮上限、审计不重复；第二轮边界与规格裁决表有偏差（见 P2-02） | [app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L106-L120)、[app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L132-L159) |
| 可控钩子 | 合规：三个钩子默认空实现，不读环境变量、无 HTTP 控制面 | [app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L45)、[app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L183-L195) |
| 写限流 | 合规：四个写接口共享 limiter，位置为鉴权之后、zod 之前；阈值经 zod 校验并来自环境变量；4290 响应体一致 | [tenant.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L52-L67)、[app.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/app.routes.js#L22-L31)、[env.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js#L29-L30) |
| 路由中间件顺序 | 不合规：`GET /:id/app-grants` 校验先于鉴权（见 P1-01） | [tenant.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L45-L51) |
| 安全 | 4010/4030/4031 矩阵存在；LIKE 通配符已转义；操作人来自认证主体；错误不解析 message | [app.repository.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/app.repository.js#L7-L9)、[app-security.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-security.test.js#L11-L101) |
| 前端路由/菜单/抽屉/outcome/i18n/主题/sourcemap | 静态阅读符合 §12、§13：懒加载路由、侧栏入口、安全回跳白名单、抽屉、三语键集合一致、仅使用 `var(--...)`、sourcemap 关闭；测试缺指定文件（见 P1-06） | `client/src/router/index.ts`、`client/src/layouts/AdminLayout.vue`、`client/src/utils/redirect.ts`、`client/src/i18n/errors.ts`、`client/vite.config.ts` |

## 4. 问题清单

### P0（阻断）

无。

### P1（必须修复）

#### P1-01 `GET /api/system/tenants/:id/app-grants` 校验先于鉴权，违反 §11.1 中间件顺序

- **级别**：P1
- **位置**：[tenant.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L45-L51)
- **依据**：L1-SPEC-003 §11.1 [L863-L879](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L863-L879)（顺序 5 鉴权、6 写限流、7 zod；[L879](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L879)「未认证或非管理员请求一律先得到 4010/4030」）；AC-01 [L1060](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1060)
- **说明**：该路由先执行 `validate(tenantOnlyParamsSchema, 'params')` 与 `validate(grantListQuerySchema, 'query')`，再执行 `...authenticated`。未认证请求若携带非法 `:id`（如 `abc`）或非法 `status`，会先得到 4000 而不是 4010，与同文件 POST 授权路由 [L52-L67](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L52-L67) 以及 [app.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/app.routes.js#L21-L38) 的「鉴权 → 校验」顺序不一致。现有 AC-01 矩阵 [app-security.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-security.test.js#L11-L12) 使用合法路径参数，无法发现该偏差。
- **修复建议**：把 `...authenticated` 移到两个 `validate` 之前，与同文件 POST 路由及 apps 路由保持一致。

#### P1-02 AC-17 授权状态竞争覆盖不足

- **级别**：P1
- **位置**：[app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L79-L96)
- **依据**：AC-17 [L1076](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1076)；§14.2 第 2 条 [L1038](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1038)
- **说明**：现有用例只构造「停用 × 停用」同目标竞争，缺少规格要求的「开通 × 停用重叠」；也未断言幂等请求不推进 `updated_at`、未断言审计前后状态连续。按 AC-17，最终状态应等于最后一次写入，审计条数等于真实转换次数，同目标竞争不重复写审计或推进时间。
- **修复建议**：使用 `afterGrantPrecheckBeforeLock` 构造使生效与停用两个方向的真实重叠，断言最终状态、审计动作序列与条数、以及未发生真实转换的一方 `updated_at` 不变。

#### P1-03 AC-18 授权与主数据竞争覆盖不足且方向 A 断言过松

- **级别**：P1
- **位置**：[app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L98-L162)（尤其 [L119](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L119)）
- **依据**：AC-18 [L1077](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1077)；§14.2 第 3、4 条 [L1039-L1044](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1039-L1044)
- **说明**：
  1. 缺少「使生效 × 应用停用」（应 4097）与「使生效 × 应用重新启用」两个规格明确要求的重叠场景；现有两个方向都只覆盖 `created` 分支，缺少 `restored` 分支（规格要求「覆盖开通与恢复两个写入分支」）。
  2. 方向 A 在租户停用已提交后释放使生效请求，按 §14.2.4 [L1041](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1041) 锁内应确定读到租户 `disabled` 并返回 4096；但 [L119](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L119) 断言 `[200, 201, 409].includes(status)`，即使实现缺少锁内主数据复核也能通过，属于假通过风险。
- **修复建议**：将方向 A 断言收紧为 409 且 `code=4096`；补充应用侧停用/重新启用与 `restored` 分支的可控重叠用例（`afterAppStatusPrecheckBeforeAppLock` + `afterGrantPrecheckBeforeLock`），并断言任何顺序下无部分写入、孤立审计或错误 `currentEffective`。

#### P1-04 AC-19 审计失败回滚缺少真实 MySQL 断言

- **级别**：P1
- **位置**：[app-audit.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-audit.test.js#L61-L73)、[app-status.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-status.test.js#L86-L95)、[app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L161-L181)；[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L1-L365) 无审计失败注入用例
- **依据**：§14.3 [L1048-L1053](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1048-L1053)（尤其 [L1050-L1052](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1050-L1052)）；AC-19 [L1078](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1078)
- **说明**：四条写路径（应用创建、应用启停、使授权生效 `created`/`restored`、授权停用）的审计失败回滚全部通过 `server/tests/helpers/app-fakes.js` 的内存假仓储验证，事务语义是假实现；真实 MySQL 集成用例没有包装 `app-audit.repository` 与 `tenant-app-grant-audit.repository` 注入审计写入失败，也没有读取测试库断言业务行、状态、`updated_at`、审计行全部无残留。按 §14.3 第 2 条「不得只检查响应码」，内存假仓储不能替代 InnoDB 真实回滚断言。
- **修复建议**：在 `app-mysql.test.js` 使用 `createAppMysqlContext` 的 repository 覆盖能力，对四条写路径逐一注入审计抛错，断言 5000 且四张业务/审计表无残留，并断言 `outcome=unchanged` 幂等分支不触发审计写入。

#### P1-05 AC-16「集团归属完全独立」无自动化用例

- **级别**：P1
- **位置**：无对应测试文件；[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L320) 标题标注「AC-15/AC-16」但实际断言的是 UTC 时间戳；`server/tests` 下 app-* 用例均未调用集团归属接口
- **依据**：AC-16 [L1075](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1075)
- **说明**：AC-16 要求对归属多个集团的租户执行新增、替换、解除归属与集团启停后，断言授权条数、授权 `updated_at`、`currentEffective`、授权审计均无变化，且未归属租户仍可正常开通。当前没有任何用例覆盖该链路。实现层授权路径确实未引用集团表，但完成门槛要求 AC-01～AC-20 全部可追踪（§15 [L1121](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1121)），缺证据不能视为通过。
- **修复建议**：在 `app-mysql.test.js` 增加 AC-16 用例，通过 `/api/system/tenants/:id/groups` 与 `/api/system/groups/:id/status` 变更集团归属与状态，前后对比 `tenant_app_grants`、`tenant_app_grant_audit_logs` 与列表 `currentEffective`；并覆盖未归属租户开通授权。

#### P1-06 前端缺少 §14.5 指定的 `AppFormDialog.spec.ts` 与 `app-states.spec.ts`

- **级别**：P1
- **位置**：`client/tests/` 现有文件列表（Glob 结果）不含 `AppFormDialog.spec.ts`、`app-states.spec.ts`；[app-list.spec.ts](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/app-list.spec.ts#L1-L325) 仅覆盖列表加载、字段、筛选分页、三类空态、4095、4000、防重复提交、网络重试与详情链接
- **依据**：§14.5 [L1102-L1107](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1102-L1107)；AC-20 [L1079](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1079)（「十类界面状态由 `app-states.spec.ts` 覆盖」）；§12.4 [L951-L963](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L951-L963)
- **说明**：AC-20 明确指定由 `app-states.spec.ts` 覆盖十类界面状态，该文件不存在；`AppFormDialog.spec.ts` 亦不存在。全量搜索 `client/tests` 对 4290 无任何断言，新增页面与抽屉的 5000 未知错误、提交中状态、4096/4097 文案区分等也缺少组件级用例。交付方自报 141 个前端用例通过，不能替代规格指定文件缺失。另现有文件名 `app-list.spec.ts`、`app-detail.spec.ts`、`app-grant-drawer.spec.ts` 与 §14.5 列表不一致（见 P2-04）。
- **修复建议**：新增 `AppFormDialog.spec.ts` 与 `app-states.spec.ts`，按 §12.4 状态矩阵逐项覆盖（4010、4030、4043、4044、4095、4096、4097、4290、5000、`unchanged`、网络异常、提交中），并对 4096 与 4097 文案必须区分做显式断言。

### P2（建议优化）

#### P2-01 列表映射未消费 SQL 派生列 `current_effective`

- **级别**：P2
- **位置**：[tenant-app-grant.repository.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-app-grant.repository.js#L4-L10)、[L43-L48](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-app-grant.repository.js#L43-L48)；[app-grant.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/models/app-grant.js#L36-L44)、[L62-L64](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/models/app-grant.js#L62-L64)
- **依据**：§3.4.1 [L136](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L136)
- **说明**：列表 SQL 已选择 `current_effective AS current_effective`，但 `mapGrant` 与 `mapGrantListItem` 只用三表状态经纯函数重算，没有读取该列。当前两处逻辑等价（集成用例 [app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285-L318) 断言 SQL 派生与纯函数一致），但违背「由 SQL 派生列映射为布尔值」的约定，留下两套口径漂移风险。
- **修复建议**：让 `mapGrantListItem` 优先消费 `row.current_effective` 并转为布尔；纯函数仅保留给写路径。

#### P2-02 第二次 1062 未按裁决表做最终锁内重取

- **级别**：P2
- **位置**：[app-grant.service.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/app-grant.service.js#L106-L120)
- **依据**：§9.7 [L806-L807](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L806-L807)、[L811](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L811)
- **说明**：实现为「初次 INSERT + 1 次重试」，第二次 1062 直接记 warn 并抛 5000；规格裁决表「重取为空 → 再次 1062 则再重取一轮，取决于重取结果」，极端并发下若重取发现 `enabled` 应返回 200 `unchanged`，当前返回 5000。属 fail-closed、无数据破坏，但结果集合与规格不一致。
- **修复建议**：第二次 1062 后再做一次 `SELECT ... FOR UPDATE` 并按裁决表分流（仍为空才 5000），或在规格中同步修订该行，使实现与规格一致。

#### P2-03 `.env.example` 限流变量留空与「缺省」注释矛盾

- **级别**：P2
- **位置**：[.env.example](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/.env.example#L12-L15)、[env.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/config/env.js#L29-L30)
- **依据**：§11.2 [L886-L891](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L886-L891)
- **说明**：模板中 `WRITE_RATE_LIMIT_WINDOW_MS=`、`WRITE_RATE_LIMIT_MAX=` 留空，注释写「缺省 60000 / 30」；但 dotenv 会将空值设为 `''`，`z.coerce.number()` 得到 0，触发 `min(1000)` / `min(1)` 启动失败。照抄模板不填值无法启动，与注释「缺省」矛盾。
- **修复建议**：删除这两行或直接填写 `60000` / `30`；或在 env 层把空串按未设置处理。

#### P2-04 测试 AC 标注、文件命名与断言瑕疵

- **级别**：P2
- **位置**：[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L320)、[L340](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L340)、[L357](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L357)；[app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L43-L58)；`client/tests/app-list.spec.ts` 等文件名
- **依据**：AC 表 [L1056-L1081](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1056-L1081)；§14.5 [L1102-L1107](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1102-L1107)；AC-06 [L1065](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1065)
- **说明**：`app-mysql.test.js` [L320](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L320) 标「AC-15/AC-16」实为 UTC 时间戳断言；[L340](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L340) 标「AC-17/AC-19」实为不级联断言；[L357](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L357) 标「AC-21」而规格仅有 AC-01～AC-20。前端测试文件名与 §14.5 列表不一致（`app-list.spec.ts` / `app-detail.spec.ts` / `app-grant-drawer.spec.ts` 对 `AppListView.spec.ts` / `AppDetailView.spec.ts` / `TenantAppGrantDrawer.spec.ts`）。AC-06 并发用例 [L43-L58](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L43-L58) 未断言幂等请求不推进 `updated_at`（顺序用例 [app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L201-L219) 已断言）。
- **修复建议**：修正用例标题的 AC 编号；统一前端测试文件名与 §14.5；为并发幂等用例补充 `updated_at` 断言。

#### P2-05 AC-10 缺少直接 SQL 重复插入被唯一键拒绝的断言

- **级别**：P2
- **位置**：[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L38-L103)（仅断言索引与约束存在）、[app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L60-L77)（仅覆盖 API 路径）
- **依据**：AC-10 [L1069](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-003-应用注册与产品授权.md#L1069)
- **说明**：AC-10 明确要求「直接以 SQL 重复插入同一 `(tenant_id, app_id)` 被唯一键拒绝」，当前集成用例没有该直接 SQL 断言。唯一键存在性已由 DDL 用例断言，并发路径也已覆盖，故列为 P2。
- **修复建议**：在迁移/约束用例中补充一次 `INSERT INTO tenant_app_grants` 重复写入并断言 `errno=1062`。

## 5. AC-01～AC-20 覆盖核对表

说明：以下均为静态核对结果，测试执行结果未经本次评审运行验证。

| AC | 证据 | 核对结论 |
| --- | --- | --- |
| AC-01 认证与权限 | [app-security.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-security.test.js#L11-L101)；[tenant.routes.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/routes/tenant.routes.js#L45-L51) | 基本覆盖；新 GET 路由顺序偏差见 P1-01 |
| AC-02 正常新建应用 | `app-create.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L154-L174) | 覆盖 |
| AC-03 应用输入边界 | `app-create.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L176-L199) | 覆盖 |
| AC-04 应用编码并发唯一 | [app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L22-L41)（请求级 barrier 双并发） | 覆盖 |
| AC-05 应用列表 | `app-list.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L176-L199) | 覆盖 |
| AC-06 应用详情与启停 | `app-detail.test.js`、`app-status.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L201-L219)、[app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L43-L58) | 覆盖；并发用例缺 `updated_at` 断言（P2-04） |
| AC-07 停用应用保留授权 | [app-status.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-status.test.js#L97-L112)、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L340-L355) | 覆盖 |
| AC-08 首次开通授权 | [app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L17-L36)、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L221-L252) | 覆盖 |
| AC-09 前置状态与不存在对象 | [app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L72-L105)、`app-grant-disable.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L254-L283) | 覆盖 |
| AC-10 唯一与并发开通 | [app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L60-L77) | 部分覆盖；缺直接 SQL 重复插入断言（P2-05） |
| AC-11 停用、恢复与重复 | [app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L38-L70)、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L221-L252) | 覆盖 |
| AC-12 主数据停用后的幂等与停用 | [app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L55-L105)、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L264-L283) | 覆盖 |
| AC-13 停用租户不级联授权 | [app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L55-L70)、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285-L318) | 覆盖（静态核对） |
| AC-14 租户侧授权列表 | `app-grant-list.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285-L318) | 覆盖 |
| AC-15 应用侧授权列表 | `app-grant-list.test.js`、[app-mysql.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-mysql.test.js#L285-L318) | 覆盖 |
| AC-16 集团归属完全独立 | 无对应测试 | **未覆盖（P1-05）** |
| AC-17 授权状态竞争 | [app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L79-L96) | **部分覆盖（P1-02）** |
| AC-18 授权与主数据竞争 | [app-concurrency.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/app-concurrency.test.js#L98-L162) | **部分覆盖（P1-03）** |
| AC-19 审计事务与失败回滚 | [app-audit.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-audit.test.js#L61-L73)、[app-status.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-status.test.js#L86-L95)、[app-grant-effective.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-grant-effective.test.js#L161-L181)（均为内存假仓储） | **部分覆盖（P1-04）** |
| AC-20 隔离、下游副作用与页面安全 | `app-isolation.test.js`、`app-db-scope.test.js`、`auth-router.spec.ts`、`redirect.spec.ts`、[app-security.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-security.test.js#L11-L101)、[app-audit.test.js](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/app-audit.test.js#L75-L86)；`app-states.spec.ts` 缺失 | **部分覆盖（P1-06）** |

## 6. 结论

本次评审共发现 **P0：0；P1：6；P2：5**。存在 6 项未闭环 P1（P1-01～P1-06），依据 `.trae/rules/project_rules.md` 第 4.3 节「存在未闭环 P1 问题：禁止标记完成」，本次实现评审结论为 **不通过**。

P1 问题修复后需重新提交评审，直至闭环；P2 可在后续处理，不改变本次阻断结论。
