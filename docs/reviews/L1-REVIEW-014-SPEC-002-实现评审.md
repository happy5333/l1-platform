# L1-REVIEW-014 SPEC-002 实现评审

| 项目 | 内容 |
| --- | --- |
| 评审编号 | L1-REVIEW-014 |
| 评审对象 | L1-SPEC-002《集团与租户组》实现、迁移与测试 |
| 需求基线 | L1-REQ-002 v0.6，已评审通过 |
| 规格基线 | L1-SPEC-002 v0.2，已评审通过 |
| 前置评审 | L1-REVIEW-011（需求通过）、L1-REVIEW-013（规格通过） |
| 评审日期 | 2026-12-20 |
| 评审方式 | 只读静态评审；未执行命令、SQL、测试、构建或 Git 操作 |
| **明确结论** | **不通过** |
| 问题统计 | **P0：0；P1：9；P2：2** |

## 1. 结论与发布判断

当前实现不能标记完成，也不能发布。主要原因如下：

1. 规格明确要求真实 MySQL 并发集成证据，但 AC-20、AC-21 没有对应真实库用例；AC-21 的“升序加锁、失败回滚、锁内计数可见性”三个子构造均未分别落地。该缺口是 **P1 阻断项**，不是可用 fake 单元测试或现有 17/17 集成结果替代的 P2 建议。
2. 集团停用存在性预检未使用事务连接；虽然后续仍有 `COUNT ... FOR UPDATE`，本次没有仅凭该点证明生产环境必然发生错误停用，但它违反了同事务与既定调度契约，且现有 fake 测试无法识别连接差异。
3. 只读接口未完整实现“停用集团仍有归属时真实返回并告警”。
4. 集团详情缺少编辑、启停及带集团筛选跳转租户列表的必需入口；停用确认弹窗也没有在确认前读取集团详情的权威数量。
5. 审计中途失败用例名实不符，历史迁移校验值未固定，前端 i18n 技术方案及 HTTP 最后兜底文案不符合已批准规格。

存在未闭环 P1，依据 `.trae/rules/project_rules.md` 第 4.3 节及 L1-SPEC-002 §13.8，结论必须为“不通过”。P2 可后续处理，但不改变本次阻断结论。

## 2. 评审边界与交付结果采信说明

### 2.1 本次评审实际完成的工作

- 阅读 L1-REQ-002 v0.6、L1-SPEC-002 v0.2、L1-REVIEW-013。
- 静态检查 003 up/down、001/002 当前文件、后端分层与十项接口、事务与锁顺序、前端路由/页面/抽屉/i18n/主题、后端与前端测试。
- 搜索业务源码中的 `console.log`、`debugger`、`TODO`、`FIXME` 等调试或临时残留，未命中。
- 未修改实现、测试、规格、规则、锁文件或 Git 状态；本次仅新增本评审报告。

### 2.2 交付方报告的结果

以下均为实现/测试交付方提供的结果，**未经本次评审运行验证**：

- 后端单元/API 测试 153/153 通过；MySQL 集成测试 17/17 通过。
- 本地执行过 003 up/down。
- 前端 type-check 通过、91/91 测试通过、build 通过且未生成 `.map`。
- 交付方报告了浏览器 E2E 场景。

这些结果不能替代本报告指出的测试有效性与覆盖缺口。尤其是现有 MySQL 集成文件主要覆盖 SPEC-001 和 003 结构，不包含 AC-20/AC-21 的集团真实并发构造，因此“17/17”不构成这些验收项的执行证据。

### 2.3 静态评审不能替代的证据

本次未使用 Git diff，也未执行校验和计算，不能仅凭当前工作区内容证明“全部禁区文件均未改动”或“001/002 相对已执行基线完全未改”。历史迁移未改必须由固定校验值和受控交付证据闭环，见 P1-07。

## 3. 规则与实现总览

### 3.1 分层、禁区、安全与调试残留

| 检查项 | 静态结论 |
| --- | --- |
| 依赖方向 | 主路径保持 `routes → controllers → services → repositories → models`，未发现反向依赖或循环依赖证据。 |
| SQL 边界 | SQL 位于 repositories 与 migrations；controllers/services 未直接拼 SQL。 |
| 事务边界 | 事务主要由 services 编排；P1-01 的预检连接使用仍需修复。 |
| 上限单一来源 | 后端 `MAX_GROUPS_PER_TENANT = 3` 位于 [group.js:L2-L5](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/models/group.js#L2-L5)，排序使用 `BigInt`。 |
| 测试钩子暴露 | 生产 composition 使用空操作钩子，见 [composition.js:L18-L20](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/composition.js#L18-L20) 与 [composition.js:L35-L35](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/composition.js#L35-L35)，未发现 HTTP 调试控制面。 |
| 认证与写请求来源 | 新接口复用平台管理员认证、写请求 Origin 校验和统一错误体系；未发现绕过入口。 |
| 密钥与敏感信息 | 所审业务源码未发现真实密钥、连接串或认证凭据硬编码；测试夹具中的伪配置不视为生产密钥。 |
| 调试残留 | 所审 `server/src`、`client/src` 未命中 `console.log`、`debugger`、`TODO`、`FIXME`。 |
| 禁区 diff | 无 Git diff，不能作全量变更事实断言；历史迁移证据缺口单列 P1-07。 |

本次未确认 P0。

### 3.2 迁移 003

静态检查确认：

- 003 仅创建 `tenant_groups`、`tenant_group_memberships`、`tenant_group_audit_logs`、`tenant_group_membership_audit_logs`、`tenant_creation_group_snapshots` 五张表。
- 表结构、字段 COMMENT、InnoDB、utf8mb4、`DATETIME(6)`、唯一键、索引、CHECK 与 `ON DELETE RESTRICT` 的主体形态与规格一致。
- down 按反向依赖顺序删除五张新表。
- 真实集成文件包含 003 结构与 down 用例，见 [mysql.test.js:L411-L487](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L411-L487) 和 [mysql.test.js:L910-L933](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L910-L933)；执行结果仍属交付方报告，未经本次运行验证。
- 001/002 的“历史校验值不变”未被测试固定，见 P1-07。

### 3.3 十项接口契约核对

| 接口 | 静态核对结果 |
| --- | --- |
| `GET /api/system/groups` | 查询、分页、OR/AND、固定排序、聚合计数主体一致；脏数据告警缺失见 P1-02。 |
| `POST /api/system/groups` | 严格输入、trim、201、`tenantCount=0`、创建审计与 4091 映射一致。 |
| `GET /api/system/groups/:id` | 完整对象、真实计数与 4042 一致；脏数据告警缺失见 P1-02。 |
| `PUT /api/system/groups/:id` | 编码不可改、差异审计、幂等和事务内真实计数一致。 |
| `POST /api/system/groups/:id/status` | 状态码、锁内计数、幂等与审计主体存在；预检不在事务连接内，见 P1-01。 |
| `GET /api/system/groups/:id/tenants` | 分页、状态三态、排序与真实 total 主体一致；只读脏数据告警缺失见 P1-02。 |
| `GET /api/system/tenants` | `groupCount` 与 `group=all/unassigned/<id>` 过滤主体一致；停用集团残留告警缺失见 P1-02。 |
| `POST /api/system/tenants` | 初始集合、集团行锁、唯一创建审计和快照同事务的主体实现一致；竞争测试缺口见 P1-05。 |
| `GET /api/system/tenants/:id` | 完整集团项按 ID 排序、不按状态过滤；停用项告警缺失见 P1-02。 |
| `PUT /api/system/tenants/:id/groups` | 租户锁、集团 ID 升序锁、最终关联锁、差异写入与逐条审计主体一致；真实竞争证据缺失见 P1-05。 |

## 4. 问题清单

### P1-01 集团停用存在性预检使用连接池，不在当前事务内

- **级别**：P1，必须修复。
- **位置**：
  - [group.service.js:L101-L110](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L101-L110)
  - [group.repository.js:L28-L35](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/group.repository.js#L28-L35)
  - [group.repository.js:L69-L75](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/group.repository.js#L69-L75)
- **证据**：`setStatus` 已进入 `withTransaction(async (connection) => ...)`，但第 104 行调用的是：

```js
const precheck = await groupRepository.findById(id)
```

repository 的 `findById` 第二参数默认是 `pool`，所以此次读取没有使用 `connection`。后续第 108～110 行才通过事务连接锁定集团并执行 `COUNT ... FOR UPDATE`。
- **测试为何未识别**：fake repository 在未传 executor 时直接读取全局 state，见 [group-fakes.js:L319-L327](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/helpers/group-fakes.js#L319-L327)；[group-status.test.js:L85-L90](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-status.test.js#L85-L90) 只断言事件顺序，不断言连接身份或真实隔离级行为。
- **依据**：L1-SPEC-002 §9.1 第 6 条“所有业务读、写和审计在同一事务完成”（[规格:L589-L598](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L589-L598)）；§9.3 集团停用步骤 1～4（[规格:L625-L642](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L625-L642)）。
- **影响**：违反已批准的事务和 AC-21 调度契约。后续锁定计数仍存在，因此本报告不把它夸大为已证实的生产数据破坏，但当前实现及测试不能证明规定交错下的行为。
- **修复建议**：改为 `groupRepository.findById(id, connection)`；新增真实 MySQL barrier 用例，明确断言预检、集团锁和锁定计数使用同一连接，并验证预检建立快照后提交的归属仍被锁内当前读看到。

### P1-02 只读接口缺少“disabled 集团仍有归属”的完整告警

- **级别**：P1，必须修复。
- **位置**：
  - [group.service.js:L23-L31](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L23-L31)
  - [group.service.js:L60-L63](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L60-L63)
  - [group.service.js:L162-L172](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L162-L172)
  - [tenant.service.js:L20-L49](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L20-L49)
- **证据**：集团列表、详情、旗下清单直接返回结果，没有检测或告警。租户读路径仅有 `group_limit_exceeded` 告警；`getById` 取得完整 `groups` 后只检查数量，没有检查其中是否存在 `status === 'disabled'`。现有 `disabled_group_with_tenants` 与 `membership_with_disabled_group` 告警只出现在启停或归属写入拒绝路径，不是只读路径。
- **依据**：L1-SPEC-002 §4.8 第 3～4 条、§5.4、§7.1、§7.3（[规格:L283-L288](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L283-L288)、[规格:L324-L332](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L324-L332)、[规格:L435-L477](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L435-L477)）；AC-13 要求“真实返回并告警”（[规格:L858-L858](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L858-L858)）。
- **影响**：接口虽能返回部分真实脏数据，但运维无法按契约发现不变量已被破坏；AC-13 未闭环。
- **修复建议**：在集团列表/详情、租户列表/详情、旗下清单五类只读路径补齐有界结构化告警，按请求、异常类型、目标对象去重；保持 HTTP 200 和完整真实响应，不过滤、不截断、不自动修复。补充直接构造 disabled 残留的测试，同时断言响应和告警。

### P1-03 集团详情缺少编辑、启停和带集团筛选的租户列表入口

- **级别**：P1，必须修复。
- **位置**：
  - [GroupDetailView.vue:L25-L28](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L25-L28)
  - [GroupDetailView.vue:L195-L201](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L195-L201)
  - [GroupDetailView.vue:L231-L276](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L231-L276)
  - [GroupDetailView.vue:L299-L330](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L299-L330)
- **证据**：详情页只引入 `fetchGroup/fetchGroupTenants`；工具区只有返回列表，详情标题区没有编辑或启停按钮，清单工具区只有状态筛选，没有 `/tenants?group=<id>` 导航。行内仅有租户详情链接。
- **测试有效性**：测试名称明确称“完整只读详情”，见 [GroupDetailView.spec.ts:L159-L199](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L159-L199)，并未要求上述入口；[GroupDetailView.spec.ts:L333-L344](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L333-L344) 还向只读旗下清单注入规格标明“不适用”的 4094，而真正需要的详情启停 4094 分支不存在。
- **依据**：L1-SPEC-002 §11.2 `GroupDetailView`（[规格:L728-L738](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L728-L738)）、§11.4 适用位置、AC-23（[规格:L868-L868](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L868-L868)）；L1-REQ-002 §5.5 与 AC-23。
- **影响**：核心管理流程只能停留在列表页，详情页不满足已批准功能契约；AC-23/AC-24 未闭环。
- **修复建议**：在详情页接入同一 `GroupFormDialog` 和启停流程，增加 `{ name: 'tenant-list', query: { group: id } }` 入口；保持旗下清单无解绑。测试应断言两个跳转、编辑/启停、4093/4094 及成功后详情与清单同步刷新，不应以只读页面专属注入替代。

### P1-04 停用确认在提交前使用列表行旧值，而非集团详情权威数量

- **级别**：P1，必须修复。
- **位置**：
  - [GroupListView.vue:L339-L347](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L339-L347)
  - [GroupListView.vue:L350-L373](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L350-L373)
  - [GroupListView.vue:L390-L404](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L390-L404)
- **证据**：第 360 行在确认框中直接使用 `group.tenantCount`。虽然定义了 `latestTenantCount`，但它只在收到 4093 后用于错误提示回读，未在确认框打开前调用。
- **测试有效性**：[GroupListView.spec.ts:L419-L468](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupListView.spec.ts#L419-L468) 明确断言确认框首先显示列表值，且只在 4093 后回读详情；这不能证明确认前的数量来自权威详情。
- **依据**：L1-SPEC-002 §11.5 第 6 条“确认对话框展示集团详情返回的真实数量”（[规格:L769-L777](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L769-L777)）；AC-24 三方数量一致与同步刷新的要求（[规格:L869-L869](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L869-L869)）。
- **影响**：列表加载后若归属发生变化，管理员会看到过期数量；当前也没有详情停用入口可提供规定交互。
- **修复建议**：确认前成功读取集团详情并使用其 `tenantCount`，读取失败不得回退旧值冒充权威值；保留 `tenantCount>0` 可点击和 4093 行为。增加归属增删后的同轮刷新测试，断言列表行、详情和确认框三者相等。

### P1-05 缺少 AC-20/AC-21 及相关集团写路径的真实 MySQL 并发集成测试

- **级别**：P1，阻断发布与完成。
- **位置**：
  - [mysql.test.js:L411-L487](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L411-L487) 仅覆盖 003 表结构、外键、CHECK 与重复编码直接插入。
  - [mysql.test.js:L910-L933](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/mysql.test.js#L910-L933) 仅覆盖 down。
  - [group-fakes.js:L149-L159](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/helpers/group-fakes.js#L149-L159) 用一个全局 `transactionChain` 串行执行所有 fake 事务。
  - 规格要求的 `server/tests/integration/group-mysql.test.js` 与 `group-concurrency.test.js` 不存在；实际 integration 目录仅有 `mysql.test.js`、`run-docker.js` 和 `.gitkeep`。
- **证据与判别**：现有 fake 的 `Promise.all` 并没有制造数据库行锁竞争，而是被全局 Promise 链依次执行。例如 [group-create.test.js:L106-L110](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-create.test.js#L106-L110) 和 [tenant-membership.test.js:L183-L189](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership.test.js#L183-L189) 不能证明 MySQL 并发语义。搜索现有真实集成文件，没有 `afterDisablePrecheckBeforeGroupLock`、集团 1205/1213、跨租户集团锁顺序或集团归属竞争用例。
- **依据**：L1-SPEC-002 §12.1～§12.4，尤其 AC-20/AC-21（[规格:L809-L840](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L809-L840)、[规格:L865-L867](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L865-L867)）；§13.4～§13.5 将真实数据库与并发实际执行证据及 AC-21 三个子构造列为完成门槛（[规格:L903-L914](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L903-L914)）。
- **明确判定**：**AC-20/AC-21 真实库覆盖缺席是 P1 阻断项。** 缺少测试不等于已经证明所有实现都错误，但规格把证据本身设为完成条件，因此不得以“单测全绿”放行。
- **同时影响的验收项**：AC-02 的真实同编码竞争、AC-08 的真实并发状态转换、AC-15、AC-18 的创建×停用、AC-20、AC-21、AC-22 均未完整闭环。
- **修复建议**：新增规格指定真实库文件并以 `RUN_DB_TESTS=1` 实际执行、保留未跳过日志。至少分别覆盖：
  1. AC-20：直接重复键被拒绝、直接第 4 条被允许、五类只读真实返回与告警、目标 4 项 4000、合法收敛及差异审计、两个不同三元集合并发。
  2. AC-21-a：两个不同租户、相反输入顺序，通过 barrier 证明双方实际集团锁请求均升序且无 1213。
  3. AC-21-b：独立连接持锁制造 1205，并验证 5000、无自动重试、业务与审计无部分写；1213 可按规格受控故障注入。
  4. AC-21-c：停用预检后、集团锁前暂停，先提交归属，再释放停用，最终必须 4093、状态和时间不变、无审计。
  5. AC-22：启用先、归属先、真正竞争三种顺序，终态均不得出现 disabled 集团有归属。

### P1-06 “第二条审计失败”用例实际在第一条审计就失败，不能证明中途回滚

- **级别**：P1，必须修复。
- **位置**：
  - [tenant-membership-audit.test.js:L66-L75](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership-audit.test.js#L66-L75)
  - [group-fakes.js:L477-L486](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/helpers/group-fakes.js#L477-L486)
- **证据**：用例名为 `when the second audit fails`，但只设置 `failMembershipAudit = true`；fake repository 对每次 insert 都先检查该标志并立即抛错，因此第一审计就失败，不会形成“前一条审计及关联写已成功、后一条失败”的判别场景。
- **依据**：L1-SPEC-002 §12.3 第 1～2 条和 §9.7 第 4 条（[规格:L679-L685](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L679-L685)、[规格:L834-L840](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L834-L840)）；AC-16 明确要求“多条审计中途失败”。
- **影响**：当前测试可能假通过，无法排除只回滚最后一条、遗留先前关联/审计或提前推进时间的实现。
- **修复建议**：实现按第 N 次调用失败的故障注入，至少让第一条成功、第二条失败；在真实事务库或具备等价事务语义的受控 repository 上，断言全部关联、全部审计和 `updated_at` 均恢复到操作前，并覆盖集团创建、编辑、启停及新建租户快照失败。

### P1-07 001/002 历史迁移没有固定校验值，AC-19 的“未改历史”不可判定

- **级别**：P1，必须补齐验收证据。
- **位置**：[migrations.test.js:L20-L47](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L20-L47)。
- **证据**：测试读取 001/002 后只检查表名、约束正则和部分字符串，没有 SHA-256 等基线校验值。即使历史文件被改写但保留这些结构片段，测试仍可能通过。
- **依据**：L1-SPEC-002 §10.3 第 5 条要求“保留 001/002 校验值以证明未改历史”（[规格:L705-L711](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L705-L711)）；AC-19 与 §13.3（[规格:L864-L864](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L864-L864)、[规格:L909-L910](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L909-L910)）。
- **影响**：当前 003 静态形态正确，不足以证明已执行迁移未被修改；这是验收证据缺口，而非本报告断言 001/002 已被改动。
- **修复建议**：将经人工确认的 001/002 up/down 基线 SHA-256 固定到测试或受控迁移清单，逐文件比对；在真实独立库保留 001→002→003 up 与 003→002→001 down 日志及旧表结构前后快照。

### P1-08 前端未按已批准规格引入并注册 Vue I18n，而是新增自研实现

- **级别**：P1，规格实现不一致。
- **位置**：
  - [package.json:L16-L23](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/package.json#L16-L23) 没有 `vue-i18n` 依赖。
  - [main.ts:L1-L8](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/main.ts#L1-L8) 未注册 i18n 插件。
  - [index.ts:L1-L6](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/i18n/index.ts#L1-L6) 与 [index.ts:L131-L159](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/i18n/index.ts#L131-L159) 为自研 ref、资源克隆和正则插值。
- **证据**：三语键集合和占位文案通过对象展开实现，缺键回退也由自研 `resolveMessage` 实现；这些行为测试存在，但不等于实施规定技术方案。规格规定的 `i18n/locales/zh-CN.ts`、`zh-TW.ts`、`en-US.ts` 文件结构也未落地。
- **依据**：L1-SPEC-002 §2 国际化决策明确“新增 Vue 3 兼容的 `vue-i18n`”（[规格:L94-L96](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L94-L96)）；§8.3～§8.4 和 §10.2（[规格:L551-L585](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L551-L585)、[规格:L697-L703](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L697-L703)）。
- **影响**：引入了规格未覆盖的第二套消息解析与回退机制，偏离已经评审过的依赖和维护边界。
- **修复建议**：通过包管理器新增兼容版本 `vue-i18n` 并正常更新锁文件，在 `main.ts` 注册；按规格拆分三份 locale 资源，保留现有键集合、占位文案和缺键 fallback 测试。若决定保留自研方案，必须先由 architect 修正规格并重新评审，不能由实现单方面替代。

### P1-09 HTTP 最后兜底未登记 4042、4091～4094

- **级别**：P1，接口错误处理契约不一致。
- **位置**：[http.ts:L66-L86](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/api/http.ts#L66-L86)。
- **证据**：`fallbackMessage` 只有既有错误码，没有 `4042`、`4091`、`4092`、`4093`、`4094`。当这些响应缺少可用 message 时，只能落到“请求失败，请稍后重试”，其中 4094 还可能被误呈现为可重试未知错误。
- **依据**：L1-SPEC-002 §8.4 明确要求在 `http.ts` 登记这些业务码的非 i18n 最后兜底（[规格:L571-L585](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L571-L585)）；业务码及稳定 message 见 §5.2（[规格:L301-L313](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L301-L313)）。
- **影响**：统一错误规范化在空 message 或兼容旧调用路径时不满足稳定提示；AC-24 的最后防线不完整。
- **修复建议**：补齐五个码及规格固定文案；新增响应 message 为空时的 `normalizeApiError` 测试，特别断言 4094 不进入通用可重试分支。页面仍应优先使用 `i18n/errors.ts`，HTTP 文案只作最后兜底。

### P2-01 租户列表集团筛选一次拉取全部集团，数据量增长时会产生串行请求放大

- **级别**：P2，建议优化。
- **位置**：[TenantListView.vue:L224-L255](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/TenantListView.vue#L224-L255)、[TenantListView.vue:L447-L466](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/TenantListView.vue#L447-L466)。
- **证据**：页面以 `pageSize=100` 循环拉取所有页，再由 `filterable` 在本地过滤；集团总数较大时，首屏请求数随页数增长。
- **依据**：L1-SPEC-002 §8.3 对集团选择控件提出远程搜索与分页、避免一次全量拉取的设计方向（[规格:L569-L569](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L569-L569)）；backend/database 规范要求关注列表查询与响应规模。
- **修复建议**：复用远程关键字搜索与分页模式，同时保留“全部/未归属”两个特殊选项、当前选中集团完整名称以及 disabled 集团可筛选语义。该项可随后续性能优化处理，不单独阻断本次评审。

### P2-02 旗下租户“创建时间”列在后端真实响应中无数据，测试 mock 掩盖了该问题

- **级别**：P2，建议优化。
- **位置**：
  - 后端真实查询只返回 `id/code/name/status`：[tenant-group-membership.repository.js:L83-L91](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-group-membership.repository.js#L83-L91)。
  - 前端把 `createdAt` 声明为可选：[group.ts:L45-L51](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/types/group.ts#L45-L51)。
  - 页面却显示创建时间列：[GroupDetailView.vue:L299-L321](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L299-L321)。
  - 测试 mock 自行补上 `createdAt`：[GroupDetailView.spec.ts:L63-L77](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L63-L77)。
- **证据**：生产响应没有 `createdAt` 时，`formatTime(undefined)` 只显示“—”；测试因 mock 含该字段而断言成功，不能代表真实接口数据。
- **依据**：L1-SPEC-002 §6.6 的清单项契约为 `id/code/name/status`（[规格:L402-L431](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L402-L431)）。
- **修复建议**：当前规格下移除该无效列和可选字段，测试 fixtures 与真实 API 类型保持一致；若确需展示创建时间，应先更新规格和接口契约，不应仅在 mock 中补字段。

## 5. AC-01～AC-24 测试追踪

“可追踪”仅表示静态找到相应实现与用例，不表示本次已运行或通过。凡涉及 P1 的验收项均不得视为闭环。

| AC | 静态覆盖判断 | 主要证据或缺口 |
| --- | --- | --- |
| AC-01 | 可追踪，执行未验证 | `group-create.test.js` 覆盖创建、trim、审计与状态字段拒绝。 |
| AC-02 | **未闭环** | 仅 fake 串行竞争；真实同编码并发缺失，P1-05。 |
| AC-03 | 可追踪，执行未验证 | `group-update.test.js` 与 strict schema 覆盖 code/status 拒绝、同名允许。 |
| AC-04 | 可追踪，执行未验证 | 创建/编辑测试覆盖边界、trim、缺省备注和失败零写入。 |
| AC-05 | 可追踪，执行未验证 | `group-list.test.js` 覆盖筛选、分页、转义、排序与字段。 |
| AC-06 | 基本可追踪 | API 与详情测试存在；无效创建时间列见 P2-02。 |
| AC-07 | 可追踪，执行未验证 | `group-update.test.js` 覆盖差异审计、幂等及真实 `tenantCount`。 |
| AC-08 | **部分覆盖** | 状态与幂等 fake 用例存在；真实并发状态转换缺失，P1-05。 |
| AC-09 | 基本可追踪 | 4093、零副作用、清点后停用有用例；竞争可见性仍由 AC-21 阻断。 |
| AC-10 | 可追踪，执行未验证 | 归属上限、逐项审计和完整集合测试存在。 |
| AC-11 | 可追踪，执行未验证 | 增删组合、空集合、幂等与集团时间不变有 fake 用例。 |
| AC-12 | 可追踪，执行未验证 | 重复、停用、不存在和混排零写入有用例。 |
| AC-13 | **未闭环** | 数量与筛选有 fake 用例；disabled 残留只读告警及真实库构造缺失，P1-02/P1-05。 |
| AC-14 | 可追踪，执行未验证 | `tenant-membership-audit.test.js` 覆盖动作、单值、完整集合和操作人。 |
| AC-15 | **未闭环** | fake 全局串行不能证明真实并发替换、新增×停用，P1-05。 |
| AC-16 | **未闭环** | “第二条审计失败”实际第一条即失败，P1-06。 |
| AC-17 | 部分可追踪 | 安全与错误矩阵用例存在；1205/1213 的真实锁等待/回滚证据由 P1-05 阻断。 |
| AC-18 | **部分覆盖** | 初始集合与快照 fake 用例存在；创建×停用真实竞争缺失，P1-05。 |
| AC-19 | **部分覆盖** | 003 真实结构和 down 用例存在；001/002 校验值未固定，P1-07。 |
| AC-20 | **未闭环，P1 阻断** | 无真实重复键、第 4 条直插、五类只读、收敛及不同三元集合并发用例，P1-05。 |
| AC-21 | **未闭环，P1 阻断** | 升序加锁、失败回滚、锁内计数可见性三个子构造均无真实库证据，P1-05。 |
| AC-22 | **未闭环** | 启用×归属的顺序与真实竞争用例缺失，P1-05。 |
| AC-23 | **未闭环** | 路由/菜单/抽屉主体有用例；详情入口和 i18n 技术契约不符，P1-03/P1-08。 |
| AC-24 | **未闭环** | 部分列表和抽屉状态有用例；详情启停状态、权威确认数量与 HTTP 最后兜底不符，P1-03/P1-04/P1-09。 |

规格 §12.4 的“AC-01～AC-24 均有独立断言映射”当前不成立；§13.4～§13.5 的完成门槛未满足。

## 6. 测试缺口专项结论

### 6.1 严重级别

**测试缺口整体级别：P1（阻断）。**

其中 AC-20/AC-21 是最明确的发布阻断点。原因不是单纯“测试数量少”，而是：

1. 规格将真实 MySQL 与并发实际执行证据列为完成条件。
2. fake 事务被全局串行化，无法对行锁竞争、当前读、锁等待和死锁提供等价证明。
3. AC-21 的三个构造分别验证不同机制，不能相互替代，当前一个也没有真实库落地。
4. 现有 17/17 MySQL 结果只说明已执行的用例通过，不能证明未存在的集团并发用例通过。

### 6.2 其他有效性问题

- P1-06 是明确的用例名实不符，存在假通过风险。
- P1-07 使历史迁移未改无法由测试裁决。
- 集团详情测试按“只读详情”编写，并用只读清单 4094 替代真实详情启停分支，不能覆盖 AC-23/AC-24。
- 前端创建时间测试 fixture 与真实 API 字段不一致，见 P2-02。

## 7. 放行条件

必须完成以下事项并重新评审，直至 P0/P1 全部闭环：

1. 修复 P1-01，使停用所有业务读写使用同一事务连接，并用真实 barrier 用例验证当前读。
2. 修复 P1-02，补齐五类只读接口的 disabled 残留有界告警，保持真实 200 响应。
3. 修复 P1-03、P1-04，补齐集团详情编辑/启停/筛选跳转和确认前权威数量，重写对应 AC-23/AC-24 测试。
4. 按 P1-05 新增并实际执行真实 MySQL 测试；保留 `RUN_DB_TESTS=1` 且未跳过的日志，分别证明 AC-21 三个子构造，并闭环 AC-20、AC-22 及相关竞争项。
5. 修复 P1-06 的第 N 条审计故障注入，断言业务行、关联、审计和时间全部回滚。
6. 按 P1-07 固定 001/002 基线校验值并保留迁移证据。
7. 按 P1-08、P1-09 对齐 Vue I18n、资源文件和 HTTP 最后兜底；若更改技术决策，先完成规格修订与评审。
8. 重新执行后端全部单元/API/真实集成测试，以及前端 test、type-check、build 和 AC-23/AC-24 浏览器验证；结果由后续评审复核。

P2-01、P2-02 可后续处理，但建议在同一轮清理，避免继续扩大无效 UI 与测试 fixture 偏差。

## 8. 可保留的实现点

以下静态实现可作为修复基础，无需推倒重做：

- 003 五表的主体结构与反向 down 顺序。
- routes/controllers/services/repositories 的主分层和 SQL 集中管理。
- `MAX_GROUPS_PER_TENANT` 的后端单一定义、uint64 字符串和 `BigInt` 排序。
- 归属替换的租户锁、集团升序锁、最终关联锁、差异计算与逐条审计主体。
- 集团编辑/启停响应中的事务内 `tenantCount` 统计，以及无变化不写审计、不推进时间的主体逻辑。
- 生产空操作调度钩子、路由懒加载、安全回跳、抽屉完整集合提交、失败保留选择、主题固定版本和生产 sourcemap 关闭。

以上优点不能抵消 P1 完成门槛与功能契约缺口，最终结论仍为 **不通过**。
