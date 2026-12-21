# L1-REVIEW-015 SPEC-002 实现复审

## 1. 评审信息

| 项目 | 内容 |
| --- | --- |
| 评审编号 | L1-REVIEW-015 |
| 评审对象 | L1_PLATFORM 的 SPEC-002 实现及前轮问题修复 |
| 规格基线 | [L1-SPEC-002-集团与租户组.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md) v0.2 |
| 需求基线 | [L1-REQ-002-集团与租户组.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/requirements/L1-REQ-002-集团与租户组.md) v0.6 |
| 前轮评审 | [L1-REVIEW-014-SPEC-002-实现评审.md](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/reviews/L1-REVIEW-014-SPEC-002-实现评审.md)：不通过，P0=0、P1=9、P2=2 |
| 评审日期 | 2026-12-20 |
| 评审方式 | 静态、只读复审；未执行任何测试、构建、Git diff、SHA 计算或浏览器操作 |
| 执行结果口径 | 修复方报告的后端 158/158、真实 MySQL 33/33、前端 103/103、type-check、build 与浏览器结果均**未经本次运行验证** |
| 前轮问题汇总 | P1：已闭环 8、部分闭环 1、未闭环 0；P2：已闭环 2、部分闭环 0、未闭环 0 |
| 新发现问题 | P0=0、P1=0、P2=0 |
| **明确结论** | **不通过**：前轮 P1-04 仍为部分闭环，AC-24 的关键组合断言尚未补齐 |

本报告中的“已闭环”表示本轮找到了对应实现与测试证据，并能与修复方交付日志对应；不表示 reviewer 本次独立运行通过。没有 Git diff 时，本报告只对当前读取到的文件内容作结论，不扩大为对全部历史变更过程的独立证明。

## 2. 交付方执行结果与证据边界

1. 后端普通测试日志 [l1-review014-unit.log:L1101-L1109](file:///C:/Users/Administrator/AppData/Local/Temp/l1-review014-unit.log#L1101-L1109) 记录 158 tests、158 pass、0 fail、0 skipped。该日志由修复方交付，本次未重新执行。
2. 真实数据库日志 [l1-review014-mysql-all.log:L1-L110](file:///C:/Users/Administrator/AppData/Local/Temp/l1-review014-mysql-all.log#L1-L110) 列出 9 个 SPEC-002 并发用例与 7 个 SPEC-002 真实库用例；[同日志:L203-L224](file:///C:/Users/Administrator/AppData/Local/Temp/l1-review014-mysql-all.log#L203-L224) 还包含 003/002/001 down 及总计 33 tests、33 pass、0 fail、0 skipped。日志中的用例名与当前测试文件能够对应，但本次未重新连接 MySQL 验证。
3. 修复方另报告前端 type-check 通过、103/103 测试通过、build 无 `.map`、浏览器复验正常。上述结果均未经本次运行验证；静态配置只能证明 [vite.config.ts:L13-L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/vite.config.ts#L13-L15) 保持 `sourcemap: false`，不能替代本次构建产物检查。
4. 本轮未使用 Git diff，也未重新计算迁移文件哈希。历史迁移结论限于“当前测试已固定四个人工基线 SHA-256，且交付方普通测试日志未报告失败”，不额外声称已独立证明全部历史变更过程。

## 3. 前轮问题逐项核验

### 3.1 P1 核验总表

| 编号 | 核验结论 | 实现与测试证据 | 本轮判定说明 |
| --- | --- | --- | --- |
| P1-01 停用预检不在事务连接内 | **已闭环** | [group.service.js:L114-L146](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L114-L146) 的预检、调度点、集团锁和锁定计数均使用同一 `connection`；[group-status.test.js:L84-L93](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-status.test.js#L84-L93) 严格比较三个 executor；[group-concurrency.test.js:L143-L200](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L143-L200) 在预检后暂停、先提交归属，再断言 4093、状态与时间不变、无停用审计及连接身份一致。 | 同时修复了连接身份与真实当前读判别场景；真实执行结果引用交付日志，未经本次运行验证。 |
| P1-02 五类只读路径缺少 disabled 残留告警 | **已闭环** | 集团列表、详情、旗下清单分别见 [group.service.js:L22-L41](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L22-L41)、[group.service.js:L70-L76](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L70-L76)、[group.service.js:L175-L188](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L175-L188)；租户列表与详情见 [tenant.service.js:L26-L69](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L26-L69)。[group-mysql.test.js:L52-L147](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L52-L147) 对五个 operation 分别断言 HTTP 200、真实响应和每请求一条聚合告警，并确认内部告警字段不泄露到响应。 | 告警按请求聚合，读路径不过滤、不截断、不自动修复，符合 AC-13/AC-20。 |
| P1-03 集团详情缺管理入口与筛选跳转 | **已闭环** | 编辑流程见 [GroupDetailView.vue:L241-L305](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L241-L305)，启停流程见 [GroupDetailView.vue:L307-L378](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L307-L378)，按钮见 [GroupDetailView.vue:L430-L448](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L430-L448)，带集团筛选的租户列表入口与租户详情入口见 [GroupDetailView.vue:L491-L500](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L491-L500)、[GroupDetailView.vue:L559-L564](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L559-L564)。[GroupDetailView.spec.ts:L169-L209](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L169-L209)、[GroupDetailView.spec.ts:L283-L300](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L283-L300)、[GroupDetailView.spec.ts:L352-L457](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L352-L457) 覆盖入口、编辑/启停、4093/4094 和刷新。清单仍无解绑入口。 | 前轮用“只读清单注入 4094”替代详情启停分支的错误测试方式已消除。 |
| P1-04 停用确认数量与三方同步断言 | **部分闭环，仍为 P1** | 列表确认前调用 `fetchGroup` 并以 `authoritativeGroup.tenantCount` 生成弹窗，见 [GroupListView.vue:L345-L379](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L345-L379)；详情页同样先 `readLatestGroup`，见 [GroupDetailView.vue:L307-L341](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L307-L341)。[GroupListView.spec.ts:L419-L502](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupListView.spec.ts#L419-L502) 覆盖权威预读、4093 回读及预读失败不使用旧值；[GroupDetailView.spec.ts:L379-L440](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L379-L440) 覆盖详情权威数量与 4093 回读。**但现有测试只分别验证列表—确认框、详情—确认框或详情—清单，没有在同一场景断言“列表行 = 集团详情 = 停用确认框”，也没有覆盖归属增删后的同轮同步刷新。** | 实现缺陷主体已修，规格 AC-24 明确要求的组合测试仍缺失，不能把“实现已修”直接等同为该项全部闭环。详见第 4 节。 |
| P1-05 真实 MySQL 并发集成测试缺席 | **已闭环** | 真实装配、迁移与清库见 [group-test-context.js:L62-L165](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-test-context.js#L62-L165)、[group-test-context.js:L193-L275](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-test-context.js#L193-L275)。[group-mysql.test.js:L32-L179](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L32-L179) 覆盖 AC-02、AC-20；[group-concurrency.test.js:L37-L200](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L37-L200) 分别覆盖 AC-21-a/b/c；[group-concurrency.test.js:L202-L438](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L202-L438) 覆盖 AC-22、AC-15、AC-08、AC-18。两个文件均以 `RUN_DB_TESTS=1` 控制且未设置时明确 skip。 | fake 全局串行事务不再被用来冒充这些真实并发结论；33/33 且 0 skipped 是交付日志结果，未经本次运行验证。 |
| P1-06 第二条审计失败用例名实不符 | **已闭环** | [tenant-membership-audit.test.js:L66-L79](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership-audit.test.js#L66-L79) 使用按第 2 次调用失败的注入；[group-mysql.test.js:L234-L266](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L234-L266) 在真实库断言 attempts=2、successes=1，并验证全部关联、审计和 `updated_at` 回滚；[group-concurrency.test.js:L109-L141](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L109-L141) 还覆盖第二条审计注入 1213 且无重试。 | 已形成“第一条成功、第二条失败”的真实判别点，不再是第一条即失败的假通过。 |
| P1-07 历史迁移无固定校验值 | **已闭环** | [migrations.test.js:L22-L33](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L22-L33) 固定 001/002 up/down 四个 SHA-256，并逐文件读取当前字节计算比对；[group-test-context.js:L87-L123](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-test-context.js#L87-L123) 顺序执行真实迁移。 | 当前文件与固定基线的自动裁决机制已存在；本次未独立计算 SHA，也未用 Git diff 证明全部历史过程。 |
| P1-08 未按规格采用 Vue I18n | **已闭环** | [package.json:L16-L23](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/package.json#L16-L23) 已加入 `vue-i18n`，锁文件锁定 11.5.2；[main.ts:L1-L9](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/main.ts#L1-L9) 注册插件；[i18n/index.ts:L1-L42](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/i18n/index.ts#L1-L42) 使用 `createI18n`，默认和 fallback 均为 `zh-CN`；[zh-TW.ts:L1-L5](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/i18n/locales/zh-TW.ts#L1-L5) 与 [en-US.ts:L1-L5](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/i18n/locales/en-US.ts#L1-L5) 按占位口径展开 zh-CN。[group-navigation.spec.ts:L188-L210](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/group-navigation.spec.ts#L188-L210) 验证三语键集合、占位文案和测试副本缺键回退。 | 已移除前轮自研消息解析方案，技术栈与资源结构回到已批准规格。锁文件属依赖正常变更，不视为禁区问题。 |
| P1-09 HTTP 最后兜底缺五个业务码 | **已闭环** | [http.ts:L66-L91](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/api/http.ts#L66-L91) 已登记 4042、4091～4094 固定文案；[http.spec.ts:L71-L90](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/http.spec.ts#L71-L90) 对五个码逐一构造空 message 并断言固定兜底，4094 额外断言不可重试；[errors.ts:L9-L12](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/i18n/errors.ts#L9-L12) 仅网络、5000 或 HTTP 5xx 可重试。 | 4094 不再落入通用可重试未知错误分支。 |

### 3.2 P2 核验总表

| 编号 | 核验结论 | 实现与测试证据 | 本轮判定说明 |
| --- | --- | --- | --- |
| P2-01 集团筛选全量循环拉取 | **已闭环** | [useTenantGroupMembership.ts:L22-L81](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/composables/useTenantGroupMembership.ts#L22-L81) 每次只请求指定页，固定 `pageSize=20`，远程搜索回到第 1 页，翻页只加载目标页，没有全页循环；[TenantListView.vue:L237-L301](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/TenantListView.vue#L237-L301) 对直链且不在当前选项页的集团通过详情补全。[TenantListView.spec.ts:L390-L456](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/TenantListView.spec.ts#L390-L456) 覆盖远程搜索、第二页、停用集团完整名称和筛选请求。 | 消除了请求数随集团总页数增长的实现，保留特殊选项与 disabled 集团可筛选语义。 |
| P2-02 旗下租户无效创建时间列 | **已闭环** | [group.ts:L45-L50](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/types/group.ts#L45-L50) 的 `GroupTenantItem` 仅含 `id/code/name/status`；[GroupDetailView.vue:L537-L570](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L537-L570) 表头与行单元格不再渲染创建时间；[GroupDetailView.spec.ts:L191-L197](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L191-L197) 同步断言五列表头。 | 前端类型、真实接口和测试 fixture 口径已一致。 |

## 4. 未闭环问题清单

### P1-04（前轮遗留）AC-24 三方数量一致及归属增删后的同轮刷新断言仍缺失

- **级别**：P1，必须修复；属于前轮问题未完全闭环，不是新发现问题。
- **位置**：
  - [GroupListView.spec.ts:L453-L502](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupListView.spec.ts#L453-L502)：能证明列表行与确认框使用最新详情数量，但场景没有挂载并核对集团详情页。
  - [GroupDetailView.spec.ts:L379-L440](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L379-L440)：能证明详情与确认框使用权威数量，但场景没有核对集团列表行。
  - [GroupDetailView.spec.ts:L352-L377](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L352-L377)：核对的是编辑成功后的详情与清单 `total`，不是归属增删后的列表行、详情和确认框三方一致性。
- **已修复部分**：列表与详情的停用确认均先读集团详情；预读失败不会打开使用列表旧值的确认框。实现证据分别见 [GroupListView.vue:L345-L379](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupListView.vue#L345-L379) 和 [GroupDetailView.vue:L307-L341](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/views/GroupDetailView.vue#L307-L341)。
- **仍缺证据**：对 `client/tests` 全部 `tenantCount`、`tenant-count`、`group-tenant-count` 相关断言进行核对后，未找到将三处放入同一测试场景、并在归属增加/移除后的同轮刷新中断言三者相等的用例。三个独立测试分别写入相同的 mock 数字，不能替代该组合断言。
- **依据**：[L1-SPEC-002 §12.4 AC-24](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L841-L870) 明确要求“集团列表该行所属租户数量 = 集团详情 `tenantCount` = 停用确认弹窗展示数量，且在归属增删后的同一次刷新内三者同步更新并仍相等”；§11.5 第 6 条见 [规格:L768-L776](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/specs/L1-SPEC-002-集团与租户组.md#L768-L776)。对应需求为 [L1-REQ-002 AC-24](file:///c:/Users/Administrator/Documents/L1_PLATFORM/docs/requirements/L1-REQ-002-集团与租户组.md#L624-L630)。
- **影响**：AC-24 仍有测试缺口，规格要求的独立断言映射未完全成立；前轮 P1 尚未全部闭环，按项目规则不得标记完成或放行。
- **修复建议**：增加一个共享同一模拟后端状态的跨视图测试场景，覆盖归属增加与移除后的规定刷新流程；在每个刷新轮次中分别读取集团列表行、集团详情和停用确认框的最新渲染值并严格断言相等。保留现有“预读失败不弹框、不使用旧值”和 4093 回读用例，不得以截图或三个互不相干的 mock 场景替代。补齐后重新执行前端测试、type-check、build 与 AC-24 浏览器复验，并提交日志供再次复审。

## 5. 回归核对

| 回归项 | 静态结论 | 证据与范围 |
| --- | --- | --- |
| 全局锁顺序 | **未见回退** | [tenant-membership.service.js:L28-L55](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant-membership.service.js#L28-L55) 先锁租户，再按规范化集团集合锁集团，最后锁关联；差异按集团 ID 排序见 [同文件:L70-L115](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant-membership.service.js#L70-L115)。真实跨租户相反输入及实际锁请求升序断言见 [group-concurrency.test.js:L37-L76](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L37-L76)。 |
| 锁内当前读 | **未见回退** | [group.service.js:L114-L146](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L114-L146) 保持预检后集团行锁和锁内计数；[tenant-group-membership.repository.js:L37-L42](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/repositories/tenant-group-membership.repository.js#L37-L42) 仍为 `COUNT(*) ... FOR UPDATE`；真实调度测试见 [group-concurrency.test.js:L143-L200](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L143-L200)。 |
| 编辑、启停、归属幂等 | **未见回退** | 集团编辑相同值不写审计但仍统计真实数量见 [group.service.js:L79-L111](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L79-L111)；启停幂等见 [group.service.js:L133-L171](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L133-L171)；归属无差异直接返回见 [tenant-membership.service.js:L70-L78](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant-membership.service.js#L70-L78)。真实重复启停仅实际转换写审计见 [group-concurrency.test.js:L332-L370](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L332-L370)。 |
| 审计载体隔离 | **未见回退** | [003_tenant_groups.up.sql:L29-L80](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/003_tenant_groups.up.sql#L29-L80) 分别定义集团审计与归属审计及固定动作 CHECK；[tenant-membership-audit.test.js:L52-L57](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership-audit.test.js#L52-L57) 继续覆盖与既有创建审计的隔离。 |
| 创建快照一对一 | **未见回退** | [003_tenant_groups.up.sql:L82-L92](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/003_tenant_groups.up.sql#L82-L92) 保持 `uk_tenant_creation_group_snapshots_audit` 唯一键；[tenant.service.js:L72-L105](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L72-L105) 在同一事务只写一条创建审计和一条快照，不写归属添加审计；创建×停用回归见 [group-concurrency.test.js:L372-L438](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L372-L438)。 |
| 迁移只追加与历史基线 | **未见回退，历史过程未独立证明** | 当前迁移目录仅有 001、002、003 及对应 up/down；003 结构检查见 [migrations.test.js:L59-L102](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L59-L102)，001/002 四文件哈希固定见 [migrations.test.js:L22-L33](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L22-L33)。本次未运行 Git diff 或 SHA 计算。 |
| 业务码与错误处理 | **未见回退** | 服务端 4042、4091～4094 工厂见 [app-error.js:L18-L24](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/utils/app-error.js#L18-L24)；前端固定兜底和空 message 测试见 [http.ts:L66-L91](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/api/http.ts#L66-L91)、[http.spec.ts:L71-L90](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/http.spec.ts#L71-L90)。 |
| Tab、菜单、默认落点与详情归属 | **未见回退** | [AdminLayout.vue:L10-L55](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/layouts/AdminLayout.vue#L10-L55) 保持静态两个一级菜单和 Tab 行为，菜单与 Tab 模板见 [AdminLayout.vue:L72-L138](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/layouts/AdminLayout.vue#L72-L138)；[router/index.ts:L20-L54](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/router/index.ts#L20-L54) 保持默认 `/tenants` 与集团懒加载路由；[group-navigation.spec.ts:L58-L185](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/group-navigation.spec.ts#L58-L185) 覆盖菜单顺序、Tab 去重/关闭和内存态。 |
| SUITE_THEME 唯一主题入口 | **未见回退** | [package.json:L16-L23](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/package.json#L16-L23) 仍固定 `@happy5333/suite-theme` v0.1.0；[main.ts:L6-L7](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/main.ts#L6-L7) 从唯一主题包入口导入；[main.css:L1-L22](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/src/assets/styles/main.css#L1-L22) 仅消费变量。对 `client/src` 搜索未发现公共主题变量本地重复定义。 |
| 生产 sourcemap 关闭 | **未见回退** | [vite.config.ts:L13-L15](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/vite.config.ts#L13-L15) 明确 `sourcemap: false`；构建产物无 `.map` 仅为修复方报告，未经本次构建验证。 |
| 分层与 SQL 边界 | **未见新增违规** | 本轮读取的 services 负责事务与业务编排，SQL 位于 repositories/migrations；[migrations.test.js:L104-L113](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L104-L113) 继续防止 controllers/services/routes/middlewares 出现 SQL。未发现反向依赖、跨层直接访问 repository 的新增证据或循环依赖。 |
| 密钥与调试残留 | **当前源码扫描未发现新增问题** | 对本次相关 `server/src`、`client/src` 搜索未发现 `console.log`、`debugger`、硬编码密码/token/连接串；`process.env` 仅命中 `server/src/config/env.js`。无 Git diff，故不扩大为全部改动文件的禁区证明。 |

## 6. 新发现问题及是否阻断

本轮**新发现问题 0 项**：P0=0、P1=0、P2=0，没有新增独立阻断项。

第 4 节所列 P1-04 是 L1-REVIEW-014 的既有问题仍有测试缺口，按“前轮问题部分闭环”统计，不重复计为新 P1。它仍然阻断本次放行。

## 7. AC-01～AC-24 追踪更新

下表“已闭环”均采用本章开头的静态证据口径；交付方执行结果未经本次运行验证。“部分闭环”表示仍有明确验收断言缺失。

| AC | 本轮状态 | 主要证据或剩余缺口 |
| --- | --- | --- |
| AC-01 新建集团 | **已闭环（静态）** | [group-create.test.js:L6-L35](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-create.test.js#L6-L35) 覆盖完整字段、trim、enabled、tenantCount=0 与创建审计；[group.service.js:L44-L67](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L44-L67) 保持同事务创建与审计。 |
| AC-02 集团编码并发唯一 | **已闭环（静态）** | [group-mysql.test.js:L32-L50](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L32-L50) 为两个真实并发同编码请求，断言一个 201、一个 4091、唯一集团和一条审计。 |
| AC-03 编码不可修改 | **已闭环（静态）** | [group-update.test.js:L77-L101](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-update.test.js#L77-L101) 覆盖 code/status 拒绝及不存在分支；既有同名与编码检索口径未见回退。 |
| AC-04 名称备注校验与 trim | **已闭环（静态）** | [group-create.test.js:L36-L78](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-create.test.js#L36-L78) 覆盖边界、缺省备注和非法字段零写入；编辑校验与审计用例位于 [group-update.test.js:L37-L59](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-update.test.js#L37-L59)、[group-update.test.js:L93-L101](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-update.test.js#L93-L101)。 |
| AC-05 集团列表 | **已闭环（静态）** | [group-list.test.js:L15-L160](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-list.test.js#L15-L160) 覆盖分页、筛选、通配符、稳定排序、聚合计数、越界页与真实脏数据告警。 |
| AC-06 详情与旗下清单 | **已闭环（静态）** | [group-tenants.test.js:L24-L80](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-tenants.test.js#L24-L80) 覆盖字段、排序、分页、状态筛选、total 与残留告警；前端无效创建时间列已按 P2-02 移除。 |
| AC-07 编辑与幂等 | **已闭环（静态）** | [group-update.test.js:L14-L76](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-update.test.js#L14-L76) 覆盖变化字段审计及幂等时真实 tenantCount；实现见 [group.service.js:L79-L111](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/group.service.js#L79-L111)。 |
| AC-08 启停、幂等与审计 | **已闭环（静态）** | 普通分支见 [group-status.test.js:L15-L82](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-status.test.js#L15-L82)；真实并发重复启停只见实际转换审计见 [group-concurrency.test.js:L332-L370](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L332-L370)。 |
| AC-09 停用前置约束 | **已闭环（静态）** | [group-status.test.js:L28-L35](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-status.test.js#L28-L35) 覆盖 4093 零副作用；等待期间已提交归属的当前读判别见 [group-concurrency.test.js:L143-L200](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L143-L200)。 |
| AC-10 多归属与上限 | **已闭环（静态）** | [tenant-membership.test.js:L19-L39](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership.test.js#L19-L39)、[tenant-membership.test.js:L88-L114](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership.test.js#L88-L114) 覆盖归属写入、三项上限及第 4 项目标拒绝。 |
| AC-11 整体替换与幂等 | **已闭环（静态）** | [tenant-membership.test.js:L40-L87](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership.test.js#L40-L87) 覆盖增删差异、相同集合幂等和清空；[tenant-membership.test.js:L175-L181](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership.test.js#L175-L181) 覆盖集团时间不变。 |
| AC-12 归属集合校验 | **已闭环（静态）** | [tenant-membership.test.js:L88-L162](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership.test.js#L88-L162) 覆盖重复/超限、4041、4042、4092、4094 和唯一键异常，无部分写入口径未见回退。 |
| AC-13 租户数量、筛选与脏数据读取 | **已闭环（静态）** | 五类只读真实返回与告警由 [group-mysql.test.js:L52-L147](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L52-L147) 覆盖；服务实现见 [tenant.service.js:L38-L69](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/src/services/tenant.service.js#L38-L69)。 |
| AC-14 归属审计与更新时间 | **已闭环（静态）** | [tenant-membership-audit.test.js:L18-L64](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-membership-audit.test.js#L18-L64) 覆盖每差异一条、规范化前后集合、操作人、审计隔离及幂等零审计。 |
| AC-15 并发归属整体替换 | **已闭环（静态）** | 同租户受控交错及逐次差异审计见 [group-concurrency.test.js:L244-L299](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L244-L299)；停用先提交后新增 4092 见 [同文件:L301-L330](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L301-L330)。 |
| AC-16 审计事务与回滚 | **已闭环（静态）** | [group-mysql.test.js:L181-L266](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L181-L266) 覆盖集团创建/编辑/启停、快照失败及第二条归属审计失败的完整回滚。 |
| AC-17 权限与异常边界 | **已闭环（静态）** | [group-security.test.js:L34-L105](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/group-security.test.js#L34-L105) 覆盖认证、非管理员、Origin、无审计查询/不支持方法和客户端操作人；真实 1205、注入 1213 的 5000 与零部分写见 [group-concurrency.test.js:L78-L141](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L78-L141)。 |
| AC-18 初始归属、创建审计与快照 | **已闭环（静态）** | [tenant-create-groups.test.js:L16-L110](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/tenant-create-groups.test.js#L16-L110) 覆盖 0/1/3、非法目标与快照回滚；创建×停用两个顺序见 [group-concurrency.test.js:L372-L438](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L372-L438)。 |
| AC-19 审计载体与迁移边界 | **已闭环（静态）** | 独立载体与一对一快照见 [003_tenant_groups.up.sql:L29-L92](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/migrations/003_tenant_groups.up.sql#L29-L92)；001/002 哈希固定见 [migrations.test.js:L22-L33](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/migrations.test.js#L22-L33)，真实 up/down 结果引用交付日志。 |
| AC-20 上限与唯一性分工 | **已闭环（静态）** | [group-mysql.test.js:L52-L179](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-mysql.test.js#L52-L179) 覆盖直接重复键、直接第 4 条、五类只读、目标 4 项 4000、合法收敛、幂等及不同三元集合真实并发。 |
| AC-21 锁顺序与失败语义 | **已闭环（静态）** | 跨租户相反输入及实际升序锁见 [group-concurrency.test.js:L37-L76](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L37-L76)；1205/1213 见 [同文件:L78-L141](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L78-L141)；预检后当前读见 [同文件:L143-L200](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L143-L200)。 |
| AC-22 启用×归属并发 | **已闭环（静态）** | [group-concurrency.test.js:L202-L242](file:///c:/Users/Administrator/Documents/L1_PLATFORM/server/tests/integration/group-concurrency.test.js#L202-L242) 覆盖启用先、归属先与真实竞争，并逐场景断言不存在 disabled 集团有归属。 |
| AC-23 前端契约 | **已闭环（静态）** | 集团详情管理入口与两个跳转见 P1-03；路由、菜单、Tab、回跳和 i18n 见 [group-navigation.spec.ts:L58-L210](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/group-navigation.spec.ts#L58-L210)、[GroupDetailView.spec.ts:L485-L519](file:///c:/Users/Administrator/Documents/L1_PLATFORM/client/tests/GroupDetailView.spec.ts#L485-L519)。 |
| AC-24 页面状态与停用数量 | **部分闭环，P1 阻断** | 状态矩阵、4093/4094、权威预读和失败禁止回退已有用例；但缺少“列表行 = 详情 = 确认框，且归属增删后同轮同步刷新”的组合断言，见第 4 节 P1-04。 |

更新后，AC-01～AC-23 均能找到对应当前静态闭环证据，AC-24 仍有明确缺口。因此规格 §12.4 的“AC-01～AC-24 均有独立断言映射”尚未完全满足。

## 8. 测试缺口专项结论

**测试缺口整体级别：P1（阻断），但范围已由前轮的真实 MySQL 并发与事务证据大面积缺失，收敛为 AC-24 前端组合断言缺失。**

1. 前轮 P1-05 的重大缺口已补：当前存在独立真实 MySQL 装配、9 个并发用例与 7 个集团真实库用例，fake 全局串行事务不再承担真实锁竞争证明。交付日志显示这些用例执行且 0 skipped，但未经本次运行验证。
2. 前轮 P1-06 的“第二条审计失败”名实不符已修正，当前测试明确第一条成功、第二条失败并检查完整回滚。
3. 前轮 P1-07 已增加历史迁移 SHA-256 基线，不再是只能匹配结构片段的弱断言。
4. 前轮集团详情测试的错误适用位置已修正，编辑/启停、4093/4094 与跳转均落在真实详情操作路径。
5. 剩余关键缺口是 AC-24：分别验证两方相等不能替代规格明确写出的三方一致及归属增删后同轮刷新断言。即使修复方报告的 103/103 全部通过，也不能自动证明一个尚不存在的断言已经通过。

## 9. 结论与放行条件

### 9.1 明确结论

**不通过。**

- P0：0 项。
- 前轮 P1：9 项中 8 项已闭环，P1-04 部分闭环；仍有 1 项未完全闭环。
- 前轮 P2：2 项均已闭环。
- 新发现：0 项，无新增 P0/P1/P2。
- 因存在未闭环 P1，依据项目规则“存在未闭环 P1 问题，禁止标记完成”，本次不得放行。

### 9.2 放行条件

1. 按第 4 节补齐 AC-24 三方一致及归属增删后同轮刷新的前端组合测试，确保断言读取的是三处实际渲染结果，而非仅比较同一个 mock 对象。
2. 保留并通过现有权威预读、预读失败禁止旧值回退、4093 回读和 4094 不可重试用例，防止补测试时改变已修复行为。
3. 重新执行前端完整测试、type-check、build 和 AC-24 浏览器复验，保留可追踪日志及构建产物 sourcemap 检查结果；若为实现补测而改动共享刷新逻辑，还需执行受影响的后端/前端回归。
4. 提交修复说明与执行结果后再次复审。只有 P1-04 闭环且无新的阻断问题，结论才可调整为“通过”。

## 10. 后续建议

1. 将 AC-24 的组合场景稳定保留为回归用例，模拟后端只维护一份集团计数来源，避免未来通过分散 fixture 再次出现“各自正确、合起来未验证”的假闭环。
2. 真实 MySQL 用例继续只在 `RUN_DB_TESTS=1` 的独立测试库执行，发布记录同时保留用例名、总计与 skipped=0；不要把普通单元测试的 158/158 当作真实数据库证据。
3. 历史迁移的固定 SHA-256 应只在人工明确授权基线变化时更新；正常需求继续只追加新迁移。
4. 集团选项保持远程搜索与单页加载，公共主题继续只从固定版本 SUITE_THEME 消费，避免后续性能或视觉回归。
