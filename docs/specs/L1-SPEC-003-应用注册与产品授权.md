# L1-SPEC-003 应用注册与产品授权技术规格

| 项目 | 内容 |
| --- | --- |
| 规格编号 | L1-SPEC-003 |
| 所属系统 | L1_PLATFORM |
| 对应需求 | L1-REQ-003 v0.4 |
| 需求评审 | L1-REVIEW-017（有条件通过，4 项 P1 已在 v0.3 闭环；复审新增 N-1～N-3 已在 v0.4 闭环） |
| 规格评审 | L1-REVIEW-018（有条件通过，P1 已闭环；复审通过） |
| 规格版本 | 0.3 |
| 文档状态 | 已评审通过（L1-REVIEW-018 复审通过，可进入实现阶段） |
| 编写日期 | 2026-12-21 |
| 主题基线 | `@happy5333/suite-theme` `v0.1.0` |
| 引用基线 | L1-REQ-003 v0.4、L1-SPEC-001 v0.2、L1-SPEC-002 v0.2 |

## 1. 目标与范围

### 1.1 本期目标

本规格将 L1-REQ-003 v0.4 转化为可实施、可测试的技术契约，覆盖：

1. 应用目录主数据：编码唯一且创建后不可修改，列表、新建、详情、启用与停用，不提供编辑与删除；
2. 租户级产品授权：以“租户 + 应用”为唯一持久关系，提供单一“使授权生效”入口（按记录状态分流为开通、恢复、幂等）与停用，不提供删除；
3. 双向授权查询：某租户的应用授权列表、某应用的租户授权列表，均支持授权记录状态筛选与分页；
4. “授权记录状态”与查询派生的“当前有效”严格分离，派生结论不落库、不作为筛选条件；
5. 应用审计与授权审计：只追加、与业务写入同事务、含租户与应用双标识；
6. 唯一约束、事务内当前读、幂等分支、可控并发判别点与审计失败回滚；
7. 前端 `/apps`、`/apps/:id`、一级菜单「应用管理」、租户详情「应用授权」入口、三语键位与统一主题复用；
8. 接口级写限流以环境变量配置，不硬编码阈值。

### 1.2 明确不含

本规格与需求第 2.2、12 章一致，以下内容不实现、不预留隐式入口：

1. 计费、套餐、价格、订单、支付、合同、发票、用量与续费；
2. 授权有效期、自动到期、续期、授权备注、席位或数量限制；
3. SSO、统一登录、租户用户认证、下游账号或权限同步；
4. 向 L2/L3/BPC 推送授权事件、初始化下游数据、刷新下游缓存；
5. 实时撤销下游会话、令牌或访问权限，以及对下游功能访问的强制阻断；
6. 集团级授权、集团归属继承、按集团批量授权（OD-01 已拍板不继承）；
7. 应用编辑与删除、授权删除、批量开通/停用、批量导入导出；
8. 角色权限体系、字段权限、集团级数据权限、审批工作流；
9. 独立审计查询页面与运营报表；
10. 跨库 JOIN、跨库外键、第二套数据库连接或任何下游出站调用。

### 1.3 与既有规格的边界

| 类别 | 本规格追加 | 保持不变 |
| --- | --- | --- |
| 认证与安全 | 新接口复用既有会话认证、平台管理员授权、写请求 Origin 校验与通用限流；新增写接口级限流 | `/login`、登录/退出、Cookie、双超时、登录双维度限流、统一响应格式、生产 HTTPS 语义均不变 |
| 租户 | 租户详情追加「应用授权」入口（前端）；`GET /api/system/tenants/:id/app-grants` | 租户列表、新建、详情、启停接口的请求/响应/幂等/审计完全不变，不追加授权字段 |
| 集团 | 无 | 集团主数据、归属整体替换、集团审计与上限规则完全不变 |
| 数据表 | 只通过 004 追加迁移新增四张表 | `tenants`、`tenant_audit_logs`、`tenant_groups` 及 001/002/003 的列、约束、索引、动作枚举与文件内容不变 |
| 前端 | 新增 `/apps`、`/apps/:id`、一级菜单、应用页与授权抽屉/对话框 | 默认落点仍 `/tenants`；既有页面除租户详情新增入口外不做改造 |
| 主题 | 新页面消费既有主题包变量 | `@happy5333/suite-theme#v0.1.0` 不升级、不复制公共变量 |
| 安全回跳 | 增量登记 `/apps`、`/apps/:id` 两个合法目标（见第 13 章） | L1-SPEC-001 §10.2 的拒绝规则与默认落点一条不改 |

本规格不引入 L1-REQ-006 五段式编号、`obj_no`、编号注册表或发号脚本。接口采用 `/api/system/<资源>` 复数路径；本期无角色权限体系，全部新增接口权限统一为“有效平台管理员会话”，不新增权限点表或 `app:*` 权限目录。

## 2. 技术决策

| 决策项 | 方案 | 理由与取舍 |
| --- | --- | --- |
| 后端框架 | 沿用 Node.js 22 + Express + zod + `mysql2/promise` + pino | 与 L1-SPEC-001/002 及现有 `server/src` 完全一致，不引入第二套运行时、认证或错误体系 |
| 数据库 | L1 独立 MySQL 8.0.16+，InnoDB，REPEATABLE READ | 支持唯一约束、强制执行 CHECK、行级排他锁与当前读；不采用跨库 JOIN/外键 |
| 应用表名 | `apps` | 与路径资源 `/api/system/apps` 同名；`applications` 过长且易与“平台自身”混淆；`apps` 非 MySQL 保留字，符合复数表名规范 |
| 授权表名 | `tenant_app_grants` | 需求术语为“产品授权”，但持久实体是“租户 + 应用”的关系；命名与既有 `tenant_group_memberships` 同族，`grants` 明确表达授权结论而非订阅或订单 |
| 授权模型 | 独立 `tenant_app_grants` 表，单列 `status` 表达记录状态 | 不用 `tenants.app_ids` 逗号串，不在 `apps` 上放租户数组；避免重复行与更新冲突 |
| 当前有效 | 查询派生，不落库 | 需求 §4.5 明确其为派生只读结论；落库会产生第三套状态与一致性维护成本 |
| 应用写接口 | `POST /api/system/apps`、`POST /api/system/apps/:id/status` | 与既有租户、集团启停风格一致；动作用 HTTP 方法表达，状态迁移用既有 `status` 子路径 |
| 授权生效接口 | `POST /api/system/tenants/:id/app-grants`（body 含 `appId`） | 授权是“租户 + 应用”的从属关系，集合 POST 表达新建；同一入口对已有记录按状态在事务内分流：无记录=开通 201、`disabled`=恢复 200、`enabled`=幂等 200，响应以 `outcome` 标明本次判定分支。需求 §2.3、§4.4、§6.6 已明确只保留单一“使授权生效”入口，不设独立恢复端点 |
| 授权停用接口 | `POST /api/system/tenants/:id/app-grants/:appId/disable` | 停用保留记录，语义不是删除，不能使用 DELETE；`status` 端点若同时接受 `enabled` 会与使生效入口的审计动作和前置状态判定混叠，故按需求允许的状态迁移子路径单独表达（理由见 §7.5） |
| 审计载体 | 应用审计、授权审计各一张新表，沿用 `before_status/after_status` 列 | 与 `tenant_audit_logs`/`tenant_group_audit_logs` 风格一致；不改既有枚举，不引入通用事件表 |
| 并发控制 | 全局锁顺序“租户行 → 应用行 → 授权行”，冲突由唯一约束兜底 | 与既有归属写入同样采用“预检 + 锁内当前读复核”；唯一约束只做最终保证，不作为业务判断的首要依据 |
| 失败重试 | 1213/1205 或提交结果未知返回 5000，服务端不自动重试 | 遵循需求 §9.1、§9.3；不把 L1-SPEC-001 登录最终事务的有界重试复用到业务写路径 |
| 写接口限流 | 复用既有 `express-rate-limit`，进程内固定窗口，阈值走环境变量 | 不新增 Redis 等外部依赖；与既有 `/api` 通用限流、登录限流同为单实例内存实现，多实例下为近似值（见 §16.2） |
| 分页 | `page/pageSize` + 参数化 `LIMIT/OFFSET` | 与 L1-SPEC-001/002 及前端页码契约一致；深分页游标留待后续需求 |
| 前端 | Vue 3 + TypeScript + Pinia + Vue Router + Axios + Element Plus，页面本地状态 | 延续既有技术栈；本期无需新增 Pinia 业务 store |
| 国际化 | 复用既有 `vue-i18n`（`client/src/i18n`），`zh-CN` 为默认与回退 | 不引入第二套 i18n 方案；新增键位三语齐全，`zh-TW`/`en-US` 填 `zh-CN` 占位 |
| 主题 | 固定 `@happy5333/suite-theme#v0.1.0` | 公共 Design Tokens 单一来源，不新建应用主题变量 |

后端无新增第三方依赖；前端无新增依赖。锁文件不得手工编辑。

## 3. 核心领域契约

### 3.1 常量、标识与集合

1. `APP_CODE_PATTERN = ^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`，长度 2～32，与租户、集团编码同构；不做大小写转换或静默修正。常量只在 `server/src/models/app.js` 定义一次，zod schema 与 service 必须引用。
2. `APP_STATUS`、`APP_AUDIT_ACTIONS`（`app_create/app_enable/app_disable`）只在 `server/src/models/app.js` 定义一次；`GRANT_STATUS`、`GRANT_AUDIT_ACTIONS`（`grant_create/grant_restore/grant_disable`）只在 `server/src/models/app-grant.js` 定义一次。schema、service、repository 禁止重复写字面量数组或动作字符串。
3. 应用 ID、租户 ID、授权 ID 在 API 与领域对象中一律为十进制字符串，校验沿用既有口径：`^[1-9][0-9]{0,19}$` 且落在 `1n`～`18446744073709551615n`；repository 始终以字符串绑定，禁止经过 JavaScript `Number`。
4. 应用编码唯一性只由 `uk_apps_code` 保证；“租户 + 应用”唯一性只由 `uk_tenant_app_grants_tenant_app` 保证；两者均不得只依赖写入前查询。
5. `total`、`page`、`pageSize` 在确认不超过 `Number.MAX_SAFE_INTEGER` 后输出 JSON number，超出按未预期数据规模错误处理并记录安全日志，不得输出失真数值。

### 3.2 应用状态机

| 当前状态 | 操作 | 结果 | 约束与副作用 |
| --- | --- | --- | --- |
| 无记录 | 新建应用 | `enabled` | 初始状态由服务端固定；同事务写一条 `app_create` 审计 |
| `enabled` | 停用 | `disabled` | 允许存在任意数量授权；不级联修改授权记录、不写授权审计 |
| `disabled` | 启用 | `enabled` | 不自动新建、删除或恢复任何授权 |
| `enabled` | 再次启用 | `enabled` | 幂等成功，不 UPDATE、不推进 `updated_at`、不写审计 |
| `disabled` | 再次停用 | `disabled` | 幂等成功，不 UPDATE、不推进 `updated_at`、不写审计 |

应用不存在删除入口，也不存在编辑入口；编码永久不可变。

### 3.3 授权状态机

| 当前状态 | 操作（入口） | 结果 | 前置条件与审计 |
| --- | --- | --- | --- |
| 无记录 | 使生效（`POST /app-grants`） | 新建 `enabled`（开通分支） | 租户与应用均存在且均为 `enabled`；写 `grant_create`；响应 `outcome=created` |
| `disabled` | 使生效（`POST /app-grants`） | `enabled`（恢复分支） | 租户与应用当前均为 `enabled`；写 `grant_restore`；响应 `outcome=restored` |
| `enabled` | 使生效（`POST /app-grants`） | 保持 `enabled`（幂等分支） | 即使租户或应用已停用也不转为失败；不 UPDATE、不推进 `updated_at`、不审计；响应 `outcome=unchanged` |
| `enabled` | 停用（`POST .../:appId/disable`） | `disabled` | 不因租户或应用已停用而受阻；写 `grant_disable` |
| `disabled` | 重复停用 | 保持 `disabled` | 幂等成功；不 UPDATE、不审计 |
| 无记录 | 停用 | 仍无记录 | 返回 4044“授权不存在”，不得为停用而创建 `disabled` 记录 |

本期只提供单一“使授权生效”写入口，不提供独立恢复端点：无记录属开通、已有 `disabled` 记录属恢复、已有 `enabled` 记录属幂等。三者的**审计动作、前置状态与幂等分支必须按当前记录状态分别判定**，不得混写，也不得出现同一输入既创建记录又返回“授权不存在”的矛盾结果。“授权不存在”（HTTP 404，业务码 4044）**仅用于停用不存在的授权**。

### 3.4 当前有效判定

“授权记录状态”是持久状态，“当前有效”是查询时派生结论：

> 当前有效 = 租户状态为 `enabled` 且应用状态为 `enabled` 且授权记录状态为 `enabled`

| 租户状态 | 应用状态 | 授权记录状态 | `currentEffective` |
| --- | --- | --- | --- |
| `enabled` | `enabled` | `enabled` | `true` |
| `disabled` | 任意 | 任意 | `false` |
| 任意 | `disabled` | 任意 | `false` |
| 任意 | 任意 | `disabled` | `false` |
| 任意 | 任意 | 不存在授权记录 | `false`；列表不补行、不推断、不写记录状态 |

“不存在记录”不是授权记录状态的第三种取值，授权记录状态本身仍只有 `enabled`、`disabled`；双向列表只列出已存在的关系。

计算位置与禁止事项：

1. **列表与查询路径**：由 repository 一次三表联查取得派生列 `current_effective`（SQL `CASE`，见 §4.7），`models/app-grant.js` 映射为布尔值，禁止逐行二次查询。
2. **写路径响应**：使用同一事务内已锁定并已读取的租户、应用、授权行，通过 `models/app-grant.js` 的纯函数 `isGrantCurrentlyEffective({ tenantStatus, appStatus, grantStatus })` 计算，禁止为组装响应额外查询或返回缓存值。
3. SQL 派生列与纯函数必须语义等价，集成测试需对同一数据集断言两者结果一致。
4. `currentEffective` 禁止落库、禁止作为查询筛选参数、禁止作为 UPDATE 目标；出现 `currentEffective` 请求参数按未知字段拒绝（4000）。

### 3.5 字段规则

应用字段：

| 字段 | 存储要求 | 创建输入 | 规则 |
| --- | --- | --- | --- |
| 应用内部标识 | 非空、唯一 | 不接受 | 服务端生成，创建后不可变 |
| 应用编码 | `VARCHAR(32)` 非空唯一 | 必填 | 2～32，`APP_CODE_PATTERN`，不 trim、不转换大小写、不静默修正 |
| 应用名称 | `VARCHAR(100)` 非空 | 必填 | trim 后 1～100，允许同名 |
| 状态 | `VARCHAR(16)` 非空默认 `enabled` | 不接受 | 仅 `enabled/disabled`，创建时固定 `enabled`；传入即字段错误 |
| 备注 | `VARCHAR(500)` 非空默认 `''` | 可选 | trim 后 0～500，缺省空字符串 |
| 创建时间 / 更新时间 | `DATETIME(6)` 非空 | 不接受 | 服务端产生；创建时相等；仅状态实际变化推进 `updated_at` |

授权字段：

| 字段 | 存储要求 | 操作输入 | 规则 |
| --- | --- | --- | --- |
| 授权内部标识 | 非空唯一 | 不接受 | 创建时生成，不可变 |
| 租户内部标识 | 非空，外键 RESTRICT | 由路径指定 | 必须引用既有租户，关系创建后不可更换 |
| 应用内部标识 | 非空，外键 RESTRICT | 由路径指定 | 必须引用既有应用，关系创建后不可更换 |
| 授权记录状态 | `VARCHAR(16)` 非空默认 `enabled` | 不接受直接写入 | 只能由开通/恢复/停用按状态机改变；请求体出现 `status` 即 4000 |
| 当前有效 | 派生只读 | 不接受 | 见 §3.4 |
| 创建时间 | `DATETIME(6)` 非空 | 不接受 | 首次开通生成；停用、恢复不改变 |
| 更新时间 | `DATETIME(6)` 非空 | 不接受 | 仅授权记录状态实际变化推进；幂等与主数据状态变化不推进 |

授权不设置有效期、备注、数量、席位、套餐、价格、审批单号字段，不得通过无固定结构的扩展字段夹带。

### 3.6 领域对象映射（snake_case → camelCase）

snake_case 只在 repository 内转换为 API camelCase；任何领域对象都不包含内部连接信息。

应用列表项：

```json
{
  "id": "5",
  "code": "bpc",
  "name": "BPC 业务过程协同",
  "status": "enabled",
  "createdAt": "2026-12-21T03:00:00.000Z",
  "updatedAt": "2026-12-21T03:00:00.000Z"
}
```

应用详情、新建成功、启停成功对象在列表项基础上追加 `remark`；列表项不得包含 `remark`。

授权对象（双向列表项与全部授权写响应共用同一形状）：

```json
{
  "id": "31",
  "status": "enabled",
  "currentEffective": true,
  "createdAt": "2026-12-21T03:00:00.000Z",
  "updatedAt": "2026-12-21T03:00:00.000Z",
  "tenant": { "id": "20", "code": "acme", "name": "ACME", "status": "enabled" },
  "app": { "id": "5", "code": "bpc", "name": "BPC 业务过程协同", "status": "enabled" }
}
```

1. `tenant`、`app` 子对象只含 `id/code/name/status`，不含 `remark` 与时间；两侧同时返回，满足需求 §5.2“完整授权信息”同时包含租户与应用标识的最小要求。
2. 授权对象不含 `tenantId/appId` 扁平字段，避免同一信息两种表达；前端从子对象取标识。
3. 映射函数集中于 `models/app.js`（`mapApp`、`mapAppListItem`、`mapAppSummary`）与 `models/app-grant.js`（`mapGrant`、`mapGrantListItem`），不得在 controller 或 repository 内拼装 API 字段；授权对象内的 `tenant` 子对象直接复用 `models/tenant.js` 既有 `mapTenantSummary`，不新建第二套租户摘要映射。
4. 时间统一 `toIsoUtc`，输出毫秒精度 UTC ISO 8601；缺失或非法时间抛错，不静默输出空串。
5. 使生效写响应在授权对象上追加 `outcome`，取 `created`、`restored`、`unchanged` 三值之一，标明本次判定分支；该字段只出现在使生效写响应，列表项、详情、应用启停与停用响应均不含。`outcome` 是需求 §4.4 分支判定的显式化扩展字段，属**响应契约的增量登记**，不改变需求 §5.2 的授权字段集合。

## 4. 数据模型与迁移

### 4.1 迁移管理

仅新增一对迁移：

```text
server/migrations/004_apps_and_grants.up.sql
server/migrations/004_apps_and_grants.down.sql
```

1. 001/002/003 已执行，禁止修改；`migrations.test.js` 中 001/002 的 SHA-256 字节基线与 003 的结构断言必须保持不变，本规格只追加 004 的结构与回滚断言。
2. 004 不得 `ALTER`、`DROP`、`RENAME` 或重建任何既有表，只创建四张新表及其索引、外键、CHECK。
3. 应用启动不自动执行 DDL；由受控迁移流程使用独立账号执行，应用账号不授予 DDL。
4. 所有表 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`，表与全部字段均有业务 COMMENT。
5. 所有表含 `id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT`、`created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)`、`updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)`；两张审计表的 `updated_at` 只为统一结构保留，业务永不更新。
6. 全部外键位于 L1 同库且 `ON DELETE RESTRICT`；不建立跨库外键。
7. up 顺序：`apps` → `tenant_app_grants` → `app_audit_logs` → `tenant_app_grant_audit_logs`；down 按依赖反向 `DROP`，只删除本规格四张表。
8. 索引命名统一 `uk_<表>_<语义>`、`idx_<表>_<列>`、`chk_<表>_<语义>`、`fk_<表>_<目标>`；单表索引不超过 5 个。
9. 时间戳唯一口径：INSERT 依赖列默认值 `DEFAULT CURRENT_TIMESTAMP(6)`（取会话时区），UPDATE 一律显式 `updated_at = UTC_TIMESTAMP(6)`（恒为 UTC）；两者结果一致的前提是**部署库会话 `time_zone = '+00:00'`**（与既有 001/002/003 表一致）。不得混用 `NOW()`、`SYSDATE()` 或应用侧时间。004 集成测试必须断言同一行 `created_at` 与 `UTC_TIMESTAMP(6)` 的偏差不超过 2 秒。

### 4.2 `apps`

```sql
CREATE TABLE apps (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '应用不可变内部标识',
  code VARCHAR(32) NOT NULL COMMENT '全库唯一且创建后不可修改的应用编码',
  name VARCHAR(100) NOT NULL COMMENT '去除首尾空白后的应用显示名称，允许同名',
  status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT '应用主数据状态：enabled 或 disabled',
  remark VARCHAR(500) NOT NULL DEFAULT '' COMMENT '去除首尾空白后的应用备注',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '应用创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '应用自身最后实际业务变更时间（UTC）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_apps_code (code),
  KEY idx_apps_created_id (created_at, id),
  KEY idx_apps_status_created_id (status, created_at, id),
  CONSTRAINT chk_apps_status CHECK (BINARY status IN ('enabled', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='L1 可交付应用目录主数据';
```

`idx_apps_created_id` 服务默认列表排序 `created_at DESC, id DESC`；`idx_apps_status_created_id` 服务状态筛选加排序。不设名称唯一索引，不设删除标记、图标、分类、版本字段。

### 4.3 `tenant_app_grants`

```sql
CREATE TABLE tenant_app_grants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '租户应用授权关系内部标识',
  tenant_id BIGINT UNSIGNED NOT NULL COMMENT '被授权租户的内部标识，创建后不可更换',
  app_id BIGINT UNSIGNED NOT NULL COMMENT '被授权应用的内部标识，创建后不可更换',
  status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT '授权记录状态：enabled 或 disabled，可停用与恢复',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '首次开通时间（UTC），停用与恢复不改变',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '授权记录状态最后实际变更时间（UTC），幂等操作不推进',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenant_app_grants_tenant_app (tenant_id, app_id),
  KEY idx_tenant_app_grants_tenant_status_created_id (tenant_id, status, created_at, id),
  KEY idx_tenant_app_grants_app_status_created_id (app_id, status, created_at, id),
  CONSTRAINT fk_tenant_app_grants_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_app_grants_app FOREIGN KEY (app_id) REFERENCES apps (id) ON DELETE RESTRICT,
  CONSTRAINT chk_tenant_app_grants_status CHECK (BINARY status IN ('enabled', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='租户与应用之间唯一的产品授权关系';
```

1. `uk_tenant_app_grants_tenant_app` 是“租户 + 应用”唯一性的存储层最终保证，同时作为 `fk_tenant_app_grants_tenant` 所需的最左前缀索引。
2. 两个复合索引分别覆盖租户侧与应用侧的“状态筛选 + `created_at DESC, id DESC` 排序”；`app_id` 左前缀同时满足 `fk_tenant_app_grants_app`，不另建单列索引。
3. `status = all` 时以 `tenant_id`/`app_id` 左前缀定位后对少量行排序，属本期可接受取舍（见 §16.2），禁止为同一左前缀再建第三个索引使单表索引超过 5 个。
4. 不存储 `current_effective`、授权备注、有效期、席位或数量列。

### 4.4 `app_audit_logs`

```sql
CREATE TABLE app_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '应用审计记录内部标识',
  app_id BIGINT UNSIGNED NOT NULL COMMENT '被操作应用的内部标识',
  actor_admin_id BIGINT UNSIGNED NOT NULL COMMENT '执行操作的平台管理员标识',
  action VARCHAR(32) NOT NULL COMMENT '应用审计动作：app_create、app_enable 或 app_disable',
  before_status VARCHAR(16) NULL COMMENT '变更前应用状态，app_create 为空',
  after_status VARCHAR(16) NOT NULL COMMENT '变更后应用状态',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '服务端审计操作时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，业务永不更新',
  PRIMARY KEY (id),
  KEY idx_app_audit_logs_app (app_id, id),
  KEY idx_app_audit_logs_actor (actor_admin_id, id),
  CONSTRAINT fk_app_audit_logs_app FOREIGN KEY (app_id) REFERENCES apps (id) ON DELETE RESTRICT,
  CONSTRAINT fk_app_audit_logs_actor FOREIGN KEY (actor_admin_id) REFERENCES platform_admins (id) ON DELETE RESTRICT,
  CONSTRAINT chk_app_audit_logs_transition CHECK (
    (BINARY action = 'app_create' AND before_status IS NULL AND BINARY after_status = 'enabled')
    OR (
      BINARY action IN ('app_enable', 'app_disable')
      AND before_status IS NOT NULL
      AND BINARY before_status IN ('enabled', 'disabled')
      AND BINARY after_status IN ('enabled', 'disabled')
      AND before_status <> after_status
      AND (
        (BINARY action = 'app_enable' AND BINARY after_status = 'enabled')
        OR (BINARY action = 'app_disable' AND BINARY after_status = 'disabled')
      )
    )
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='只追加的应用创建与启停审计';
```

CHECK 保证“创建审计前状态必须为空且后状态为 `enabled`”，并保证启停审计前后状态合法且不同，从存储层拒绝同状态转换与错误动作枚举。

### 4.5 `tenant_app_grant_audit_logs`

```sql
CREATE TABLE tenant_app_grant_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '租户应用授权审计记录内部标识',
  tenant_id BIGINT UNSIGNED NOT NULL COMMENT '被授权租户的内部标识',
  app_id BIGINT UNSIGNED NOT NULL COMMENT '被授权应用的内部标识',
  actor_admin_id BIGINT UNSIGNED NOT NULL COMMENT '执行操作的平台管理员标识',
  action VARCHAR(32) NOT NULL COMMENT '授权审计动作：grant_create、grant_restore 或 grant_disable',
  before_status VARCHAR(16) NULL COMMENT '变更前授权记录状态，grant_create 为空',
  after_status VARCHAR(16) NOT NULL COMMENT '变更后授权记录状态',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '服务端审计操作时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，业务永不更新',
  PRIMARY KEY (id),
  KEY idx_tenant_app_grant_audit_tenant (tenant_id, id),
  KEY idx_tenant_app_grant_audit_app (app_id, id),
  KEY idx_tenant_app_grant_audit_actor (actor_admin_id, id),
  CONSTRAINT fk_tenant_app_grant_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_app_grant_audit_app FOREIGN KEY (app_id) REFERENCES apps (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_app_grant_audit_actor FOREIGN KEY (actor_admin_id) REFERENCES platform_admins (id) ON DELETE RESTRICT,
  CONSTRAINT chk_tenant_app_grant_audit_transition CHECK (
    (BINARY action = 'grant_create' AND before_status IS NULL AND BINARY after_status = 'enabled')
    OR (BINARY action = 'grant_restore' AND BINARY before_status = 'disabled' AND BINARY after_status = 'enabled')
    OR (BINARY action = 'grant_disable' AND BINARY before_status = 'enabled' AND BINARY after_status = 'disabled')
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='只追加的租户应用授权开通、恢复与停用审计';
```

`tenant_id` + `app_id` 双标识由列直接承载，仅凭审计即可定位唯一关系；不引入批次 UUID、JSON 前后快照或动作别名。

### 4.6 down 脚本

```sql
DROP TABLE IF EXISTS tenant_app_grant_audit_logs;
DROP TABLE IF EXISTS app_audit_logs;
DROP TABLE IF EXISTS tenant_app_grants;
DROP TABLE IF EXISTS apps;
```

down 只删除本规格四张表，不触碰 001/002/003 的表、列、约束或数据；顺序与 up 严格相反，保证外键先解除。

### 4.7 查询与索引使用

1. 应用列表一次 `COUNT` + 一次分页 `SELECT`，明确列名，不使用 `SELECT *`，固定 `ORDER BY created_at DESC, id DESC`，`LIMIT ? OFFSET ?` 参数化。
2. 关键字对 `code`、`name` 做不区分大小写包含匹配（`utf8mb4_general_ci` 默认行为），二者 OR 并加括号；与状态 AND。`%`、`_`、反斜杠先按 LIKE 转义规则转义，通配符按字面处理。
3. 租户侧授权列表（`status=all` 时不追加状态条件）：

   ```sql
   SELECT g.id, g.status, g.created_at, g.updated_at,
          a.id AS app_id, a.code AS app_code, a.name AS app_name, a.status AS app_status,
          t.id AS tenant_id, t.code AS tenant_code, t.name AS tenant_name, t.status AS tenant_status,
          CASE WHEN t.status = 'enabled' AND a.status = 'enabled' AND g.status = 'enabled'
               THEN 1 ELSE 0 END AS current_effective
   FROM tenant_app_grants g
   JOIN apps a ON a.id = g.app_id
   JOIN tenants t ON t.id = g.tenant_id
   WHERE g.tenant_id = ? /* AND g.status = ? */
   ORDER BY g.created_at DESC, g.id DESC
   LIMIT ? OFFSET ?;
   ```

   对应 `COUNT(*)` 使用与 SELECT 完全相同的筛选条件，可直接统计 `tenant_app_grants`（外键 RESTRICT 保证两侧行必然存在）。
4. 应用侧授权列表同构，交换 `tenant_id` 与 `app_id` 条件，输出子对象位置互换，`current_effective` 表达式完全相同。
5. 应用详情、应用启停、授权写路径的响应组装复用同一组映射函数，不重复定义字段清单。
6. 排序字段与方向为服务端固定 SQL，不接受客户端列名；不存在动态 `ORDER BY` 拼接。
7. 页码越界不自动改写请求 `page`，返回空 `items` 与真实 `total`。

## 5. 接口通用契约与业务码

### 5.1 响应、校验与认证

1. 成功 `{ "code": 0, "message": "ok", "data": ... }`；失败 `{ "code": 非0, "message": "稳定提示", "data": null 或 fieldErrors }`。本规格**不扩展失败响应体**，不新增 `data.reason` 等结构化字段，与 L1-SPEC-001 §6.1 完全一致；前端只依赖业务码与 `message` 选择文案。
2. 全部 body/query/params 使用 zod strict 校验；未知字段、未知查询参数、显式 `null`、错误类型均不静默忽略，统一走既有 `validate` 中间件生成 `fieldErrors`。strict 的实际含义是“按接口白名单声明”：每个接口只接受本章与第 6、7 章列出的字段/查询参数名，未列出的键一律 4000，不得以忽略或透传方式放行。
3. 全部接口要求 `requireAuth + requirePlatformAdmin`；未认证/过期/撤销/退出为 4010，非平台管理员为 4030；写接口另需合法 Origin，否则 4031；写失败不得产生业务或审计副作用。
4. 不从 body/query 接受 `actorAdminId`、`createdAt`、`updatedAt`、`currentEffective`、`outcome`、排序参数或其他扩展键；`tenantId` 一律由路径给出；`appId` 仅在使生效 body 中是必填字段，在 `/:appId/disable` 中出现即 4000；`status` 只在应用启停入口可写，授权写接口出现即 4000。违反上述任一规则均返回 4000。
5. 格式错误、前导零、`0`、超过 uint64 的 ID 在访问数据库前返回 4000；格式合法但不存在分别返回 4041（租户）、4043（应用）、4044（停用不存在的授权）。

### 5.2 业务码

L1-SPEC-001、L1-SPEC-002 已分配业务码全部原样保留：`4000`、`4010`、`4011`、`4030`、`4031`、`4040`、`4041`、`4042`、`4090`、`4091`、`4092`、`4093`、`4094`、`4290`、`4291`、`5000`。本规格新增：

| HTTP | code | 稳定标识 | 场景 | message |
| --- | --- | --- | --- | --- |
| 404 | 4043 | `APP_NOT_FOUND` | 应用详情、启停、应用侧授权列表，或授权操作的目标应用不存在 | `应用不存在` |
| 404 | 4044 | `GRANT_NOT_FOUND` | 停用不存在的授权记录（使生效入口的无记录属正常开通分支，不使用本码） | `授权不存在` |
| 409 | 4095 | `APP_CODE_CONFLICT` | 新建应用编码唯一键冲突 | `应用编码已存在` |
| 409 | 4096 | `TENANT_DISABLED` | 无记录开通或 `disabled` 记录恢复时租户为 `disabled`（含与应用同时停用） | `租户已停用，无法开通或恢复授权` |
| 409 | 4097 | `APP_DISABLED` | 同上前提下租户 `enabled` 而应用为 `disabled` | `应用已停用，无法开通或恢复授权` |

4096 与 4097 **按码拆分**，不再使用共用码 + `data.reason`：现有 `client/src/api/http.ts` 的 `ApiRequestError` 只保留 `message/code/status/fieldErrors`，不透传 envelope 的 `data`，若继续以 `reason` 区分文案，前端只能退化解析中文 `message`，不可验收；拆码后前端按 `code` 直接选 i18n 键，失败体保持 SPEC-001 原约定不变。需求 §9.1 只要求三条稳定文案，未限定业务码数量，拆码不违反需求。

优先级固定为租户先于应用（同时停用固定 4096），避免同时暴露两个对象停用细节。`4096/4097` 只用于实际写入分支；已 `enabled` 记录的重复使生效即使主数据停用也返回成功（§3.3）。

限流复用既有 `4290`（`请求过于频繁`），不新增 429 业务码；接口级写限流与全局限流共用同一提示与状态。

**与既有码不冲突的核对方式**：

1. 以 `server/src/utils/app-error.js`、`server/src/app.js`、`server/src/middlewares/error-handler.js` 中的 `code:` 字面量为全量集合（当前为 4000、4010、4011、4030、4031、4040、4041、4042、4090、4091、4092、4093、4094、4290、4291、5000）；
2. 与 L1-REQ-003 §14.2 避让清单逐项比对；
3. 与 L1-SPEC-001 §6.1、L1-SPEC-002 §5.2 业务码表逐项比对；
4. 本规格新增 4043、4044、4095、4096、4097 在上述四个集合中均不存在，且不占用避让清单中的 `4040/4041/4042/4090～4094`。

### 5.3 错误优先级

1. zod 输入错误（4000）先于任何业务查询与对象存在性检查。
2. 对象存在性先于主数据状态判定：租户不存在 4041、应用不存在 4043；授权不存在 4044 **只适用于停用入口**，使生效入口的“无记录”是正常开通分支。
3. 主数据状态判定只作用于“实际要写入的分支”（开通与恢复），不作用于已启用授权的幂等分支。
4. 同一请求同时命中租户停用与应用停用时固定返回租户原因（4096），不返回 4097。
5. 任一业务拒绝均整体回滚，不写审计、不推进时间、不留部分写入。

## 6. 应用接口契约

除成功码外，以下接口均可返回通用 `4000/4010/4030/4031/4040/4290/5000`；写接口另可返回 `4031` 与接口级 `4290`。

### 6.1 应用列表

`GET /api/system/apps`

权限：平台管理员会话（只读）。

| 参数 | 规则 |
| --- | --- |
| `page` | 可选，默认 1，正整数，最大 `Number.MAX_SAFE_INTEGER` |
| `pageSize` | 可选，默认 20，1～100 整数 |
| `keyword` | 可选，trim 后最长 100；trim 后空串等同未传 |
| `status` | 可选，严格 `all/enabled/disabled`，默认 `all`；空串、大小写变体与其他值均 4000 |

本接口的合法查询参数白名单固定为 `keyword`、`status`、`page`、`pageSize` 四项；其他查询参数（含排序、授权数量、集团等）一律按未声明字段返回 4000。

成功 200：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "items": [
      {
        "id": "5",
        "code": "bpc",
        "name": "BPC 业务过程协同",
        "status": "enabled",
        "createdAt": "2026-12-21T03:00:00.000Z",
        "updatedAt": "2026-12-21T03:00:00.000Z"
      }
    ],
    "page": 1,
    "pageSize": 20,
    "total": 1
  }
}
```

列表项不含 `remark`、不含授权数量；不开放排序字段、不开放按授权数量筛选。越界页返回空 `items` 与真实 `total`。

### 6.2 新建应用

`POST /api/system/apps`

权限：平台管理员；合法 Origin；接口级写限流。

```json
{ "code": "l2-console", "name": " L2 控制台 ", "remark": " 可选备注 " }
```

| 字段 | 规则 |
| --- | --- |
| `code` | 必填；2～32；`APP_CODE_PATTERN`；不 trim、不转换大小写；格式不合法即 4000 |
| `name` | 必填；trim 后 1～100，超长或空白 4000 |
| `remark` | 可选；trim 后 0～500；缺省保存 `''` |
| 其他 | 出现 `status`、`id`、`createdAt`、`updatedAt`、`actorAdminId` 或任何未知键一律 4000，不忽略 |

成功 201，`data` 为完整应用对象（含 `remark`），`status` 固定 `enabled`；应用与一条 `app_create` 审计在同一事务完成，审计 `before_status` 为 `NULL`、`after_status` 为 `enabled`。

错误：编码冲突 4095（仅 `uk_apps_code` 的 MySQL 1062 映射）；审计失败 5000 且应用回滚。

### 6.3 应用详情

`GET /api/system/apps/:id`

权限：平台管理员。

- `id` 先按 §3.1 校验，非法 4000；
- 存在返回完整应用对象（含 `remark`），HTTP 200；
- 不存在返回 4043；
- 已停用应用正常返回真实 `status`；
- 响应不追加授权数量或授权列表，授权清单由 §7.2 单独分页获取。

### 6.4 启用与停用应用

`POST /api/system/apps/:id/status`

权限：平台管理员；合法 Origin；接口级写限流。

请求 body 仅允许 `{ "status": "enabled" }` 或 `{ "status": "disabled" }`，其他取值 4000。

成功 200 返回最新完整应用对象：

- 实际状态变化：UPDATE `status` 与 `updated_at`，同事务写一条 `app_enable`/`app_disable` 审计（`before_status`/`after_status` 为真实前后值）；
- 相同状态：幂等成功，不 UPDATE、不推进 `updated_at`、不写审计；
- 不级联修改授权记录、不写授权审计、不检查授权数量；
- 不存在 4043；无删除入口。

## 7. 授权接口契约

### 7.1 租户侧授权列表

`GET /api/system/tenants/:id/app-grants`

权限：平台管理员。

1. 先确认租户存在，不存在 4041；已停用租户仍可查询。
2. 参数：

| 参数 | 规则 |
| --- | --- |
| `page` | 可选，默认 1，正整数，最大 `Number.MAX_SAFE_INTEGER`（与 §6.1 同一基础 schema） |
| `pageSize` | 可选，默认 20，1～100 整数 |
| `status` | 可选，严格 `all/enabled/disabled`，默认 `all`；空串、大小写变体均 4000 |
| 其他 | 合法查询参数白名单固定为 `status`、`page`、`pageSize` 三项，其余参数一律 4000 |

§6.1、§7.1、§7.2 三处分页参数共用同一 `page/pageSize` 基础 zod schema，上限、默认值与非法值行为完全一致，不得各自定义。

3. 筛选针对授权记录状态，**不按** `currentEffective` 过滤；因主数据停用而无效的 `enabled` 记录必须照常返回。
4. 排序固定 `g.created_at DESC, g.id DESC`。
5. 成功 200：`data = { items, page, pageSize, total }`，`items` 为 §3.6 授权对象；无授权时返回空数组与 `total: 0`，不创建任何记录。

### 7.2 应用侧授权列表

`GET /api/system/apps/:id/app-grants`

权限：平台管理员。

1. 先确认应用存在，不存在 4043；已停用应用仍可查询。
2. 参数、筛选、排序、越界页语义与 §7.1 完全一致（同一组 query schema，仅父资源不同）；合法查询参数白名单同为 `status`、`page`、`pageSize`，其余参数一律 4000。
3. `items` 与 §3.6 同形（同时含 `tenant` 与 `app` 子对象）；无授权返回空数组与 `total: 0`。
4. 不提供按集团筛选、批量授权或批量操作入口。

### 7.3 使授权生效（开通 / 恢复 / 幂等）

`POST /api/system/tenants/:id/app-grants`

权限：平台管理员；合法 Origin；接口级写限流。

```json
{ "appId": "5" }
```

| 字段 | 规则 |
| --- | --- |
| `appId` | 必填；§3.1 十进制字符串 ID 规则；格式非法 4000，格式合法但不存在 4043 |
| 其他 | 出现 `tenantId`、`status`、`id`、`actorAdminId`、`createdAt`、`updatedAt`、`currentEffective`、`outcome` 或任何未知键一律 4000，且不产生任何写入 |

本入口是需求 §2.3、§4.4、§6.6 规定的**唯一“使授权生效”写入口**，按当前授权记录状态在事务内分流：

| 当前授权记录 | 前置校验 | 结果 | HTTP | 审计 | `outcome` |
| --- | --- | --- | --- | --- | --- |
| 无记录 | 租户与应用均存在且均 `enabled` | 新建 `enabled`，`created_at = updated_at` | 201 | `grant_create` | `created` |
| `disabled` | 租户与应用均存在且均 `enabled` | 恢复 `enabled`，推进 `updated_at` | 200 | `grant_restore` | `restored` |
| `enabled` | 不做主数据状态校验 | 幂等返回最新授权 | 200 | 无 | `unchanged` |

成功响应 `data` 为 §3.6 授权对象并追加 `outcome`；`currentEffective` 按 §3.4 由本次事务内已读取的三行计算。同一入口的三种分支共享同一事务函数、同一锁顺序与同一张锁内裁决表，只按记录状态选择写入或幂等，不存在第二套语义。

错误：

| 场景 | HTTP | code |
| --- | --- | --- |
| 参数/未知字段非法 | 400 | 4000 |
| 租户不存在 | 404 | 4041 |
| 应用不存在 | 404 | 4043 |
| 写入分支且租户 `disabled`（含与应用同时停用） | 409 | 4096 |
| 写入分支且应用 `disabled` 且租户 `enabled` | 409 | 4097 |
| 锁等待超时/死锁/审计失败/提交结果未知 | 500 | 5000 |

### 7.4 停用授权

`POST /api/system/tenants/:id/app-grants/:appId/disable`

权限：平台管理员；合法 Origin；接口级写限流。

请求体必须为空对象；出现任何字段 4000。

- 授权不存在：4044，且**不得**为停用而创建 `disabled` 记录；本入口是 4044 的唯一适用范围；
- `enabled` → `disabled`：UPDATE 状态与 `updated_at`，同事务写 `grant_disable`，返回 200 与最新授权对象；
- `disabled` 重复停用：200 幂等，不 UPDATE、不推进 `updated_at`、不写审计；
- 不要求租户或应用当前启用；不修改租户、应用、集团状态；不删除任何数据；无下游调用；
- 租户不存在 4041、应用不存在 4043 先于 4044 判定。

### 7.5 路径与方法决策说明

1. `/api/system/apps`、`/api/system/tenants/:id/app-grants`、`/api/system/apps/:id/app-grants` 均为“模块 + 复数资源”，动作用 HTTP 方法或既有 `status` 子路径表达，符合 `/api/<模块>/<资源>` 约定。
2. 授权唯一键是“租户 + 应用”。使生效在集合端点 `POST /api/system/tenants/:id/app-grants` 上以 `appId` 指定另一半，语义是“新建该关系或使其生效”；无记录、`disabled`、`enabled` 三分支由服务端在事务内按记录状态判定，不依赖请求级幂等键，也不提供独立的 `/restore` 端点。
3. 需求 §2.3 与 §4.4 已收敛为单一写入口：无记录即开通，`disabled` 即恢复，`enabled` 即幂等；因此“授权不存在”不再用于恢复语义，4044 只保留给停用不存在的授权。
4. 停用不能使用 `DELETE`：本期明确不提供授权删除，且授权记录必须保留历史。之所以不复用 `/:id/status`，是因为该端点若同时接受 `enabled` 会与使生效入口的审计动作和前置状态判定混叠，违背需求 §4.4“分别判定”的要求。
5. 应用侧页面发起开通或恢复时，以所选租户拼装同一规范路径调用，不新增第二套写入口，避免两侧实现语义漂移。

## 8. 分层、文件规划与依赖

依赖方向固定为 `routes → controllers → services → repositories → models`；`middlewares` 只调用 services 暴露的认证结果，不直接访问 repositories；`models/utils/config` 不得反向依赖业务层。所有 SQL 只在 repositories 与迁移中，事务边界只在 services。

本次改动超过 10 个文件是因为同一需求原子覆盖迁移、后端、前端与测试；实施任务必须引用本章清单说明影响范围，不得拆成破坏契约顺序的零散提交。

### 8.1 后端新增文件

```text
server/
├── src/
│   ├── routes/app.routes.js
│   ├── controllers/app.controller.js
│   ├── controllers/app-grant.controller.js
│   ├── services/app.service.js
│   ├── services/app-grant.service.js
│   ├── repositories/app.repository.js
│   ├── repositories/tenant-app-grant.repository.js
│   ├── repositories/app-audit.repository.js
│   ├── repositories/tenant-app-grant-audit.repository.js
│   ├── schemas/app.schema.js
│   ├── schemas/app-grant.schema.js
│   ├── models/app.js
│   ├── models/app-grant.js
│   └── middlewares/write-rate-limit.js
└── migrations/
    ├── 004_apps_and_grants.up.sql
    └── 004_apps_and_grants.down.sql
```

职责要点：

- `models/app.js`：常量、编码正则、映射（`mapApp/mapAppListItem/mapAppSummary`）、`toUint64String` 复用；
- `models/app-grant.js`：授权映射、`currentEffective` 纯函数与 SQL 派生列语义的唯一说明处；
- `schemas/app.schema.js`：应用列表 query、创建 body、params、启停 body；
- `schemas/app-grant.schema.js`：共享 `grantListQuerySchema`、`grantParamsSchema`（租户 `id` 与 `appId`）、`tenantOnlyParamsSchema`（仅租户 `id`）、开通 body（`appId`）、空 body schema；
- `app.repository.js`：应用分页、详情、行锁、插入、状态更新；不含业务码；
- `tenant-app-grant.repository.js`：两侧列表、按唯一键预读/锁定读、插入、状态更新；
- 两个审计 repository 只提供 INSERT 及测试/后续受控查询，**不提供** UPDATE/DELETE 方法；
- `app.service.js`：应用创建、详情、启停与事务；`app-grant.service.js`：使授权生效（内部按记录状态分流为开通/恢复/幂等）、停用与双列表，`ensureGrantEffective` 是唯一写入口事务函数，返回 `outcome`；
- `middlewares/write-rate-limit.js`：基于既有 `express-rate-limit` 的写接口限流工厂，统一输出 4290；
- service 接受可选内部 `operationHooks`，生产装配为空操作，不读取环境变量、不注册路由。

模型层横向引用方向（防循环依赖）：通用原语 `toUint64String`、`toIsoUtc`、`toSafeCount` 与跨域摘要 `mapTenantSummary` 仍由既有 `models/tenant.js` 提供，`models/app.js`、`models/app-grant.js` 允许**单向**引用 `models/tenant.js`；禁止 `models/tenant.js` 反向引用 `app`/`app-grant`，也禁止把应用或授权常量挂到租户模型。若将来原语被三处以上复用，再统一迁到独立 `models/shared.js`，本期不新建该文件。

### 8.2 后端修改文件

| 文件 | 修改范围 |
| --- | --- |
| `server/src/routes/tenant.routes.js` | 追加 `GET /:id/app-grants`、`POST /:id/app-grants`、`POST /:id/app-grants/:appId/disable`，复用认证、校验与写限流中间件 |
| `server/src/app.js` | 挂载 `/api/system/apps`；向租户路由注入 `appGrantService`；创建并共享写限流实例 |
| `server/src/composition.js` | 装配新 repository/service；在 `NO_OP_OPERATION_HOOKS` 中追加 `afterAppStatusPrecheckBeforeAppLock`、`afterGrantPrecheckBeforeLock`、`afterTenantStatusPrecheckBeforeTenantLock` 三个空操作键，并注入应用服务、授权服务与租户服务 |
| `server/src/config/env.js` | 新增两个限流环境变量的 zod 校验与默认值 |
| `server/src/utils/app-error.js` | 新增 4043、4044、4095、4096、4097 工厂（4096 租户停用、4097 应用停用，均不携带 `data`） |
| `server/src/services/tenant.service.js` | **仅**在 `setStatus` 取得租户行锁之前追加一处可选钩子调用 `afterTenantStatusPrecheckBeforeTenantLock()`（见 §9.2.5）；默认 `{}` 空操作，不读取环境变量、不改事务、不改状态判定、不改变返回值与审计 |
| `server/tests/migrations.test.js` | 追加 004 结构与回滚断言；001/002 字节基线与 003 结构断言保持不变 |

`server/src/config/database.js`、`tenant.repository.js`（已有 `findById`/`findByIdForUpdate`）、`tenant.controller.js` 均不修改，直接复用；`tenant.service.js` 只允许上述一处钩子调用，其余逻辑与既有事务边界保持不变。

### 8.3 前端新增文件

```text
client/src/
├── api/apps.ts
├── api/appGrants.ts
├── types/app.ts
├── types/appGrant.ts
├── views/AppListView.vue
├── views/AppDetailView.vue
├── components/AppFormDialog.vue
├── components/TenantAppGrantDrawer.vue
└── components/AppGrantOpenDialog.vue
```

纯展示组件只接收 props、发出事件，不直接调用业务 API；页面负责调用 `api/apps.ts`、`api/appGrants.ts`。多词文件名沿用既有 `useTenantGroupMembership.ts` 的 camelCase 写法，单词语义文件沿用 `tenants.ts`、`groups.ts` 的全小写写法。

### 8.4 前端修改文件

| 文件 | 修改范围 |
| --- | --- |
| `client/src/router/index.ts` | 懒加载注册 `/apps`（`app-list`）与 `/apps/:id`（`app-detail`），置于既有 `AdminLayout` 受保护子路由 |
| `client/src/utils/redirect.ts` | 白名单追加 `app-list`、`app-detail` |
| `client/src/layouts/AdminLayout.vue` | 侧边导航在「集团管理」之后增加「应用管理」；`TabKey` 联合类型增加 `app-list`，`activeTab` 计算属性把 `app-list`/`app-detail` 归入同一页签，页签关闭与跳转逻辑不变 |
| `client/src/views/TenantDetailView.vue` | 增加「应用授权」入口与授权抽屉 |
| `client/src/api/http.ts` | `fallbackMessage` 登记 4043/4044/4095/4096/4097 的最后兜底文案；**不扩展** `ApiRequestError`，不透传 envelope `data` |
| `client/src/i18n/errors.ts` | 新业务码到资源键的映射（4096 → 租户停用、4097 → 应用停用） |
| `client/src/i18n/locales/zh-CN.ts` / `zh-TW.ts` / `en-US.ts` | 追加应用与授权命名空间键，三语键集合完全一致 |

无新增前端依赖，不升级主题依赖，生产 sourcemap 继续关闭。

## 9. 事务、锁与并发

### 9.1 不变量与全局约定

1. 任一 `(tenant_id, app_id)` 至多一条授权记录；该不变量只由 `uk_tenant_app_grants_tenant_app` 最终保证。
2. 授权记录状态只允许 `enabled/disabled`；`currentEffective` 永不落库。
3. 全局排他锁顺序固定为 **租户行 → 应用行 → 授权行**；应用启停只锁应用行，不反向再锁租户行，因此不存在环路。
4. 所有锁定定位使用主键或唯一键，禁止用无确定行范围的查询结果集加锁。
5. 四条写路径（新建应用、应用启停、使授权生效、停用授权）统一使用既有 `withTransaction(callback, { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 })`；同一连接的会话参数由既有 helper 复位。
6. 业务读、写与审计在同一事务完成，响应对象在事务内构造，提交成功后返回，避免提交后再次读取把后一并发事务的结果误作本请求结果。
7. 事务内禁止任何网络调用、事件发布或下游客户端调用。
8. 1213/1205、审计失败或提交结果未知一律返回 5000；服务端不自动重试，不把 1213/1205 转换成 409。

### 9.2 预检 + 判别点 + 锁内复核

每条写路径统一采用“普通读预检 → 可选调度点 → 锁内当前读复核 → 写入”的结构：

1. 预检只用于尽早失败与暴露并发判别点，**不得**作为最终裁决依据；预检建立的一致性读视图不得用于最终状态判断。
2. 判别点位于“对象存在性与状态校验完成之后、业务写入或加锁之前”，由 service 的可选内部钩子实现：`afterAppStatusPrecheckBeforeAppLock`、`afterGrantPrecheckBeforeLock`。生产装配为空操作；不读取环境变量、不注册 HTTP 控制面。
3. 锁内复核使用 `SELECT ... FOR UPDATE` 当前读，取得写入时实际生效的状态，并据此重新选择分支。
4. 预检与锁内复核的结论不一致时，以锁内复核为准，且不得保留预检阶段的任何写入。
5. 租户停用路径（既有 `tenant.service.setStatus`）本身没有独立预检阶段，为实现 AC-18 的“使生效 × 租户停用”真实重叠，只在 `findByIdForUpdate` **之前**追加一处钩子 `afterTenantStatusPrecheckBeforeTenantLock()`：此时路径参数与目标状态已解析、租户行尚未锁定、状态尚未比较与写入，钩子只停顿时序，不参与任何判定。
   - 必须位于锁前：若放在锁后，授权请求会阻塞在租户行锁上，只能构造“租户先完成”的顺序，无法构造“授权先完成、随后租户停用”的顺序。
   - 默认装配为空操作；测试通过 service 的 `operationHooks` 注入，不改环境变量、不设 HTTP 控制面，生产无行为变化。

### 9.3 写路径一：新建应用

1. 开启事务，INSERT `apps(code, name, 'enabled', remark)`；`code` 按原值写入，不做大小写或空白修正。
2. 以 `insertId` 读取完整行，组装 `data`。
3. INSERT 一条 `app_audit_logs(action='app_create', before_status=NULL, after_status='enabled')`，操作人取自 `req.auth.adminId`。
4. 提交；任一步失败整体回滚。
5. 仅 `uk_apps_code` 的 MySQL 1062（或 `ER_DUP_ENTRY` 且 `sqlMessage` 含该键名）映射 4095；其他数据库错误不得伪装为业务冲突。

并发相同编码：无其他故障时恰好一个 201，其余 4095，最终一条应用与一条创建审计。

### 9.4 写路径二：应用启停

1. 开启事务，普通读预检应用（`SELECT id, status ... WHERE id = ?`），不存在 4043。
2. 调用 `afterAppStatusPrecheckBeforeAppLock()`。
3. `SELECT id, code, name, status, remark, created_at, updated_at FROM apps WHERE id = ? FOR UPDATE`，重新取得锁定状态；不存在 4043。
4. 相同状态：直接提交，不 UPDATE、不写审计、不推进 `updated_at`，返回锁定态完整对象。
5. 状态不同：`UPDATE apps SET status = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?`，写一条 `app_enable`/`app_disable` 审计，返回更新后完整对象。
6. 不读取、不修改任何授权行；不因授权数量拒绝停用。

同一应用的并发启停由应用行锁串行化，只有真实转换产生审计。

### 9.5 写路径三：使授权生效（开通 / 恢复 / 幂等）

单一入口内部按锁内记录状态分流，三种分支共用同一事务函数、同一锁顺序与同一裁决表，只以“锁内授权行状态”选择写入或幂等：

1. 开启事务。
2. 预检（普通读）：租户行（不存在 4041）、应用行（不存在 4043）、按唯一键读取授权行。预检会读取主数据状态，但**只用于尽早失败、暴露判别点与决定是否进入写入分支**，不作为最终裁决。
3. 按预检结果做早期拒绝（非最终裁决）：若预检显示走“创建”或“恢复”分支，且租户为 `disabled` → 4096；租户 `enabled` 而应用 `disabled` → 4097。若预检显示记录已 `enabled`，不做该拒绝，直接进入锁内复核。锁内复核结论与预检不一致时一律以锁内为准（§9.2.4）。
4. 调用 `afterGrantPrecheckBeforeLock()`。
5. 锁内当前读，严格按全局顺序：

   ```sql
   SELECT id, code, name, status, remark, created_at, updated_at
   FROM tenants WHERE id = ? FOR UPDATE;

   SELECT id, code, name, status, remark, created_at, updated_at
   FROM apps WHERE id = ? FOR UPDATE;

   SELECT id, tenant_id, app_id, status, created_at, updated_at
   FROM tenant_app_grants WHERE tenant_id = ? AND app_id = ? FOR UPDATE;
   ```

   租户或应用在锁内不存在分别 4041/4043；授权行可能为空。
6. 锁内最终裁决：

   | 锁内授权行 | 锁内租户/应用 | 结果 | HTTP | 审计 | `outcome` |
   | --- | --- | --- | --- | --- | --- |
   | 存在且 `enabled` | 任意（即使已停用） | 幂等返回，不 UPDATE、不审计 | 200 | 无 | `unchanged` |
   | 存在且 `disabled` | 租户 `disabled` | 4096，不写入 | 409 | 无 | — |
   | 存在且 `disabled` | 租户 `enabled`、应用 `disabled` | 4097，不写入 | 409 | 无 | — |
   | 存在且 `disabled` | 均 `enabled` | UPDATE 为 `enabled` 与 `updated_at` | 200 | `grant_restore` | `restored` |
   | 不存在 | 租户 `disabled` | 4096，不写入 | 409 | 无 | — |
   | 不存在 | 租户 `enabled`、应用 `disabled` | 4097，不写入 | 409 | 无 | — |
   | 不存在 | 均 `enabled` | INSERT `enabled` 并写审计 | 201 | `grant_create` | `created` |

   授权行不存在一律属开通分支，**不得**返回 4044。
7. INSERT 若仍发生 `uk_tenant_app_grants_tenant_app` 的 1062（只可能来自绕过锁顺序的直接 SQL 或极端交错），按“重取 → 重新裁决”处理，**不直接假定为幂等成功**，见 §9.7 唯一裁决表。重取与重试合计最多 2 轮（初次插入 + 1 次重试），仍无法判定即返回 5000，不得无限循环。
8. 响应中的 `currentEffective` 由本次事务内已读取的三行经 `isGrantCurrentlyEffective` 计算；不额外查询。

### 9.6 写路径四：停用授权

1. 开启事务。
2. 预检租户（4041）、应用（4043）、按唯一键读取授权行（不存在 4044）。
3. 调用 `afterGrantPrecheckBeforeLock()`。
4. 按全局顺序锁租户行、应用行、授权行；复核存在性，授权行仍不存在则 4044。
5. 锁内 `disabled`：200 幂等，不 UPDATE、不审计；锁内 `enabled`：UPDATE 为 `disabled` 与 `updated_at`，写 `grant_disable`，200。
6. 主数据状态不参与本路径判定，确保租户或应用停用后仍可停用授权。

### 9.7 唯一约束冲突判定次序

| 冲突键 | 触发路径 | 判定次序 | 结果 |
| --- | --- | --- | --- |
| `uk_apps_code` | 新建应用 | 先看是否为该键的 1062，再看错误码 | 4095，事务回滚，不写审计 |
| `uk_tenant_app_grants_tenant_app` | 使授权生效（无记录分支） | 1062 后在同一事务内以锁定读重取，按下方裁决表重新分流 | 见下表；无法判定 → 5000 |
| 其他 1062 | 任意 | 不映射为业务码 | 5000，整体回滚 |

`uk_tenant_app_grants_tenant_app` 的 1062 是本规格**唯一**允许“重取后继续”的分支，§9.5 第 7 条与本节共用同一张裁决表：

| 重取结果（锁定读） | 锁内租户/应用 | 结果 | HTTP | 审计 | `outcome` |
| --- | --- | --- | --- | --- | --- |
| 存在且 `enabled` | 任意（即使已停用） | 幂等返回，不 UPDATE、不审计 | 200 | 无 | `unchanged` |
| 存在且 `disabled` | 租户 `disabled` | 4096，不写入 | 409 | 无 | — |
| 存在且 `disabled` | 租户 `enabled`、应用 `disabled` | 4097，不写入 | 409 | 无 | — |
| 存在且 `disabled` | 均 `enabled` | 按恢复分支 UPDATE 为 `enabled` 与 `updated_at` | 200 | `grant_restore` | `restored` |
| 重取为空 | — | 允许重试一次 INSERT；再次 1062 则再重取一轮 | 取决于重取结果 | — | — |
| 两轮后仍为空或仍冲突 | — | 视为未预期并发，不伪造成功 | 500 | 回滚 | — |

1. 重取必须使用 `SELECT ... FOR UPDATE`，与 §9.5 步骤 5 的锁顺序一致；不得用普通读替代。
2. 重取得到 `disabled` 时**不得**直接返回 200 幂等，必须重新执行租户与应用状态判定，与 §9.5 锁内裁决表保持同一优先级（租户先于应用）。
3. 轮次上限 2 轮（初次 INSERT + 1 次重试），不得递归或无限重试；超限返回 5000。
4. 整个 1062 处理不新增第二条审计：只有实际发生的 `grant_create`/`grant_restore` 才写审计。

### 9.8 并发结果矩阵

| 并发场景 | 实现保证 | 允许结果与不变量 |
| --- | --- | --- |
| 相同编码并发新建应用 | `uk_apps_code` + 应用行唯一键 | 恰好一个 201，其余 4095；一条应用、一条 `app_create` |
| 同一对“租户 + 应用”并发使生效（均通过状态校验） | 预检后判别点重叠，锁顺序串行化，唯一约束兜底 | 两请求均成功（`created` 与 `unchanged`，HTTP 201 与 200），最终一条 `enabled` 授权、一条 `grant_create` |
| 同一授权并发停用 | 授权行锁 | 只有实际转换写一条 `grant_disable`，其余 200 幂等 |
| 同一授权并发使生效与停用 | 租户 → 应用 → 授权行锁 | 按串行顺序裁决，每个真实转换各一条审计，终态等于最后一次写入 |
| 应用并发启停 | 应用行锁 | 终态由串行顺序决定，审计只覆盖真实转换 |
| 使生效与应用停用并发 | 应用行锁互斥 | 先完成方保留 `enabled` 但 `currentEffective=false`；应用停用先完成则写入分支 4097 |
| 使生效与租户停用并发 | 租户行锁互斥 | 使生效先完成 → 授权 `enabled` 且 `currentEffective=false`；租户停用先完成 → 写入分支 4096；两种情况授权记录都不被级联改写 |
| 应用重新启用与恢复分支并发 | 应用行锁 | 恢复方以锁内读到的应用状态为准：`disabled` → 4097，`enabled` → `restored` |
| 集团归属调整与授权操作并发 | 两条路径无共享锁对象 | 互不影响，不产生任何授权写入或授权审计 |

### 9.9 失败与重试边界

1. 审计 INSERT 失败必须回滚业务写入，不得留下孤立审计或部分状态变化。
2. 业务写入成功但提交结果未知时返回 5000，不盲目重放，不返回成功。
3. 不采用保存点实现部分成功，不做自动修复、自动解绑或补偿任务。
4. 前端在 5000 与网络异常下只提示可重试，不自动重试写请求。
5. 唯一例外是 §9.7 的 `uk_tenant_app_grants_tenant_app` 1062 重取与重试，最多 2 轮；1213、1205、审计失败、提交结果未知一律不自动重试。

## 10. 审计设计

### 10.1 事件与载体

| 动作 | 载体表 | `action` | `before_status` | `after_status` |
| --- | --- | --- | --- | --- |
| 应用创建 | `app_audit_logs` | `app_create` | `NULL` | `enabled` |
| 应用启用 | `app_audit_logs` | `app_enable` | `disabled` | `enabled` |
| 应用停用 | `app_audit_logs` | `app_disable` | `enabled` | `disabled` |
| 授权开通 | `tenant_app_grant_audit_logs` | `grant_create` | `NULL` | `enabled` |
| 授权恢复 | `tenant_app_grant_audit_logs` | `grant_restore` | `disabled` | `enabled` |
| 授权停用 | `tenant_app_grant_audit_logs` | `grant_disable` | `enabled` | `disabled` |

1. “目标对象类型”由落地表承载，不重复存列；应用审计的目标标识为 `app_id`，授权审计为 `tenant_id` + `app_id`。
2. 操作人一律取自 `req.auth.adminId`；操作时间由数据库 `CURRENT_TIMESTAMP(6)`（UTC）产生，不接受客户端时间。
3. `action` 枚举固定，不与 `tenant_audit_logs` 的 `create/enable/disable`、`tenant_group_audit_logs` 的 `group_*` 混用；CHECK 从存储层拒绝其他取值与非法前后状态组合。

### 10.2 事务与只追加

1. 每条审计与对应业务写入处于同一事务、同一连接；任一方失败整体回滚。
2. 无实际变化（重复使生效、重复停用、重复启停）不写审计、不推进 `updated_at`。
3. 被拒绝（4000/4041/4043/4044/4096/4097）、并发唯一冲突失败、锁失败均不写审计。
4. 租户或应用状态变化导致 `currentEffective` 变化时不写授权审计；其直接原因由既有租户审计或本期应用审计记录。
5. 集团归属与集团状态变化不写应用或授权审计。
6. 审计 repository 不提供 UPDATE/DELETE，路由不注册审计查询或授权删除端点；本期不提供独立审计页面。

## 11. 中间件、限流、配置与安全

### 11.1 中间件顺序

沿用 L1-SPEC-001 §6.2 的顺序，唯一差异是新增的接口级写限流落在路由层、鉴权之后：

| 顺序 | 中间件 | 作用范围 |
| --- | --- | --- |
| 1 | 禁用 `x-powered-by`、`trust proxy`、`helmet()` | 全局 |
| 2 | `/api` 通用限流 100 次/分钟（4290） | 全部 `/api` |
| 3 | `express.json({ limit: '16kb', strict: true })` | 全局 |
| 4 | 写请求 `Origin` 严格校验（4031） | `/api` 的 POST/PUT/PATCH/DELETE |
| 5 | `requireAuth` + `requirePlatformAdmin`（4010/4030） | 本规格全部接口 |
| 6 | 接口级写限流（4290） | 本规格四个写接口 |
| 7 | 路由级 zod 校验（4000） | 各接口 |
| 8 | controller → service | — |
| 9 | 统一 404（4040）与全局错误处理（5000） | 全局 |

接口级写限流位于鉴权**之后**、zod 校验之前：未认证或非管理员请求一律先得到 4010/4030，不被 429 掩盖，与 AC-01 认证矩阵一致；已认证的脚本化刷写仍会在业务校验前被拒绝。计数只针对已通过鉴权的请求，未认证流量不占用写额度，仍由第 2 层 `/api` 全局限流兜底。

### 11.2 新增配置项

| 变量 | 必填 | 默认 | 校验规则 |
| --- | --- | --- | --- |
| `WRITE_RATE_LIMIT_WINDOW_MS` | 否 | `60000` | 整数，1000～3600000 |
| `WRITE_RATE_LIMIT_MAX` | 否 | `30` | 整数，1～10000 |

1. 只在 `server/src/config/env.js` 读取与校验，缺失时使用默认值，非法值启动即退出（fail fast）。
2. 阈值禁止硬编码在中间件或路由中；不受 `NODE_ENV` 差异影响，生产与测试使用同一套变量名。
3. 本规格只固定变量名、默认值与校验范围；部署模板（`.env.example`、Secret 管理）的登记由运维按既有部署与安全流程处理，规格不修改任何 `.env` 真实值。
4. `RUN_DB_TESTS`、`TEST_DB_*` 仍只属于测试进程，不被应用 `config/env.js` 读取。

### 11.3 接口级限流实现约束

1. 复用既有依赖 `express-rate-limit`，固定窗口；窗口与上限来自 §11.2。
2. 本规格四个写接口（`POST /apps`、`POST /apps/:id/status`、`POST /tenants/:id/app-grants`、`POST /tenants/:id/app-grants/:appId/disable`）共享同一个 limiter 实例与同一 IP 计数窗口，避免按路由拆分产生多份额度。
3. 计数键沿用 `req.ip`（已受 `TRUST_PROXY_HOPS` 约束）；被限流时返回 HTTP 429 与 `{ code: 4290, message: '请求过于频繁', data: null }`。
4. 只读接口不纳入接口级写限流，仍受 `/api` 通用限流保护。
5. 限流不得替代 Origin 校验、zod 校验与鉴权；限流拒绝不得产生任何业务或审计写入。
6. 与既有 `apiRateLimiter` 一致，`createApp` 增加可选 `writeRateLimiter` 注入点：生产按 §11.2 构造，测试可注入固定窗口替身；注入点不得改变默认阈值来源。AC-01 认证矩阵与各错误矩阵用例一律注入放宽阈值的替身，只有 `app-rate-limit.test.js` 使用真实阈值，避免 429 掩盖 4010/4030 断言。

### 11.4 安全与日志

1. 全部 SQL 参数化，排序固定，LIKE 转义，`LIMIT/OFFSET` 绑定；应用数据库账号只授予必要 DML，不授予 DDL。
2. 生产错误不暴露 SQL、堆栈、内部路径或认证信息；5000 使用既有稳定提示。
3. pino 只记录请求关联标识、操作类型、目标租户/应用/授权标识、结果码与异常类型；禁止记录请求体全文、备注全文、Cookie、会话凭据与连接串。
4. 日志中的标识一律为十进制字符串；授权集合如需记录，只允许标识数组。
5. 不新增下游 HTTP 客户端、事件总线或消息队列依赖；`clients` 目录保持空实现。

## 12. 前端规格

### 12.1 路由、菜单与 Tab

| 路由 | 子路由 `path` | 名称 | 页面 | 访问规则 |
| --- | --- | --- | --- | --- |
| `/apps` | `apps` | `app-list` | `AppListView` | 平台管理员会话 |
| `/apps/:id` | `apps/:id` | `app-detail` | `AppDetailView` | 平台管理员会话 |

1. 两条均为既有受保护 `AdminLayout` 的懒加载子路由（`path` 相对父级书写，最终路径为 `/apps`、`/apps/:id`），与 `tenants`、`groups` 同级；部署 base 由 Vite/Vue Router 统一处理，业务路径不写 `/platform`。
2. 侧边导航在「租户管理」「集团管理」之后新增一级菜单「应用管理」，直接指向 `/apps`，无二级菜单；不增加其他菜单。
3. 顶部动态 Tab 复用既有机制：`app-detail` 归属 `app-list` 页签；页签关闭与跳转规则不变；根路径与登录默认落点仍为 `/tenants`。
4. 租户详情新增「应用授权」入口，以抽屉形式在本页打开，不新增第三条业务路由。

### 12.2 页面与组件职责

**AppListView**：关键字、状态筛选、分页、新建入口；表格列为内部标识、编码、名称、状态、创建时间、更新时间；不含备注、不含授权数量、不支持数量排序。

**AppDetailView**：展示完整应用信息（含备注）、状态与启停操作；展示该应用的租户授权列表（分页 + 授权记录状态筛选），支持开通、恢复、停用；恢复与开通调用同一接口，按钮文案按记录状态取「开通/恢复/已启用」；提供返回列表入口。详情默认只加载授权列表第一页，不分批拉取全量。

**AppFormDialog**：只含编码、名称、备注；提交期间 loading 并禁用重复提交与关闭；字段错误定位到字段并保留输入；编码冲突 4095 保留原输入，不自动改名。

**TenantAppGrantDrawer**：由租户详情打开，展示该租户的授权列表（分页 + 状态筛选），可开通（选择启用应用，调用 §7.3）、恢复（对 `disabled` 行调用同一 §7.3 入口，不新增独立接口）、停用（调用 §7.4）；打开时按租户 ID 请求列表，关闭时清空本地状态。

**AppGrantOpenDialog**：开通入口共享组件，`mode` 区分“已知租户选应用”与“已知应用选租户”。应用侧以 `GET /api/system/tenants?status=enabled&keyword=...` 远程搜索并分页，不一次拉取全量租户；租户侧以 `GET /api/system/apps?status=enabled&keyword=...` 远程搜索。恢复不设专用对话框：对 `disabled` 行直接对同一路径重复提交，按响应 `outcome=restored` 提示“已恢复”；`outcome=unchanged` 提示“已启用，无需变更”，避免伪报状态变化。

### 12.3 授权记录与当前有效的展示

1. 列表固定展示两列：`授权记录状态`（`enabled`/`disabled`）与 `当前有效`（有效/无效）。
2. `currentEffective === true` 显示“有效”，否则显示“无效”；不得把 `disabled` 记录显示为“有效”，也不得隐藏 `enabled` 但当前无效的记录。
3. “当前有效”列只读，无开关、无编辑入口；不提供按“当前有效”筛选。
4. 主数据停用导致 `currentEffective=false` 时，列表不做额外前缀或红色警告样式，仅按真实值展示，避免把派生结论表达成新增状态。

### 12.4 状态与交互矩阵

| 状态 | 适用位置 | 呈现与副作用约束 |
| --- | --- | --- |
| 加载中 | 应用列表、应用详情、授权列表、抽屉、对话框 | 显示加载态；禁止重复请求与重复提交 |
| 空数据 | 应用列表、授权列表、抽屉 | 按 §12.5 显示“暂无数据”空态 |
| 筛选无结果 | 应用列表、授权列表、抽屉 | 按 §12.5 显示“无匹配”空态，不当作系统错误 |
| 字段错误 4000 | 新建应用、授权操作 | 定位字段，保留输入，不关闭表单或抽屉 |
| 未认证 4010 | 全部新增页面与抽屉 | 走既有安全回跳，跳转登录并可返回原页面 |
| 无权限 4030 | 全部新增页面与抽屉 | 提示无权限，不渲染业务数据 |
| 应用不存在 4043 | 应用详情、应用侧授权列表、开通 | 停留当前页并显示稳定提示，提供返回列表 |
| 授权不存在 4044 | 停用授权 | 提示授权不存在，刷新列表后可继续操作；不得伪显示成功；开通/恢复不产生该码 |
| 编码冲突 4095 | 新建应用对话框 | 提示编码已存在，保留原输入，不自动改名 |
| 租户已停用 4096 | 开通与恢复 | 显示 `grant.errors.tenantDisabled`，保留已选对象，提示刷新后重试；不读取 `data` |
| 应用已停用 4097 | 开通与恢复 | 显示 `grant.errors.appDisabled`，其余同上；与 4096 文案必须区分 |
| 幂等分支 `outcome=unchanged` | 开通与恢复提交 | 提示“已启用，无需变更”，不声称状态发生变化，不重复提示审计 |
| 限流 4290 | 四个写操作 | 提示请求过于频繁，保留输入，不自动重试 |
| 网络异常 | 全部新增页面与抽屉 | 提示可重试，保留输入与已选对象 |
| 未知错误含 5000 | 全部新增页面与抽屉 | 通用可重试提示，不展示原始错误、SQL、堆栈或路径；不自动重试 |
| 提交中 | 新建、开通、恢复、停用 | loading 且禁用按钮，防止重复提交；成功后刷新对应列表与详情，失败不伪显示成功 |

### 12.5 空态与有效筛选

1. 应用列表有效筛选定义：`keyword` 去除首尾空白后非空，或 `status` 显式传入且不等于 `all`（纯空白关键字与未传等价）。
2. 应用列表 `total=0` 且无有效筛选 → `app.list.emptyNoData`（“暂无应用”）；存在有效筛选 → `app.list.emptyNoMatch`（“没有符合筛选条件的应用”）。两个键与文案不得相同或复用。
3. 授权列表（租户侧与应用侧共用）：`status` 为 `all` 且 `total=0` → `grant.list.emptyNoData`（“暂无应用授权”）；`status` 非 `all` 且 `total=0` → `grant.list.emptyNoMatch`（“当前筛选条件下无匹配授权”）。
4. 翻页、状态切换与授权操作成功后，同一次刷新内同步更新列表与（应用详情场景下的）详情数据，避免空态与计数基于过期结果。

### 12.6 i18n 键位

新增命名空间：

```text
app.nav
app.list.*
app.detail.*
app.form.*
app.status.*
app.validation.*
app.errors.*
grant.list.*
grant.action.*
grant.current.*
grant.outcome.*
grant.form.*
grant.errors.*
```

1. `zh-CN` 提供全部真实文案；`zh-TW`、`en-US` 键集合必须与 `zh-CN` 完全一致，并填入与 `zh-CN` 相同的占位文案。
2. 默认语言与 fallback 均为 `zh-CN`；本期不新增语言切换入口；缺失键回退只是兜底，不得以“可回退”为由缺少 `zh-TW`/`en-US` 键。
3. 新增页面的按钮、列头、空态、提示与校验文案一律通过 `t/$t` 或资源函数取值，不在模板或脚本写死中文。
4. `i18n/errors.ts` 沿用既有“按领域导出取值函数”的写法，新增 `getAppListErrorMessage`、`getAppReadErrorMessage`、`getAppActionErrorMessage`、`getAppFormFieldErrors`、`getAppGrantListErrorMessage`、`getAppGrantActionErrorMessage`；函数内按业务码与字段名选择资源键。4096 与 4097 分别映射 `grant.errors.tenantDisabled` 与 `grant.errors.appDisabled`，前端按业务码选键，不解析 `message`、不读取 `data`。成功提示按响应 `outcome` 选择 `grant.outcome.created`/`grant.outcome.restored`/`grant.outcome.unchanged`；`outcome` 只存在于使生效响应，停用与应用启停按 HTTP 200 显示固定成功文案。`http.ts` 的 `fallbackMessage()` 为 4096/4097 登记通用兜底“主数据已停用，无法开通或恢复授权”，仅在响应无 message 时使用。
5. 既有租户、集团页面文案不改；只在租户详情新增「应用授权」入口文案（新增键，不使用硬编码）。

### 12.7 主题与可访问性

1. 只从 `@happy5333/suite-theme` 唯一入口消费颜色、字号、间距、圆角、阴影与布局尺寸；不复制公共变量、不新建主题版本、不使用 `SUITE_THEME` 之外的自建令牌。
2. 组件局部样式只处理布局，使用 `scoped` 与主题 CSS 变量；生产 sourcemap 保持关闭。
3. 表格、筛选、分页、对话框与抽屉使用 Element Plus 可访问组件，支持键盘焦点、Esc 关闭、表单 label 与屏幕阅读器提示；loading 不得造成焦点丢失。

## 13. 对 L1-SPEC-001 v0.2 安全回跳白名单的增量登记

本节是对 L1-SPEC-001 §10.2 的**增量登记**，不重写、不替代其业务规则。

| 项目 | 登记内容 |
| --- | --- |
| 新增合法回跳目标 | `/apps`（路由名 `app-list`）、`/apps/:id`（路由名 `app-detail`） |
| 保留的查询参数 | 应用列表的 `page`、`pageSize`、`keyword`、`status`；应用侧授权列表的状态与分页参数保存在组件本地状态，不回跳 |
| 默认落点 | 仍为 `/tenants`，未变化 |
| 拒绝规则 | 绝对 URL、`//host`、反斜杠、控制字符、未 `trim` 的空白、登录页、`/session-error`、未注册路由，全部维持原判 |
| 与 SPEC-001 的关系 | SPEC-001 §10.2 的白名单判断逻辑不变，只把上述两个路由名加入允许集合；其“默认落点、拒绝清单、encodeURIComponent 回跳参数”规则一条不改 |

1. 白名单实现只允许在 `client/src/utils/redirect.ts` 的路由名集合中追加成员，禁止改写为前缀匹配或正则放行。
2. 租户详情「应用授权」抽屉不引入新路由，因此不新增白名单条目。
3. 本规格不修改 L1-SPEC-001 文档正文；若需在 SPEC-001 中同步登记，由其责任方按其流程处理。

## 14. 测试要点与 AC 映射

### 14.1 测试层级与运行约定

1. 后端单元/API 测试使用 Node test runner + Supertest 与 fake repository，不访问真实数据库；前端使用 Vitest + Vue Test Utils + jsdom。
2. 真实迁移、唯一约束、当前读与并发测试使用独立 MySQL 8.0.16+ 测试库，顺序执行 001→004 up，结束按 004→001 down；绝不连接开发或生产库。
3. 集成测试通过既有 `npm run test:integration`（`tests/integration/run-docker.js`）执行：由 runner 启动独立 MySQL 容器、生成 `l1_test_` 前缀库名并注入 `TEST_DB_*` 与 `RUN_DB_TESTS=1`。直接运行测试文件时若无 `RUN_DB_TESTS=1` 必须明确 skipped，不得以 skip 冒充通过。

   ```powershell
   npm run test:integration
   ```

4. 测试连接只使用 runner 注入的 `TEST_DB_*`，库名必须 `l1_test_` 前缀，不读取真实 `.env`；发布验收保留实际执行日志与容器清理记录。
5. 004 的 up/down 必须在同一轮集成执行内验证：先 001→004 up，跑用例，再 004 down 断言四张表消失且既有三表仍在。
6. 并发用例不得放入普通单元测试集；每个用例独立清理数据，使用确定性 barrier，不以 `sleep` 或“多次运行没失败”替代正确性证明。

### 14.2 可控重叠构造

1. service 接受可选 `operationHooks`，生产装配为空操作；钩子不影响生产时序。
2. `afterGrantPrecheckBeforeLock`：用于 AC-10、AC-17、AC-18。测试让两个请求都完成对象存在性与状态校验并停在判别点，再释放 barrier，使二者在“写入或加锁之前”真实重叠；断言最终唯一关系条数、最终状态、`updated_at` 是否被幂等请求推进、审计条数。
3. `afterAppStatusPrecheckBeforeAppLock`：用于 AC-04、AC-06、AC-18 的应用侧并发，停点位于应用状态校验之后、应用行锁之前。
4. `afterTenantStatusPrecheckBeforeTenantLock`：用于 AC-18 的“使生效 × 租户停用”，停点位于既有 `tenant.service.setStatus` 解析参数与目标状态之后、`findByIdForUpdate` 调用之前（§9.2.5）。两个方向都用同一钩子族构造：
   - 租户先完成：把使生效停在 `afterGrantPrecheckBeforeLock`，让租户停用完整执行并提交，再释放使生效请求 → 锁内读到租户 `disabled`，写入分支 4096；
   - 授权先完成：把租户停用停在 `afterTenantStatusPrecheckBeforeTenantLock`，让使生效完整执行并提交，再释放租户停用请求 → 授权保持 `enabled`、`currentEffective=false`。
   两个方向都要求两个事务同时处于打开状态，且不得以“先发请求 A 完全结束再发 B”替代。
5. 判别点不得前移到 zod 校验之前，也不得后移到写入之后；去掉延迟注入后，同一用例的最终结果必须落在 §9.8 对应场景允许的结果集合内，且数据库不变量与“审计条数等于实际状态转换次数”恒成立，不得因机器快慢偶发通过或偶发破坏不变量。
6. 所有 barrier 与手工事务在 `finally` 释放，失败时回滚并归还连接，避免测试互相阻塞。
7. 锁等待超时用独立连接显式持锁并把被测事务 `lockWaitTimeoutSeconds` 调小；1213 通过受控 repository 故障注入验证映射与回滚，不为制造死锁让生产代码逆序加锁。

### 14.3 故障注入

1. 分别包装 `app-audit.repository` 与 `tenant-app-grant-audit.repository`，在唯一一条审计写入处抛错，验证应用创建、应用启停、使授权生效（`created` 与 `restored` 两个写入分支各一次）、授权停用共四条写路径均返回 5000 并整体回滚；幂等分支（`unchanged`）不触发审计写入。
2. 断言回滚范围：业务行、状态变化、`updated_at`、审计行全部无残留；不得只检查响应码。
3. 审计断言直接读取测试库：动作枚举、前后状态、`tenant_id` 与 `app_id` 双标识、操作人来自认证主体、UTC 时间、只追加接口边界（无 UPDATE/DELETE 方法）。
4. 时间戳口径（§4.1.9）：断言 `SELECT @@session.time_zone = '+00:00'`；插入后同一行 `created_at` 与 `UTC_TIMESTAMP(6)` 偏差不超过 2 秒；UPDATE 后 `updated_at` 单调不减且由 `UTC_TIMESTAMP(6)` 推进，`created_at` 不变。

### 14.4 AC-01～AC-20 映射

| AC | 测试用例与关键断言 |
| --- | --- |
| AC-01 认证与权限 | 对应用列表/详情/新建/启停、两类授权列表、使生效/停用逐接口执行无 Cookie、伪造、空闲过期、绝对过期、撤销、退出矩阵均 4010；非管理员 4030 且业务与审计零变化；写接口非法 Origin 4031；响应不含业务数据 |
| AC-02 正常新建应用 | 201、完整字段、`status=enabled`、名称与备注 trim、`created_at=updated_at`、一条 `app_create` 且操作人为当前管理员 |
| AC-03 应用输入边界 | 编码 2/32 边界与全部非法样例（`BPC`、`1app`、`-app`、`app-`、`app_test`）；名称空白/100/101；备注 500/501；显式 `status`/`id`/时间字段与未知键均 4000 且零写入；同名不同编码可创建；编码不被静默修正 |
| AC-04 应用编码并发唯一 | 新建应用路径无预检与锁，故在 HTTP 层构造两个真实并发请求（同一编码，使用请求级屏障使两者同时在途，唯一约束为最终裁决），断言恰一个 201、一个 4095；库中一条应用、一条创建审计，失败者无副作用 |
| AC-05 应用列表 | 默认/自定义/非法/越界分页、真实 `total`、关键字与状态 OR/AND、大小写、`%`/`_`/反斜杠字面量、空结果、`created_at DESC,id DESC` 稳定排序；列表项不含 `remark` |
| AC-06 应用详情与启停 | 详情完整字段、4043、停用后可读；双向启停各推进一次时间并写一条正确审计；重复设置同状态 200 且无 UPDATE/审计/时间变化；并发启停只对真实转换写审计；无删除入口 |
| AC-07 停用应用保留授权 | 应用同时存在 `enabled`/`disabled` 授权时停用与再启用，授权记录状态、授权 `updated_at`、授权审计均不变；停用期间全部 `currentEffective=false`；重新启用后仅“授权 `enabled` 且租户 `enabled`”恢复有效 |
| AC-08 首次开通授权 | 201、一条 `enabled` 授权、`created_at=updated_at`、`currentEffective=true`、一条 `grant_create` 含租户与应用双标识；租户、应用、集团数据未变 |
| AC-09 前置状态与不存在对象 | 租户不存在 4041、应用不存在 4043（使生效与停用两个入口均验证）；租户停用 4096、应用停用 4097（两者同时停用固定 4096）；失败体为 `data:null` 且不含 `reason`；停用不存在的授权 4044 且不创建记录；使生效无记录不得返回 4044；授权、时间与审计零变化 |
| AC-10 唯一与并发开通 | 在 `afterGrantPrecheckBeforeLock` 构造重叠，两请求均成功（201 `outcome=created` 与 200 `outcome=unchanged`）；最终一条授权、一条 `grant_create`；直接以 SQL 重复插入同一 `(tenant_id, app_id)` 被唯一键拒绝 |
| AC-11 停用、恢复与重复 | 经同一入口依次执行：开通、停用、重复停用、恢复（同一入口对 `disabled` 记录）、重复恢复，状态序列 `enabled/disabled/disabled/enabled/enabled`；仅首次停用与首次恢复推进时间并各写一条审计；重复调用返回 `outcome=unchanged` 且无审计、无时间变化；`created_at` 始终不变 |
| AC-12 主数据停用后的幂等与停用 | 授权 `enabled` 后停用租户或应用：再次使生效返回 200、`outcome=unchanged`、无状态变化、无审计、`currentEffective=false`；停用该授权仍成功并写一条审计；`disabled` 授权在相同条件下经同一入口恢复，租户停用返回 4096、应用停用返回 4097 |
| AC-13 停用租户不级联授权 | 租户多个 `enabled`/`disabled` 授权在租户停用与再启用后记录状态、时间与授权审计不变；停用期间全部无效，再启用后仅 `enabled` 且应用 `enabled` 的记录有效 |
| AC-14 租户侧授权列表 | `all/enabled/disabled` 筛选只针对记录状态；`currentEffective` 正确；每项含授权与 `app` 完整摘要；4041、停用租户可查；非法参数（含空串与大小写变体）4000；越界页空列表与真实 `total`；排序稳定 |
| AC-15 应用侧授权列表 | 同构断言，`tenant` 摘要完整；4043、停用应用可查；不提供集团筛选或批量入口；越界页语义一致 |
| AC-16 集团归属完全独立 | 对归属多个集团的租户执行新增、替换、解除归属与集团启停，授权条数、授权 `updated_at`、`currentEffective`、授权审计均无变化；未归属租户仍可正常开通 |
| AC-17 授权状态竞争 | 在 `afterGrantPrecheckBeforeLock` 构造开通×停用重叠，最终状态等于最后一次写入，审计条数等于真实转换次数，前后状态连续；相同目标状态的竞争不重复写审计或推进时间 |
| AC-18 授权与主数据竞争 | 按 §14.2.4 构造真实重叠：使生效 × 租户停用（两个方向）、使生效 × 应用停用、使生效 × 应用重新启用，覆盖开通与恢复两个写入分支；授权先完成保留 `enabled` 但 `currentEffective=false`，主数据先完成则租户侧 4096、应用侧 4097；任何顺序均无部分写入、孤立审计或错误有效判定；用例文件 `server/tests/integration/app-concurrency.test.js` |
| AC-19 审计事务与失败回滚 | 对四条写路径分别注入审计失败，均 5000 且业务行、状态、时间、审计全部回滚；被拒绝与幂等请求不新增审计；审计无修改/删除入口 |
| AC-20 隔离、下游副作用与页面安全 | 由 `server/tests/app-isolation.test.js` 静态断言：`package.json` 依赖不含 `axios`/`node-fetch`/`got`/`undici`/`superagent`，`src/` 内无 `http.request`/`https.request`/`fetch(`/`net.connect` 出站调用，`src/clients/` 不存在下游客户端，`src/config/` 只有一套 `database` 连接配置且仅由 `TEST_DB_*` 或 `.env` 注入；由 `server/tests/integration/app-db-scope.test.js` 断言 `SELECT DATABASE()` 为 `l1_test_*`、`SHOW GRANTS FOR CURRENT_USER()` 除当前库与 `*.*` 外不出现第三个库（runner 的 root 账号以 `SKIP` 显式记录，不伪装通过；生产账号范围由部署核查项覆盖）、迁移与 repository SQL 不含跨库限定名（`db.table` 三部分命名）；运行期无出站连接以“无客户端依赖 + 无出站 API 调用 + 无第二套连接配置”三条静态充分条件判定，不引入网络嗅探；新增页面纳入认证与回跳由 `client/tests/auth-router.spec.ts`、`redirect.spec.ts` 覆盖；写请求 Origin 校验由 `app-security.test.js` 覆盖；十类界面状态由 `app-states.spec.ts` 覆盖；生产响应与日志不含凭据、SQL、堆栈或内部路径由 `app-security.test.js` 与 `app-audit.test.js` 覆盖 |

并发条目 AC-04、AC-10、AC-17、AC-18 必须按 §14.2 的可控重叠执行，仅以顺序请求得到预期响应不视为通过。

### 14.5 必要测试文件

```text
server/tests/app-create.test.js
server/tests/app-list.test.js
server/tests/app-detail.test.js
server/tests/app-status.test.js
server/tests/app-grant-effective.test.js   # 单入口三分支 created/restored/unchanged
server/tests/app-grant-disable.test.js
server/tests/app-grant-list.test.js
server/tests/app-security.test.js
server/tests/app-audit.test.js
server/tests/app-isolation.test.js              # AC-20 静态：无下游客户端依赖 / 无出站调用 / 单套连接配置
server/tests/app-rate-limit.test.js
server/tests/migrations.test.js                 # 修改，增加 004 结构与回滚断言
server/tests/integration/app-mysql.test.js
server/tests/integration/app-concurrency.test.js
server/tests/integration/app-db-scope.test.js   # AC-20 集成：库账号权限范围与跨库命名扫描

client/tests/AppListView.spec.ts
client/tests/AppDetailView.spec.ts
client/tests/AppFormDialog.spec.ts
client/tests/TenantAppGrantDrawer.spec.ts
client/tests/app-states.spec.ts
client/tests/app-i18n.spec.ts
client/tests/auth-router.spec.ts                # 修改，增加应用路由
client/tests/redirect.spec.ts                   # 修改，增加应用白名单
client/tests/TenantDetailView.spec.ts           # 修改，增加应用授权入口
client/tests/theme.spec.ts                      # 修改，增加应用页面单一主题源断言
```

## 15. 完成门槛

只有同时满足以下条件，L1-SPEC-003 对应实现才可标记完成：

1. 本规格评审通过，实现与数据模型、接口、业务码、派生字段、锁顺序与审计契约一致；
2. 无跨层 SQL、反向依赖、循环依赖，或通用组件直接调用业务 API；
3. 001/002/003 未改，004 up/down 在独立 MySQL 8.0.16+ 通过，四张新表全字段 COMMENT、utf8mb4、InnoDB、`DATETIME(6)`、外键 RESTRICT、CHECK 实际拒绝非法数据；
4. 后端与前端测试通过，`RUN_DB_TESTS=1` 的真实数据库与并发用例有实际执行证据，AC-01～AC-20 全部可追踪；
5. 并发判别点位于状态校验之后、写入或加锁之前（AC-18 租户停用侧由 `afterTenantStatusPrecheckBeforeTenantLock` 在锁前提供），AC-04/10/17/18 的最终数据库不变量与审计条数均有断言；
6. 前端 `test`、`type-check`、`build` 通过，生产 sourcemap 关闭，三语键集合一致，主题无本地公共变量副本；
7. 接口级写限流阈值来自环境变量，未硬编码，`4290` 与既有全局限流、登录限流互不放宽；
8. 无真实密钥、`.env` 改动、调试钩子暴露、禁区文件手工改动或锁文件手编；
9. 实现评审写入 `docs/reviews/`，P0/P1 全部闭环。

## 16. 非目标、已知局限与后续边界

### 16.1 非目标

1. 应用编辑、删除、图标、分类、版本、依赖编排；
2. 授权删除、有效期、备注、席位与数量限制、集团级授权与继承；
3. 套餐、订阅、订单、支付、计费、用量报表；
4. 下游事件、缓存刷新、账号初始化、会话或令牌撤销；
5. RBAC、菜单/字段权限、集团级数据权限、审批工作流；
6. 批量导入导出、批量授权、独立审计查询页面；
7. 跨库查询、跨库外键、第二套数据库连接；
8. 既有租户与集团页面的整体改造或语言切换入口。

### 16.2 已知局限

1. 接口级写限流为进程内固定窗口实现；多实例部署时每个实例独立计数，实际阈值近似为“单实例上限 × 实例数”。该局限与既有 `/api` 全局限流、登录节流一致，本期不引入 Redis；如需严格全局配额，另立需求。
2. 授权列表在 `status=all` 时依赖 `(tenant_id)`/`(app_id)` 左前缀定位后排序，单租户或单应用的授权行数达到较大规模时可能出现 filesort；本期以索引数量不超过 5 的约束优先，深分页与全量排序优化留待后续需求。
3. MySQL DDL 会隐式提交，004 的“可回滚”指提供经测试的反向 down 脚本，不表示多条 DDL 可由 InnoDB 事务原子回滚；迁移须在维护窗口与备份后执行。
4. `currentEffective` 仅为 L1 主数据视角的派生结论，不构成对下游访问或既有会话的强制失效保证。
5. 应用列表不提供“授权租户数”字段，应用详情的授权清单需单独分页请求；需求未要求该统计，本期不扩展。

### 16.3 后续扩展边界

未来若需要集团级授权、授权有效期、下游事件或跨系统契约，必须通过新需求与新规格演进，并重新评估 OD-01/OD-02/OD-03 的拍板前提。不得在本期实现中提前增加跨库外键、通用权限框架、事件表、授权额度字段或下游客户端。

## 17. 已定结论（原未决问题）

本节问题均已在 L1-REVIEW-018 或需求 v0.4 中确定，不再是待确认项；OD-01/02/03 已拍板，不得重新开启。

| 编号 | 问题 | 结论 | 影响 |
| --- | --- | --- | --- |
| Q-01 | 授权写入口形态 | **单一“使授权生效”入口，不保留独立恢复端点**：集合 `POST /api/system/tenants/:id/app-grants` 按记录状态在事务内分流 `created/restored/unchanged`，`disable` 仍为独立停用入口 | 后续如需改变入口形态须先修订需求 |
| Q-02 | 应用侧是否需要对称写路径（`/api/system/apps/:id/app-grants/:tenantId`） | **不需要**。只保留租户为中心的单写入口，应用侧页面复用同一路径；不进入本期范围 | 若将来需要，按新增写入口重新评审并发与审计用例 |
| Q-03 | 主数据停用是否共用 4096 + `data.reason` | **拆码**：4096 租户停用、4097 应用停用，前端按码选 i18n 键；失败体不扩展 `data` | 已在 §5.2、§12.4、§12.6、AC-09/AC-12 同步 |
| Q-04 | 写限流默认值 | **定为 60 秒 / 30 次 / IP**，可用 `WRITE_RATE_LIMIT_WINDOW_MS`、`WRITE_RATE_LIMIT_MAX` 调整；限流置于鉴权之后 | 与既有全局限流、登录限流互不放宽 |
| Q-05 | 应用列表是否展示“授权租户数” | **不展示**，按 §16.2.5 登记为已知局限；需求未要求该统计 | 应用详情授权清单单独分页请求 |

## 18. 变更记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| 0.1 | 2026-12-21 | 初始技术规格：基于 L1-REQ-003 v0.3 与 L1-REVIEW-017 闭包结论，确定 004 四表追加迁移、应用接口契约、授权“集合开通 + `/restore` 恢复 + `/disable` 停用”三入口、4043/4044/4095/4096 业务码、`currentEffective` 派生口径、锁顺序与并发判别点、审计双表、写接口级限流、前端路由/菜单/抽屉与安全回跳白名单增量登记，以及 AC-01～AC-20 测试映射 |
| 0.2 | 2026-12-21 | 对齐 L1-REQ-003 v0.4（复审 N-1～N-3 闭环）：授权写入口收敛为单一“使授权生效”入口，删除 `/:appId/restore` 端点与相关用例；4044 仅保留“停用不存在的授权”；写响应新增 `outcome`（`created`/`restored`/`unchanged`）；写路径由五条改为四条并同步锁内裁决表、1062 判定与并发矩阵；并发验收改为“落在允许结果集合内且不变量恒成立”；显式登记应用列表 `keyword/status/page/pageSize` 与两类授权列表 `status/page/pageSize` 白名单；Q-01 转为结论，测试文件与 AC 映射同步调整 |
| 0.3 | 2026-12-21 | 按 L1-REVIEW-018 逐项闭环：P1-1 主数据停用拆码为 4096（租户）/4097（应用），删除 `data.reason` 及失败体扩展，同步业务码表、优先级、并发矩阵、前端映射与 AC-09/AC-12；P1-2 在 `tenant.service.setStatus` 锁前追加测试期钩子 `afterTenantStatusPrecheckBeforeTenantLock`，写清位置、默认空操作与 AC-18 双方向构造；P1-3 统一 1062 重取裁决表（`enabled`→幂等、`disabled`→重新校验后恢复或 4096/4097、空→一次重试后 5000，最多 2 轮），消除 §9.5.7 与 §9.7 分歧；P1-4 将 AC-20 落到 `app-isolation.test.js` 与 `integration/app-db-scope.test.js` 的可执行静态/集成断言；P2 全部处理：`outcome` 增量登记、修正 §9.5 步骤 2/3、统一分页上限、限流移至鉴权之后、Q-02～Q-05 固化为结论、声明模型横向引用方向、统一 `DATETIME(6)` 时间戳口径并登记断言 |

2026-12-21：L1-REVIEW-018 复审通过，仅将文档状态更新为“已评审通过”，正文规则与版本号不变。

