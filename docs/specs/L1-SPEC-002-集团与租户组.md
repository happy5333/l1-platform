# L1-SPEC-002 集团与租户组技术规格

| 项目 | 内容 |
| --- | --- |
| 规格编号 | L1-SPEC-002 |
| 所属系统 | L1_PLATFORM |
| 对应需求 | L1-REQ-002 v0.6（已评审通过） |
| 需求评审 | L1-REVIEW-011（通过） |
| 规格评审 | L1-REVIEW-012（不通过）；L1-REVIEW-013（通过） |
| 规格版本 | 0.2 |
| 文档状态 | 已评审通过 |
| 编写日期 | 2026-12-20 |
| 主题基线 | `@happy5333/suite-theme` `v0.1.0` |

## 1. 目标与范围

### 1.1 本期目标

本规格将 L1-REQ-002 v0.6 转化为可实施、可测试的技术契约，覆盖：

1. 集团主数据的列表、新建、详情、编辑、启停及只读旗下租户清单；
2. 租户与集团的多对多归属，每租户最多归属 3 个集团，无主集团、无优先级；
3. 以完整目标集合整体替换租户归属，服务端计算增删差异并只写差异；
4. 租户列表的所属集团数量与三态归属筛选、租户详情的完整集团清单、新建租户的初始集团集合；
5. 集团审计、租户归属审计及新建租户初始归属快照的独立持久化；
6. 集团停用、集团启用、归属写入之间的行锁互斥、当前读、幂等与事务回滚；
7. 集团页面、归属调整抽屉、安全回跳、三语资源键与统一主题复用。

### 1.2 与 L1-SPEC-001 的边界

| 类别 | 本规格追加 | 保持不变 |
| --- | --- | --- |
| 认证与安全 | 新接口复用既有会话认证、平台管理员授权、写请求 Origin 校验和通用限流 | `/login`、登录/退出、Cookie、双超时、登录限流、统一响应、安全回跳拒绝规则均不变 |
| 集团 | 新增集团主数据、旗下租户清单及集团管理接口 | 不引入集团删除、层级、成员、角色或集团级数据权限 |
| 租户列表 | 列表项追加 `groupCount`；查询追加可选 `group` 三态筛选 | 既有字段、`keyword/status/page/pageSize`、排序、分页和缺省结果语义不变 |
| 租户详情 | 追加完整 `groups` 数组 | 既有字段及 4041 语义不变 |
| 新建租户 | 请求追加可选 `groupIds`；创建响应追加 `groups`；同事务写初始归属和创建审计快照 | 编码、名称、备注、初始状态、4090 及既有创建审计动作不变 |
| 租户启停 | 无 | `POST /api/system/tenants/:id/status` 的请求、响应、幂等、审计和停用语义均不变，不追加集团字段，不新增数据异常分支 |
| 租户归属 | 新增 `PUT /api/system/tenants/:id/groups` | 不允许通过该接口修改租户编码、名称、备注或状态 |
| 数据表 | 只通过 003 追加迁移新增五张表 | `tenants`、`tenant_audit_logs` 及 001/002 的列、约束、索引、动作枚举和文件内容不变 |
| 前端 | 新增 `/groups`、`/groups/:id`、一级菜单和归属抽屉 | 默认落点仍为 `/tenants`；既有租户页面不做整体 i18n 改造 |
| 主题 | 新页面消费既有主题包变量 | `@happy5333/suite-theme#v0.1.0` 不升级、不复制公共变量 |

本规格不引入 L1-REQ-006 五段式编号、`obj_no`、编号注册表或发号脚本。接口继续采用 `/api/<模块>/<资源>` 复数资源路径；本期没有角色权限体系，因此不新增权限点表或 `group:*` 权限目录，所有接口权限统一为“有效平台管理员会话”。

### 1.3 L1-REQ-001 / L1-SPEC-001 同步登记清单

以下仅为后续同步登记，本次不修改 L1-REQ-001、L1-SPEC-001。

| 文档位置 | 后续需同步的内容 |
| --- | --- |
| L1-REQ-001 §1.1、§1.2 | 指向 L1-REQ-002；将集团主数据移出非范围，集团组织、成员仍排除；说明归属调整不属于租户基础资料编辑 |
| L1-REQ-001 §2.1 | 平台管理员能力增加集团管理与归属调整，不引入集团级数据权限 |
| L1-REQ-001 §2.6、§2.7 | 回跳白名单增加 `/groups`、`/groups/:id`；默认落点不变；集团页面复用同一主题基线 |
| L1-REQ-001 国际化现状 | 登记为“新增集团相关界面键位齐全，`zh-TW`/`en-US` 填 `zh-CN` 占位文案；缺失键回退仅作兜底”，既有租户页面 i18n 化为后续事项 |
| L1-REQ-001 §3.1、§3.2 | 增加多对多、最多 3 个、无主集团及整体替换说明；“0～3”仅为合法写入约束，读取端遇非法残留按真实数据返回 |
| L1-REQ-001 §4.1～§4.3 | 增加集团数量与筛选、初始集团集合、详情集团清单及未归属语义 |
| L1-REQ-001 §4.5、第 5～7 章 | 增加独立归属审计、异常边界、并发、安全、迁移和验收链接；既有租户状态审计动作不扩展 |
| L1-REQ-001 文档头与变更记录 | 由 L1-REQ-001 责任人按其流程升级版本并记录 L1-REQ-002 范围变更 |
| L1-SPEC-001 §5.5 | 注明集团审计与归属审计由 L1-SPEC-002 新表承载，不改既有表语义 |
| L1-SPEC-001 §6.1 | 同步登记本规格新增业务码和前端兜底文案 |
| L1-SPEC-001 第 8 章 | 链接本规格的租户列表、详情、新建及归属接口追加契约 |
| L1-SPEC-001 前端章节 | 链接集团路由、菜单、抽屉及三语资源；既有租户页面整体 i18n 化不构成本期验收前提；租户列表在存在有效筛选时的“筛选无匹配”空态文案与键由本规格定义，需按其流程登记 |

### 1.4 L1-REVIEW-011 非阻断建议落实位置

| 建议 | 本规格落实 |
| --- | --- |
| NP-1 | §9.3、§12.2 将延迟点明确放在“停用事务完成存在性预检之后、取得集团行排他锁之前”，不误写为在归属新增路径插桩 |
| NP-2 | §11.6 统一为“三语键位齐全并填占位文案，缺失键回退仅兜底” |
| NP-3 | §1.3、§3.1、§4.8、§7.1 明确 0～3 是写入约束，非法残留读取不截断 |
| NP-4 | §11.4、§12.4 AC-24 按状态矩阵的适用位置逐类注入，不在只读页面构造其不会产生的 409 |
| NP-5 | §5.4、§11.4 将“数据异常”限定为归属写入与集团启停，不扩展到租户启停 |
| NP-6 | 本规格不沿用或新增重号的 P1-N1 自检标签；并发用例统一按 AC-21 追踪 |

## 2. 技术决策

| 决策项 | 方案 | 理由与取舍 |
| --- | --- | --- |
| 后端框架 | 沿用 Node.js 22、Express、zod、mysql2/promise、pino | 与 L1-SPEC-001 和现有工程一致，避免引入第二套运行时、认证或错误体系 |
| 数据库 | L1 独立 MySQL 8.0.16+，InnoDB，REPEATABLE READ | 支持唯一约束、强制执行 CHECK、行级排他锁和当前读；不采用跨库 JOIN/外键 |
| 集团表名 | `tenant_groups` | MySQL 8.0 的 `GROUPS` 为保留字，不能采用 `groups`；名称同时体现其租户聚合域含义 |
| 归属模型 | 独立 `tenant_group_memberships` 关联表 | 正确表达多对多；不在 `tenants` 增加单值 `group_id`，也不使用逗号串 |
| 数量上限 | 接口层与服务层共享 `MAX_GROUPS_PER_TENANT = 3` | 常量只在 `models/group.js` 定义一次；数据库只强制 `(tenant_id, group_id)` 唯一，不引入触发器或第二处上限字面量 |
| 归属修改接口 | `PUT /api/system/tenants/:id/groups`，完整集合替换 | PUT 与幂等整体替换语义一致；相比逐条 PATCH 增删，更容易保证最终集合、差异审计和并发串行化 |
| 集团编辑/状态 | `PUT /api/system/groups/:id`；`POST /api/system/groups/:id/status` | 编辑仅整体提交可编辑字段；状态路径与 L1-SPEC-001 租户启停风格一致 |
| 租户归属筛选 | 单参数 `group=all|unassigned|<uint64>` | 一个参数表达互斥三态，避免 `groupId` 与 `ungrouped` 多参数组合产生非法状态 |
| 审计载体 | 集团审计、归属审计各一张新表；初始归属另用一对一快照扩展表 | 保留强 CHECK 和清晰列语义，不改既有审计枚举；快照不是第二条审计事件，解决“只有一条创建审计”与“记录完整初始集合”的并存要求 |
| 审计集合格式 | JSON 数组保存十进制字符串形式的集团 ID，按数值升序 | 避免 JavaScript Number 精度丢失；同一替换的多条审计可用规范化前后集合关联 |
| 并发控制 | 租户行 → 集团行（ID 升序）→ 关联行（集团 ID 升序） | 固定全局顺序消除跨集团逆序死锁；集团行锁同时互斥归属写入与启停 |
| 停用计数 | 集团行 `FOR UPDATE` 后，对关联表执行独立 `COUNT ... FOR UPDATE` | 不依赖预检建立的旧一致性快照；以数据库锁定读看见等待期间已提交的归属 |
| 失败重试 | 1213/1205 整体回滚并返回 5000，服务端不自动重试 | 严格遵循 L1-REQ-002； L1-SPEC-001 登录最终事务的有界重试不得复用到本期写路径 |
| 分页 | 保留 `page/pageSize` 与参数化 OFFSET | 与 L1-SPEC-001 及前端页码契约一致；当前 L1 管理数据规模下优先兼容性，深分页游标留待后续需求 |
| 前端 | Vue 3 + TypeScript + Element Plus，页面本地状态 | 延续既有技术栈；本期无需新增 Pinia 业务 store |
| 国际化 | 新增 Vue 3 兼容的 `vue-i18n`，默认及回退均为 `zh-CN` | 相比自研键值插值，提供标准消息解析、缺键回退与测试生态；只覆盖新增集团相关界面 |
| 主题 | 固定 `@happy5333/suite-theme#v0.1.0` | 保持公共 Design Tokens 单一来源，不新建集团主题变量 |

## 3. 核心领域契约

### 3.1 常量与集合规范化

1. `GROUP_CODE_PATTERN = ^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`，与租户编码同构，长度 2～32。
2. `MAX_GROUPS_PER_TENANT = 3` 只在 `server/src/models/group.js` 定义；zod schema 和 service 必须引用该常量，禁止另写字面量 3。
3. 集团 ID、租户 ID、审计 ID在 API 和领域对象中均为十进制字符串；合法路径 ID 规则沿用 L1-SPEC-001 的 `^[1-9][0-9]{0,19}$` 加 uint64 范围校验。
4. `groupIds` 是 0～3 项的字符串数组，不得重复，不做静默去重、截断或数字转换；服务端比较和排序使用 `BigInt` 数值次序，输出仍为字符串。
5. 集合顺序无业务含义，不输出主集团、优先级、默认集团或排序权重。
6. 读取路径遇到第 4 个及以上归属时不截断；写入时目标集合超过上限返回 4000。当前集合已超上限但目标集合合法时，允许通过整体替换收敛到 3 个及以内，并只按实际增删写审计。
7. 集团名称 trim 后 1～100，允许同名；备注 trim 后 0～500，缺省为空字符串。集团编码创建后不可改，编辑请求出现 `code` 或 `status` 均返回字段错误。

### 3.2 统一领域对象

集团列表项：

```json
{
  "id": "10",
  "code": "grp-acme",
  "name": "ACME 集团",
  "status": "enabled",
  "tenantCount": 2,
  "createdAt": "2026-12-20T08:00:00.000Z",
  "updatedAt": "2026-12-20T08:00:00.000Z"
}
```

集团详情及新建、编辑、启停成功对象在列表项基础上追加 `remark`；列表项不得包含 `remark`。`tenantCount` 是当前全部归属租户数，包含已停用租户，不是表字段，不接受客户端输入，不作为筛选或排序条件。任何返回完整集团对象的响应，其 `tenantCount` 必须取自本次事务内的真实统计；唯一例外是新建集团，此时新行不可能存在关联，`tenantCount` 恒为 0 属真实值（见 §6.2、§9.5）。

租户详情中的集团项：

```json
{
  "id": "10",
  "code": "grp-acme",
  "name": "ACME 集团",
  "status": "enabled"
}
```

`groups` 按集团 ID 数值升序稳定返回，正常为 0～3 项；非法残留按真实数据返回全部项，包括 `disabled` 项。

### 3.3 数量与时间语义

1. 归属实际变化只更新租户的 `updated_at`，不更新任何集团的 `updated_at`；集团自身名称、备注或状态实际变化才更新集团时间。
2. 集团创建、编辑、启停与归属替换均在无实际变化时保持幂等：成功返回，但不 UPDATE、不推进 `updated_at`、不写审计。
3. 集团旗下清单 `status=all` 或未传时，`total` 与同一真实数据下该集团的 `tenantCount` 使用同一口径：直接统计关联行对应的全部租户；`enabled/disabled` 时 `total` 为筛选后数量。
4. 所有数据库时间使用 UTC `DATETIME(6)`，API 输出毫秒精度 ISO 8601 UTC，例如 `2026-12-20T08:00:00.000Z`。
5. 标识和审计中的 uint64 值不经过 JavaScript `Number`；`total`、`tenantCount`、`groupCount` 在确认不超过 `Number.MAX_SAFE_INTEGER` 后输出 JSON number，超出时按未预期数据规模错误处理并记录安全日志，不得输出失真数值。

## 4. 数据模型与迁移

### 4.1 迁移管理

仅新增一对迁移：

```text
server/migrations/003_tenant_groups.up.sql
server/migrations/003_tenant_groups.down.sql
```

1. 001/002 已执行，禁止修改；003 不得 ALTER、DROP、RENAME 或重建任何既有表。
2. 应用启动不自动执行 DDL，由受控迁移流程使用独立账号执行；应用账号不授予 DDL。
3. 003 up 按“主表 → 关联表 → 审计表 → 创建快照表”创建全部表、索引、外键和 CHECK；down 按依赖反向 DROP，仅删除本规格五张新表。
4. 所有表使用 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`，表和全部字段均有业务 COMMENT。
5. 所有表均含 `id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT`、`created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)`、`updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)`。审计与快照表的 `updated_at` 只为统一结构保留，业务永不更新。
6. 所有外键均位于 L1 同库并 `ON DELETE RESTRICT`；不建立跨库外键，不访问 L2/L3/BPC 数据库。
7. 既有租户在迁移后自然表现为未归属，不回填关联行；既有创建审计不回填快照。历史快照缺失表示“L1-SPEC-002 前创建，无初始集团集合格式”，不得误判为空集合。

### 4.2 `tenant_groups`

| 列 | 类型与空值 | 约束与业务含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED，非空 | 主键，集团不可变内部标识 |
| `code` | VARCHAR(32)，非空 | 全库唯一且创建后不可修改的集团编码 |
| `name` | VARCHAR(100)，非空 | trim 后的集团显示名称，不要求唯一 |
| `status` | VARCHAR(16)，非空，默认 `enabled` | 集团主数据状态 |
| `remark` | VARCHAR(500)，非空，默认空串 | trim 后的集团备注 |
| `created_at` / `updated_at` | DATETIME(6)，非空 | 创建时间 / 集团自身最后实际业务变更时间 |

索引与约束：

- `uk_tenant_groups_code(code)`；
- `idx_tenant_groups_created_id(created_at, id)`；
- `idx_tenant_groups_status_created_id(status, created_at, id)`；
- `chk_tenant_groups_status CHECK (BINARY status IN ('enabled', 'disabled'))`。

不存储 `tenant_count`，不设置名称唯一索引，不设置集团删除标记。

### 4.3 `tenant_group_memberships`

| 列 | 类型与空值 | 约束与业务含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED，非空 | 主键，归属关系内部标识 |
| `tenant_id` | BIGINT UNSIGNED，非空 | 关联 `tenants.id` |
| `group_id` | BIGINT UNSIGNED，非空 | 关联 `tenant_groups.id` |
| `created_at` / `updated_at` | DATETIME(6)，非空 | 归属创建时间 / 统一结构保留时间，归属变更通过删建行表达 |

索引、外键与约束：

- `uk_tenant_group_memberships_tenant_group(tenant_id, group_id)`：最终保证同一租户不重复归属同一集团；
- `idx_tenant_group_memberships_group_tenant(group_id, tenant_id)`：支持集团旗下清单、集团计数和指定集团筛选；
- `fk_tenant_group_memberships_tenant(tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT`；
- `fk_tenant_group_memberships_group(group_id) REFERENCES tenant_groups(id) ON DELETE RESTRICT`。

除唯一约束外，不设置“每租户最多 3 行”的触发器或存储过程。两个索引分别覆盖租户侧与集团侧访问，不为同一左前缀重复建索引。

### 4.4 `tenant_group_audit_logs`

该表只承载集团自身审计，不承载租户状态或归属逐条审计。

| 列 | 类型与空值 | 约束与业务含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED，非空 | 主键，集团审计标识 |
| `group_id` | BIGINT UNSIGNED，非空 | 被操作集团，外键 `ON DELETE RESTRICT` |
| `actor_admin_id` | BIGINT UNSIGNED，非空 | 服务端认证管理员，外键 `ON DELETE RESTRICT` |
| `action` | VARCHAR(32)，非空 | `group_create/group_enable/group_disable/group_update` |
| `before_value` | JSON，可空 | 变更前值；`group_create` 必须为 NULL，其余动作必须为 JSON object |
| `after_value` | JSON，可空 | 变更后值；四个动作均必须为 JSON object |
| `created_at` / `updated_at` | DATETIME(6)，非空 | 服务端操作时间 / 统一结构保留时间 |

索引：`idx_tenant_group_audit_logs_group(group_id, id)`、`idx_tenant_group_audit_logs_actor(actor_admin_id, id)`。CHECK 固定四种动作及各动作的空值/JSON 类型组合，动作枚举与既有 `create/enable/disable` 租户状态审计完全分离。

JSON 值契约：

| 动作 | `before_value` | `after_value` |
| --- | --- | --- |
| `group_create` | NULL | 完整创建快照 `{code,name,status,remark}` |
| `group_enable` | `{ "status": "disabled" }` | `{ "status": "enabled" }` |
| `group_disable` | `{ "status": "enabled" }` | `{ "status": "disabled" }` |
| `group_update` | 仅包含实际变化的 `name` 和/或 `remark` 旧值 | 仅包含相同字段的新值 |

### 4.5 `tenant_group_membership_audit_logs`

该表只承载整体替换产生的逐条归属差异，不写入新建租户初始归属事件。

| 列 | 类型与空值 | 约束与业务含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED，非空 | 主键，归属审计标识 |
| `tenant_id` | BIGINT UNSIGNED，非空 | 被调整租户，外键 `ON DELETE RESTRICT` |
| `group_id` | BIGINT UNSIGNED，非空 | 本次实际增加或移除的集团，外键 `ON DELETE RESTRICT` |
| `actor_admin_id` | BIGINT UNSIGNED，非空 | 服务端认证管理员，外键 `ON DELETE RESTRICT` |
| `action` | VARCHAR(32)，非空 | 固定 `group_membership_add` 或 `group_membership_remove` |
| `before_group_id` | BIGINT UNSIGNED，可空 | 添加时 NULL；移除时等于 `group_id` |
| `after_group_id` | BIGINT UNSIGNED，可空 | 添加时等于 `group_id`；移除时 NULL |
| `before_group_ids` | JSON，非空 | 本次替换前完整集团 ID 字符串数组，按数值升序 |
| `after_group_ids` | JSON，非空 | 本次替换后完整集团 ID 字符串数组，按数值升序 |
| `created_at` / `updated_at` | DATETIME(6)，非空 | 服务端操作时间 / 统一结构保留时间 |

索引：`idx_tenant_group_membership_audit_tenant(tenant_id, id)`、`idx_tenant_group_membership_audit_group(group_id, id)`、`idx_tenant_group_membership_audit_actor(actor_admin_id, id)`。

CHECK 必须保证：

1. 动作只取上述两个固定值，禁止 `attach/detach` 等同义变体；
2. `group_membership_add` 满足 `before_group_id IS NULL AND after_group_id = group_id`；
3. `group_membership_remove` 满足 `before_group_id = group_id AND after_group_id IS NULL`；
4. 两个集合列均为 JSON array。集合内字符串和排序由 service 统一规范化，数据库不引入第二套上限校验。

同一次替换产生的所有行使用相同 `actor_admin_id`、操作时间和规范化前后集合；不另设批次 UUID 作为业务依赖。

### 4.6 `tenant_creation_group_snapshots`

该表是既有 `tenant_audit_logs` 创建事件的一对一扩展明细，不是独立审计事件，没有 `action`，不计入归属审计条数。

| 列 | 类型与空值 | 约束与业务含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED，非空 | 主键，创建快照标识 |
| `tenant_audit_log_id` | BIGINT UNSIGNED，非空 | 唯一关联既有创建审计，外键 `ON DELETE RESTRICT` |
| `initial_group_ids` | JSON，非空 | 创建时完整初始集团 ID 字符串数组，按数值升序；无归属保存 `[]` |
| `created_at` / `updated_at` | DATETIME(6)，非空 | 快照创建时间 / 统一结构保留时间 |

约束：`uk_tenant_creation_group_snapshots_audit(tenant_audit_log_id)`、`fk_tenant_creation_group_snapshots_audit ... ON DELETE RESTRICT`，并 CHECK `JSON_TYPE(initial_group_ids) = 'ARRAY'`。

每次通过本期新建租户接口成功创建时，既有 `tenant_audit_logs` 仍只插入一条 `create`，随后在同一事务插入一条快照；即使 `groupIds` 缺省或为空也保存 `[]`。不得插入 `group_membership_add`。该设计不修改既有审计表，又使初始集合成为该唯一创建审计的可追踪扩展明细。

### 4.7 查询与索引使用约束

1. 集团列表使用一次 COUNT 和一次分页 SELECT；分页 SELECT 通过 LEFT JOIN + GROUP BY 聚合 `tenantCount`，禁止逐行 COUNT。集团详情使用一次联查取得集团及计数。
2. 租户列表使用一次带相同筛选条件的 COUNT 和一次分页 SELECT；`groupCount` 通过 LEFT JOIN 聚合，指定集团使用 `EXISTS`，未归属使用 `NOT EXISTS`，禁止逐行查询集团。
3. 集团旗下清单利用 `idx_tenant_group_memberships_group_tenant` 联查 `tenants`；COUNT 与 SELECT 共用集团 ID 和租户状态条件，固定 `created_at DESC, id DESC`。
4. 所有查询明确列名，禁止 `SELECT *`；所有值参数化，动态 IN 只生成与已校验数组等长的占位符；排序字段和方向为服务端固定 SQL，不接受客户端列名。
5. 集团编码、名称及租户关键字中的 `%`、`_`、反斜杠沿用 L1-SPEC-001 的 LIKE 转义，不允许注入通配符。
6. 单表索引不超过 5 个；无外键字段无索引、无冗余 `tenant_count` 列、无跨库约束。
7. 返回完整集团对象的路径（详情、编辑、启停、新建）都必须给出本次事务内的真实 `tenantCount`：详情、编辑、启停各复用本事务内一次聚合/联查得到的计数，不得逐行统计、不得省略字段、不得返回陈旧或缓存值；新建集团因新行不可能有关联，固定为 0 且无需联查。写路径的幂等判定与脏数据判定不得以该统计代替锁内裁决，但也不得以“不查询关联”为由放弃该统计。

### 4.8 已声明存储局限与脏数据读取

1. 数据库允许受控账号绕过应用插入第 4 条不同 `(tenant_id, group_id)`，这是本期明确接受的局限；不得为消除该局限新增触发器、存储过程或第二处上限常量。
2. 该直接写入通道不得成为 HTTP 接口或公开运维能力，仅限测试库构造已知局限。
3. 集团列表/详情、租户列表/详情、旗下租户清单均按真实关联数据返回；超过 3 不截断，停用集团有归属不隐藏、不自动修复、不报 500。
4. 每次只读请求检测到异常时记录有界结构化告警，按“请求 + 异常类型 + 目标对象”去重，不按每一行重复刷日志；响应仍为正常 200。

## 5. 接口通用契约

### 5.1 响应、校验与认证

1. 成功：`{ "code": 0, "message": "ok", "data": ... }`；失败：`{ "code": 非0, "message": "稳定提示", "data": null 或 fieldErrors }`。
2. 所有 body/query/params 使用 zod strict 校验；未知字段、未知查询参数、显式 `null`、错误类型均不得静默忽略。
3. 所有接口先复用通用 16 KB JSON 限制、100 次/分钟 `/api` 限流；写接口复用严格 Origin 校验；所有接口要求 `requireAuth + requirePlatformAdmin`。
4. 未认证/过期/撤销/退出为 4010；已认证但非平台管理员为 4030；非法 Origin 为 4031；写失败不得产生业务或审计副作用。
5. 不新增角色、菜单权限、字段权限或集团数据权限，不从 body/query 接受 `actorAdminId`；出现该字段按未知字段拒绝，操作人只取 `req.auth.adminId`。
6. 合法但不存在的目标分别使用 4041/4042；格式错误、前导零、0、超过 uint64 的 ID 在数据库访问前返回 4000。

### 5.2 业务码扩展

L1-SPEC-001 §6.1 的 4000、4010、4011、4030、4031、4040、4041、4090、4290、4291、5000 全部原样保留。新增：

| HTTP | code | 稳定标识 | 场景 | message |
| --- | --- | --- | --- | --- |
| 404 | 4042 | `GROUP_NOT_FOUND` | 集团详情、编辑、启停、旗下清单，或归属目标集团不存在 | `集团不存在` |
| 409 | 4091 | `GROUP_CODE_CONFLICT` | 新建集团编码唯一键冲突 | `集团编码已存在` |
| 409 | 4092 | `GROUP_DISABLED` | 新建租户或整体替换的目标集合包含已停用集团 | `集团已停用` |
| 409 | 4093 | `GROUP_HAS_TENANTS` | 启用状态集团停用前锁内计数不为 0 | `集团下仍有租户，请先解除归属` |
| 409 | 4094 | `GROUP_DATA_INCONSISTENT` | 写路径检测到已停用集团仍存在归属等破坏不变量的残留 | `数据异常，请联系管理员` |

集合超过 3、重复 ID、非法筛选和非法分页均使用既有 4000，不另造业务码。锁等待超时、死锁、非预期数据库错误使用 5000。只有 `uk_tenant_groups_code` 的 MySQL 1062 映射为 4091；只有 `uk_tenants_code` 的 1062 继续映射 4090；归属唯一键在已串行化写路径发生意外冲突时映射 4094，其他数据库错误不得伪装成业务冲突。

### 5.3 通用错误优先级

1. zod 输入错误先于业务查询：目标集合超上限、重复项、未知字段始终 4000。
2. 路径主体不存在先于集合目标校验：整体替换的租户不存在返回 4041；新建集团/编辑/启停目标不存在返回 4042。
3. 整体替换在锁内先确认当前归属是否含已停用集团；存在则 4094。随后检查目标集团存在性和状态，目标不存在 4042、目标已停用 4092。
4. 集团启停先检查“当前已为 disabled 且仍有归属”的异常，返回 4094；否则正常 enabled 集团停用且计数不为 0 返回 4093。
5. 4094 优先于脏数据上的重复状态/重复归属幂等返回，防止把异常状态伪装为正常成功；正常数据上的幂等规则不变。
6. 任一业务拒绝均回滚事务，不写审计、不推进时间、不保留已写入的差异。

### 5.4 非法残留的精确写入口径

| 检测结果 | 只读接口 | 归属整体替换 | 集团启停 |
| --- | --- | --- | --- |
| 某租户当前归属超过 3 | 返回全部真实项/数量并告警 | 目标超过 3 返回 4000；目标合法且不含其他异常时允许收敛并写差异审计 | 不扫描无关租户，不因此拒绝正常集团启停 |
| 当前租户已归属一个 disabled 集团 | 返回该集团真实 `disabled` 项并告警 | 对该租户的替换返回 4094，即使提交意在移除，也转交受控数据修复；不得自动解绑 | 对该集团启用、停用或重复停用均返回 4094 |
| 目标集团为 disabled，但当前租户无该脏归属 | 按真实数据读取 | 返回 4092，不扫描或阻断于其他租户的无关残留 | 按该集团自身锁内计数决定正常启用或 4094 |

集团编辑不属于上述异常拒绝路径；已停用集团仍可编辑名称和备注。租户启停完全沿用 L1-SPEC-001，不新增 4094。

## 6. 集团接口契约

除成功状态码外，以下接口均可返回通用 4000、4010、4030、4031、4040、4290、5000；写接口产生业务拒绝时不留任何部分写入。

### 6.1 集团列表

`GET /api/system/groups`

权限：平台管理员。

查询参数：

| 参数 | 规则 |
| --- | --- |
| `page` | 可选，默认 1，正整数，最大 `Number.MAX_SAFE_INTEGER` |
| `pageSize` | 可选，默认 20，1～100 整数 |
| `keyword` | 可选，trim 后最长 100；trim 后空串等同未传 |
| `status` | 可选，严格 `all/enabled/disabled`，默认 `all` |

关键字对编码、名称做不区分大小写包含匹配，二者 OR；与状态 AND。固定 `created_at DESC, id DESC`，不开放排序字段，不支持按 `tenantCount` 筛选/排序，不支持“仅看未归属集团”。

有效筛选条件定义（后端判定、前端空态与 i18n 键选择共同使用）：`keyword` 去除首尾空白后非空，或 `status` 显式传入且不等于 `all`。纯空白 `keyword` 与未传完全等价，不得被当作“命中空集”的有效筛选。该定义直接决定 §11.5 两种空态的选取。

成功 200：`data = { items, page, pageSize, total }`，`items` 为 §3.2 集团列表项。越界页返回空 `items` 和真实 `total`。

### 6.2 新建集团

`POST /api/system/groups`

权限：平台管理员；合法 Origin。

请求 body 仅允许：

```json
{ "code": "grp-acme", "name": " ACME 集团 ", "remark": " 可选备注 " }
```

`remark` 可省略并默认空串；显式 `status`、审计人或未知字段返回 4000。成功 201，返回完整集团对象，`status=enabled`、`tenantCount=0`。新建集团尚不可能存在归属行，该 0 是无须联查即可确认的真实值，不构成 §4.7 第 7 条的“省略计数”；此豁免仅适用于新建路径，不得套用到详情、编辑、启停。集团与一条 `group_create` 审计同事务；并发相同编码恰一个 201，其余 4091。

### 6.3 集团详情

`GET /api/system/groups/:id`

权限：平台管理员。成功 200 返回完整集团对象和真实 `tenantCount`；不存在 4042。已停用集团仍可读取，有异常归属时仍返回真实数量并告警。

### 6.4 编辑集团

`PUT /api/system/groups/:id`

权限：平台管理员；合法 Origin。

请求 body 仅允许 `name`、`remark`，表示可编辑字段整体替换：`name` 必填，`remark` 可省略并按空字符串处理。前端编辑必须基于详情提交完整名称和备注。`code`、`status`、审计人及未知字段返回 4000。

成功 200 返回最新完整集团对象，其中 `tenantCount` 为本次事务内对关联关系的真实统计，与列表、详情同源，必须等于该集团在集团列表中所属租户数量。仅实际变化字段进入一条 `group_update` 审计；完全相同提交不写审计、不更新时间，但响应仍必须携带上述真实 `tenantCount`，不得省略字段、不得返回 0 或缓存值。不存在 4042；停用集团允许编辑。

### 6.5 设置集团状态

`POST /api/system/groups/:id/status`

权限：平台管理员；合法 Origin。

请求 body 仅允许 `{ "status": "enabled" }` 或 `{ "status": "disabled" }`。成功 200 返回完整集团对象，含本次事务内统计的真实 `tenantCount`，与 §6.1 列表、§6.3 详情同源。

- enabled → disabled：按 §9.3 锁内计数为 0 才成功，否则 4093；成功响应的 `tenantCount` 取该锁内计数；
- disabled → enabled：允许启用，但若锁后发现该 disabled 集团仍有归属则 4094；成功响应的 `tenantCount` 取该锁内计数；
- 相同状态：正常数据下成功且幂等，并返回真实 `tenantCount`；`enabled` 幂等成功不做脏数据判定，但不得因此省略该字段或返回 0；disabled 且仍有归属的异常数据按 4094 处理；
- 不存在：4042；实际转换写一条对应集团状态审计；无删除、自动解绑、级联或下游调用。

### 6.6 集团旗下租户清单

`GET /api/system/groups/:id/tenants`

权限：平台管理员。先确认集团存在，不存在 4042。

| 参数 | 规则 |
| --- | --- |
| `page` | 可选，默认 1，正整数 |
| `pageSize` | 可选，默认 20，1～100 整数 |
| `status` | 可选，严格 `all/enabled/disabled`，默认 `all`；空串、大小写变体及其他值均 4000 |

成功 200：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "items": [
      { "id": "20", "code": "acme", "name": "ACME", "status": "enabled" }
    ],
    "page": 1,
    "pageSize": 20,
    "total": 1
  }
}
```

固定按租户 `created_at DESC, id DESC`；越界页为空且保留真实 `total`。接口只读，不提供解绑、批量操作或调整归属动作。

## 7. 租户接口契约追加

### 7.1 租户列表

`GET /api/system/tenants`

在 L1-SPEC-001 查询参数基础上追加可选 `group`：

| 取值 | 含义 |
| --- | --- |
| 未传或 `all` | 全部归属状态，行为与既有实现一致 |
| `unassigned` | 仅当前关联行数为 0 的租户 |
| `<uint64>` | 仅当前归属该集团 ID 的租户；不要求集团为 enabled |

空串、前导零、0、超 uint64、其他字面量均为 4000。以不存在或正常已停用集团 ID 筛选返回空集与真实 `total=0`，不返回 404/409；若停用集团存在非法残留，按真实数据返回并告警。

有效筛选条件定义与 §6.1 同构：`keyword` 去除首尾空白后非空、`status` 不等于 `all`、`group` 不等于 `all`，三者任一成立即视为“存在有效筛选”。纯空白 `keyword` 与未传等价，`group=all` 与未传等价；`group=unassigned` 属于有效筛选。该定义决定 §11.5 中租户列表两种空态的选取。

每个列表项追加 `groupCount`，不追加集团名称或 `groups`。该字段不可排序、不可按数值筛选；`sort`、`minGroupCount` 等未知参数均 4000。`group` 与既有关键字、状态为 AND，缺省时原结果不变。

### 7.2 新建租户

`POST /api/system/tenants`

请求在既有 `code/name/remark` 上追加可选 `groupIds`：

```json
{
  "code": "acme",
  "name": "ACME",
  "remark": "",
  "groupIds": ["10", "12"]
}
```

`groupIds` 缺省等同 `[]`，元素为 uint64 字符串，0～3 项且不得重复。成功 201，既有完整字段不变并追加按 ID 升序的 `groups`；初始状态仍为 enabled。

创建、初始归属、一条既有 `create` 审计和一条 `tenant_creation_group_snapshots` 在同一事务完成。初始集合不产生归属添加审计。目标不存在 4042、目标停用 4092；任何失败均不保留租户、关联、创建审计或快照。租户编码冲突仍 4090。

### 7.3 租户详情

`GET /api/system/tenants/:id`

成功 200 在既有完整对象上追加 `groups` 数组，每项含 `id/code/name/status`，按集团 ID 数值升序。未归属返回 `groups: []`；非法残留不截断、不按状态过滤，仅告警。不存在仍 4041。

### 7.4 整体替换租户归属

`PUT /api/system/tenants/:id/groups`

权限：平台管理员；合法 Origin。

请求 body 仅允许：

```json
{ "groupIds": ["10", "12"] }
```

空数组合法，表示解除全部归属；不得包含 `status/code/name/remark/actorAdminId` 等字段。集合校验和集团目标校验同 §7.2。

成功 200 返回该次串行化事务完成后的完整租户对象，包含更新后的 `groups`。服务端 diff 当前集合与目标集合，只增删差异，按实际变化逐条写 `group_membership_add/remove`；完全相同的集合不写关联、不更新租户、不写审计。

错误：租户不存在 4041；目标集团不存在 4042；目标集团停用 4092；当前归属含停用集团等异常 4094；超上限/重复/未知字段 4000；锁超时/死锁 5000。所有失败整体回滚。

### 7.5 不变的租户接口

`POST /api/system/tenants/:id/status` 不追加任何请求或响应字段，继续返回 L1-SPEC-001 的完整租户基础对象，不追加 `groups`。既有租户状态审计只含 `create/enable/disable`，归属操作不得写入该动作序列。

## 8. 分层与文件规划

依赖方向固定为 `routes → controllers → services → repositories → models`；`models/utils/config` 不得反向依赖业务层。所有 SQL 只在 repositories 和迁移中，事务边界只在 services。controller 只提取参数、调用 service 和格式化响应；repository 不判断业务分支、不返回 HTTP 错误。

本期文件超过 10 个是因为同一需求原子覆盖迁移、后端、前端和测试，实施前必须在开发任务中引用本清单说明影响范围并确认，不得拆成破坏契约顺序的零散提交。

### 8.1 后端新增文件

```text
server/src/
├── routes/group.routes.js
├── controllers/group.controller.js
├── services/group.service.js
├── services/tenant-membership.service.js
├── repositories/group.repository.js
├── repositories/tenant-group-membership.repository.js
├── repositories/group-audit.repository.js
├── repositories/tenant-group-membership-audit.repository.js
├── repositories/tenant-creation-group-snapshot.repository.js
├── schemas/group.schema.js
├── schemas/tenant-membership.schema.js
└── models/group.js
```

职责要点：

- `models/group.js`：集团/关联映射、常量、uint64 与集合规范化纯函数；
- `tenant-membership.schema.js`：共享 `groupIdsSchema`，供新建租户和整体替换共同引用；
- `group.repository.js`：集团 CRUD 查询、行锁、计数联查，不处理业务码；
- `tenant-group-membership.repository.js`：当前集合预读、锁内读、计数、差异增删和列表聚合；
- 三个审计/快照 repository 只提供 INSERT 及测试或后续受控查询，不提供 UPDATE/DELETE 方法；
- `group.service.js`：集团创建、编辑、启停、只读查询与事务；`tenant-membership.service.js`：整体替换及差异审计；
- 测试调度钩子作为 service 的可选内部依赖注入，生产 composition 使用空操作，不新增 HTTP 控制面。

### 8.2 后端修改文件

| 文件 | 修改范围 |
| --- | --- |
| `server/src/routes/tenant.routes.js` | 注册 `PUT /:id/groups`，复用认证与校验中间件 |
| `server/src/controllers/tenant.controller.js` | 追加归属替换编排，不写业务逻辑 |
| `server/src/services/tenant.service.js` | 扩展列表/详情/创建，编排初始归属、既有创建审计和快照 |
| `server/src/repositories/tenant.repository.js` | 追加列表聚合计数、筛选和租户更新时间写入；SQL 仍集中于此 |
| `server/src/schemas/tenant.schema.js` | 组合共享 `groupIdsSchema` 和 `group` 查询 schema |
| `server/src/models/tenant.js` | 追加 `groupCount/groups` 的安全映射，保持原字段不变 |
| `server/src/utils/app-error.js` | 新增 4042、4091～4094 工厂 |
| `server/src/composition.js` | 装配新 repository/service 与可选测试钩子 |
| `server/src/app.js` | 挂载 `/api/system/groups`，向租户路由注入归属 service |

`server/src/config/database.js` 已支持 `queryTimeoutMs` 和 `lockWaitTimeoutSeconds`，直接复用，无需修改；`env.js` 不新增应用变量。

### 8.3 前端新增文件

```text
client/src/
├── api/groups.ts
├── types/group.ts
├── views/GroupListView.vue
├── views/GroupDetailView.vue
├── components/GroupFormDialog.vue
├── components/TenantGroupMembershipDrawer.vue
├── i18n/index.ts
├── i18n/errors.ts
└── i18n/locales/
    ├── zh-CN.ts
    ├── zh-TW.ts
    └── en-US.ts
```

通用展示组件只接收 props、发出事件，不直接发业务 API；页面或业务组合函数负责调用 `api/groups.ts`、`api/tenants.ts`。集团选择控件支持启用集团远程搜索与分页，不一次拉取全量集团。

### 8.4 前端修改文件

| 文件 | 修改范围 |
| --- | --- |
| `client/src/api/tenants.ts` | 增加归属筛选、初始集团、详情集团及整体替换调用 |
| `client/src/api/http.ts` | 登记 4042、4091～4094 的非 i18n 最后兜底文案，保留统一错误规范化 |
| `client/src/types/tenant.ts` | 增加 `groupCount/groups/groupIds/group` 类型 |
| `client/src/router/index.ts` | 懒加载注册集团列表与详情，认证元信息复用后台壳 |
| `client/src/utils/redirect.ts` | 白名单追加 `group-list/group-detail`，默认仍为 `/tenants` |
| `client/src/layouts/AdminLayout.vue` | 在租户管理后增加“集团管理”一级菜单，无二级菜单 |
| `client/src/views/TenantListView.vue` | 增加数量列、三态筛选、初始集团选择和抽屉入口 |
| `client/src/views/TenantDetailView.vue` | 展示集团清单并接入同一抽屉 |
| `client/src/main.ts` | 注册 i18n；主题仍只从既有主题包导入 |

`client/package.json` 仅在实施时通过包管理器新增 Vue 3 兼容的 `vue-i18n`，锁文件由同一安装命令更新，禁止手编；不升级主题依赖。

## 9. 并发与事务设计

### 9.1 全局不变量与事务参数

1. 正常应用写入后，任何 disabled 集团的归属租户数必须为 0；任何新增归属的目标集团在写入时必须为 enabled。
2. 同一租户的整体替换由租户行锁串行化；最终结果等价于锁获得顺序中的依次整体替换。
3. 全局排他锁顺序固定：租户行 → 集团行（uint64 数值升序）→ 关联行（集团 ID 数值升序）。不得因客户端数组顺序改变加锁顺序，不得对同一对象重复加锁。
4. 所有锁定定位均使用主键或唯一键；禁止用无确定行范围的查询结果集加锁替代具体行锁。
5. 五条互斥写路径使用既有 `withTransaction(callback, { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 })`；同一连接的会话参数由既有 helper 复位。事务内不得发网络请求。
6. 所有业务读、写和审计在同一事务完成；返回值在事务内构造，提交成功后返回，避免提交后再次读取把后一并发事务的结果误作为本请求结果。
7. 1213/1205 或提交结果未知均返回 5000；不在服务端自动重试，不盲目重放提交结果未知的事务。
8. 返回完整集团对象的写路径（编辑、启停）一律在同一事务内取得真实 `tenantCount` 用于组装响应；“跳过计数”只允许出现在不返回完整集团对象的纯内部判定路径上（例如仅用于状态机裁决且不构造响应），不得出现在任何返回完整集团对象的契约中。

### 9.2 写路径一：归属整体替换

固定步骤：

1. 开启事务，`SELECT id, code, name, status, remark, created_at, updated_at FROM tenants WHERE id = ? FOR UPDATE` 锁定租户；不存在则 4041。
2. 为确定待锁集团全集，可用唯一索引做一次不带锁的 `SELECT group_id FROM tenant_group_memberships WHERE tenant_id = ?`。该预读只用于计算锁全集，不得用于最终 diff、计数或状态裁决。
3. 将“预读当前集团 ∪ 目标集团”按 uint64 升序排序，逐个执行 `SELECT id, code, name, status, remark, created_at, updated_at FROM tenant_groups WHERE id = ? FOR UPDATE`。目标缺失记录为 4042 候选，但在任何关联写入前统一拒绝。
4. 集团行全部锁定后，执行 `SELECT id, group_id FROM tenant_group_memberships WHERE tenant_id = ? ORDER BY group_id ASC FOR UPDATE`，以该锁定读得到最终当前集合和锁内数量；不得使用第 2 步预读替代。
5. 若当前集合包含 disabled 集团，记录告警并返回 4094；若目标集团不存在返回 4042；若任一目标集团非 enabled 返回 4092。全部校验在关联写入前完成。
6. service 再次以共享常量校验目标长度及 diff 后集合长度均不超过 3；该锁内裁决不得以接口层校验代替。当前集合超过 3 但目标合法时允许收敛。
7. 用最终当前集合与目标集合计算 `toAdd/toRemove`。无差异则提交只读结果，不 UPDATE、不写审计。
8. 有差异时，将所有变化按集团 ID 数值升序排列；每个集团依次执行唯一键 DELETE 或 INSERT，再插入对应归属审计。不得先写合法元素再发现后续非法元素。
9. 每条审计写相同规范化 `before_group_ids/after_group_ids`；添加/移除的前后单值按 §4.5 写入。全部差异完成后仅一次 UPDATE 租户 `updated_at = UTC_TIMESTAMP(6)`。
10. 集团行只用于状态互斥，不执行集团 UPDATE，因此集团更新时间不变；租户状态、编码、名称、备注不变，既有状态审计不新增。

### 9.3 写路径二与三：新建租户初始归属、集团停用

**新建租户带初始归属（空集合同理）：**

1. 在事务内 INSERT enabled 租户，取得 `insertId`；INSERT 在同一事务持有新租户行排他锁，再以主键 `FOR UPDATE` 读取完整行。
2. 将初始集团 ID 按数值升序逐个 `SELECT ... FOR UPDATE`；任一不存在 4042，任一非 enabled 4092。
3. 按集团 ID 升序 INSERT 关联行；空集合跳过。
4. 插入唯一一条既有 `tenant_audit_logs(action='create')`，取得审计 ID，再插入 `tenant_creation_group_snapshots(initial_group_ids)`，空集合也写 `[]`。
5. 不写归属添加审计；任一步失败回滚租户、全部关联、创建审计和快照。唯一编码冲突仍映射 4090。

**集团停用：**

1. 开启事务后先做一次普通存在性预检；预检不存在返回 4042。该预检会建立一致性读视图，因此其结果不得用于后续计数。
2. 在“存在性预检完成之后、集团行排他锁之前”保留内部可注入调度点 `afterDisablePrecheckBeforeGroupLock`。生产为空操作，测试可用 Promise barrier 暂停；不是公开接口或环境开关。
3. 执行集团主键 `SELECT ... FOR UPDATE`，重新取得锁定后的集团状态。
4. 在同一事务内执行独立锁定计数：

   ```sql
   SELECT COUNT(*) AS tenant_count
   FROM tenant_group_memberships
   WHERE group_id = ?
   FOR UPDATE
   ```

   该语句利用 `(group_id, tenant_id)` 索引，对相关关联索引记录执行当前读/加锁读；不得改写成普通 COUNT，也不得使用预检快照。
5. 若锁内集团已为 disabled 且计数大于 0，返回 4094；若集团为 enabled 且计数大于 0，返回 4093。两种拒绝均不更新、不审计。
6. 若集团已为 disabled 且计数为 0，幂等成功；若集团为 enabled 且计数为 0，UPDATE 状态与更新时间，插入一条 `group_disable` 审计后提交。
7. 计数与状态更新始终在同一事务、同一集团行锁内。§12.2 的可控调度与 §12.4 的 AC-21 用例必须证明等待期间提交的归属会被第 4 步看到。

### 9.4 写路径四与五：集团启用、集团编辑

**集团启用：**

1. 不做事先普通读，直接以主键 `SELECT ... FOR UPDATE` 锁定集团；不存在 4042。
2. 当前为 enabled 时：不做脏数据判定、不 UPDATE、不写审计、不推进任何时间；但 §6.5 的响应是完整集团对象，因此仍须在同一事务内对关联关系执行一次 `tenantCount` 统计用于组装响应。该统计只服务响应，不参与幂等判定，不得把“正常 enabled 集团有归属”误判为 4094，并遵守 §4.7 禁止逐行统计。
3. 当前为 disabled 时，在取得集团锁之后执行一次关联 COUNT 以识别脏数据。该查询是此事务首个一致性读，其视图建立在集团锁之后；所有合法归属写入又必须先取得同一集团锁，因此不会漏掉等待前已提交的合法写入。此路径只排他锁定集团行，不对租户或关联行加排他锁。
4. 计数大于 0 表示 disabled 集团仍有归属，返回 4094；计数为 0 时 UPDATE enabled 和更新时间，插入 `group_enable` 审计。启用不设置归属数量业务上限。
5. 两条分支均以本事务内同一次计数的结果作为响应 `tenantCount`：enabled 分支来自第 2 步，disabled 分支来自第 3 步；不得返回 0、不得缺字段、不得使用提交后再次读取或跨请求缓存值。

**集团编辑：**

1. 直接以主键 `SELECT ... FOR UPDATE` 锁定集团；不存在 4042。
2. 比较 trim 后名称和备注；完全相同则幂等成功，不 UPDATE、不写审计、不推进时间。
3. 有变化才 UPDATE `name/remark/updated_at`，随后写一条只含变化字段的 `group_update` 审计；disabled 集团同样允许。
4. 无论是否有实际变化，都必须执行一次关联 `tenantCount` 统计以组装 §6.4 的完整响应。该统计是“响应组装统计”，不是“异常判定扫描”：不得据此拒绝正常 enabled 集团，不得自动处理脏数据，不修改任何关联行，也不与其他租户的残留联动。
5. 不改变集团编码和状态；集团行锁与关联统计均在同一事务内完成，返回值在事务内构造。

### 9.5 集团创建事务

集团创建不属于上述五条锁互斥路径，但同样使用单事务：INSERT enabled 集团 → 读取完整行 → INSERT `group_create` 审计 → 提交。唯一键冲突只映射 4091；审计失败回滚集团。新集团在该事务内不可能存在关联行，`tenantCount` 固定为 0 属真实值，不需要额外联查；该豁免只适用于新建路径，除此之外的完整集团对象响应都必须执行 §4.7 第 7 条的计数统计。

### 9.6 幂等、审计差异与操作时间

| 操作 | 实际变化 | 无实际变化 |
| --- | --- | --- |
| 集团编辑 | 更新名称/备注及时间，一条 `group_update` | 无 UPDATE、无审计、时间不变 |
| 集团启停 | 更新状态及时间，一条对应状态审计 | 无 UPDATE、无审计、时间不变 |
| 归属替换 | 仅增删差异，变化集团逐条审计，租户时间更新一次 | 不增删、无审计、租户与集团时间均不变 |
| 新建租户初始归属 | 一条既有创建审计 + 一条一对一快照 | 空集合同样创建租户并保存 `[]` 快照，不产生归属审计 |

表中“无实际变化”仅表示不写审计、不推进时间；集团编辑与集团启停的契约都返回完整集团对象，因此该列情形仍须按 §4.7 第 7 条在同一事务内取得真实 `tenantCount` 并写入响应，不得省略、不得返回 0 或缓存值。

同一次归属替换的审计顺序按集团 ID 升序，操作人来自认证主体。操作时间由数据库 UTC 时间产生；同一批差异使用同一个在事务内读取的 `UTC_TIMESTAMP(6)` 值，确保集合关联与时间一致。

### 9.7 死锁、锁等待与故障回滚

1. service 捕获 1213/1205 后必须抛给统一错误中间件映射 5000，由 `withTransaction` 回滚；不得转换成 409，不得自动重试。
2. 任一 INSERT/UPDATE/DELETE、审计或快照失败均整事务回滚；前端只能在未知错误提示下手动重试。
3. 对归属唯一键的意外 1062 映射 4094，并记录目标标识安全日志；禁止继续执行剩余差异。
4. 测试故障注入若发生在审计写入，必须同时断言业务行、关联行、更新时间和审计行均回滚；不能只检查响应码。
5. 不采用保存点实现部分成功，不在事务中调用 L2/L3/BPC，不发布事件，不做自动解绑或修复。

## 10. 安全、配置、日志与可靠性

### 10.1 安全复用

1. 既有会话、Cookie、Origin、helmet、限流、统一错误和生产 HTTPS 语义完全复用；所有新增写接口均纳入跨站拒绝矩阵。
2. zod 在后端重新校验所有输入，前端上限和必填校验只改善体验；严格防止未知键和原型污染。
3. SQL 全部参数化，排序白名单固定，LIKE 转义，LIMIT/OFFSET 使用绑定值；应用数据库账号只授予必要 DML，不授予 DDL。
4. 生产错误不暴露 SQL、堆栈、内部路径或认证信息；5000 使用 L1-SPEC-001 的稳定通用提示。
5. 审计 repository 不提供 UPDATE/DELETE，路由不注册审计查询、集团删除、关联单条删除或批量解绑端点。

### 10.2 配置与依赖

**应用环境变量：无新增。** 不修改 `.env`、`.env.example`、`env.js` 的既有生产配置，不增加集团上限、锁顺序、语言或主题版本配置项。上限 3 是代码常量，不是环境配置。

`RUN_DB_TESTS=1` 仅为测试进程的显式运行门禁，与既有 `TEST_DB_*` 一样不属于应用配置；不得写入真实 `.env`，不得被生产 `config/env.js` 读取。

后端无新增第三方依赖。前端只新增 `vue-i18n`，主题版本不变，生产 sourcemap 继续关闭。

### 10.3 日志与可靠性

1. pino 日志只记录请求关联 ID、操作类型、目标租户/集团 ID、结果码和异常类型；归属集合如必须记录，只允许 ID 字符串数组。
2. 禁止记录请求体全文、名称/备注审计全文、Cookie、会话凭据、密码、连接串；4094 使用 warn，5000 使用 error。
3. 只读异常告警有界去重；不得因一页 100 行产生等量放大日志。
4. 列表查询次数固定，不随页大小增长；所有事务短小，无外部网络调用。
5. 迁移上线前备份并在独立 MySQL 8.0.16+ 验证 up/down；保留 001/002 校验值以证明未改历史。

## 11. 前端实现要点

### 11.1 路由、菜单与回跳

| 路由 | 名称 | 页面 | 访问规则 |
| --- | --- | --- | --- |
| `/groups` | `group-list` | `GroupListView` | 平台管理员会话 |
| `/groups/:id` | `group-detail` | `GroupDetailView` | 平台管理员会话 |

1. 两个路由均懒加载并置于既有受保护 `AdminLayout` 下；部署 base 由 Vite/Vue Router 统一处理，业务路径不写 `/platform`。
2. 一级菜单“集团管理”排在“租户管理”之后，直接到 `/groups`，无二级菜单；不增加其他菜单。
3. 根路径和登录默认落点仍 `/tenants`；未注册路径行为不变。
4. 回跳白名单追加两个路由名称，保留 fullPath 中的合法集团筛选/分页查询；继续拒绝绝对 URL、`//host`、反斜杠、控制字符、登录页和未知路由。
5. 4010 清理内存会话并跳转登录，成功后可回到原集团页面；4030 清空当前敏感页面数据并显示无权限，不保留已渲染集团或租户数据。

### 11.2 页面与组件职责

**GroupListView**：关键字、状态、分页、新建入口；表格为 ID、编码、名称、状态、所属租户数量、创建/更新时间；不展示备注、不提供数量排序或“未归属集团”筛选。

**GroupDetailView**：完整集团信息、编辑、启停、只读旗下租户清单。清单支持 `all/enabled/disabled` 和分页；条目可跳租户详情，清单工具区可跳 ` /tenants?group=<id>`（实际导航无空格）。不提供解绑或批量操作。

**GroupFormDialog**：新建和编辑共用纯展示表单；新建含编码，编辑只读展示编码且提交 body 不带编码；保留输入、字段错误定位和提交 loading。

**TenantGroupMembershipDrawer**：租户列表行和租户详情共用同一组件与语义，不整页跳转；纯 UI 部分通过 props 接收租户、当前选择、可选集团、加载状态，通过事件请求选项和提交完整集合。

**TenantListView / TenantDetailView**：保留既有中文整体页面，不做全量 i18n；新增数量列、集团筛选和集团清单。新建租户对话框增加可选初始集团选择，复用启用集团远程搜索能力；既有字段行为不变。

数量列渲染规则（`groupCount`，实现条款，不由测试映射倒推）：`groupCount = 0` 显示固定文案“未归属”（i18n 键 `tenant.list.groupCountUnassigned`）；`groupCount >= 1` 显示真实数字本身；不得把 0 渲染为空、`0` 或“0 个”。该列不排序、不按数值筛选、不参与关键字匹配；除该列文案与 §11.5 的“筛选无匹配”空态外，既有租户页面其余文案保持现状。

### 11.3 归属抽屉交互

1. 打开时以当前租户详情 `groups` 初始化选择，展示当前已选集合；可选集团请求固定 `status=enabled`，支持关键字远程搜索和分页，已选但不在当前选项页的集团不得被丢弃。
2. 选择数达到上限时提示“最多 3 个”；试图选择第 4 个时禁止提交并提示，不静默截断。前端校验不替代服务端校验。
3. 提交载荷始终为完整 `groupIds`，不是单条 attach/detach；允许提交空集合。
4. 提交期间 loading 并禁用关闭、重复提交和选项修改；成功后关闭抽屉并刷新对应列表行、详情和相关集团计数。
5. 400 定位到集团选择；4092 提示目标集团已停用、需刷新选项后重试；4094 固定提示“数据异常，请联系管理员”；4041 提示租户已不存在；4042 提示集团不存在。
6. 任何失败均保持抽屉打开并保留用户本次已选集合，不回滚到打开时快照，不自动重试。只有网络/未知错误提示可重试；4094 不提示可重试。
7. 抽屉不提供租户编码、名称、备注或状态编辑输入。

### 11.4 状态处理矩阵

| 状态 | 适用位置 | 呈现与副作用约束 |
| --- | --- | --- |
| 加载中 | 集团列表、详情、旗下清单、抽屉 | 显示加载态；禁止重复请求和提交 |
| 空结果 | 集团列表、租户列表、旗下清单、抽屉选项 | 按 §11.5 显示可区分空态，不当作系统错误 |
| 字段错误 4000 | 新建/编辑集团、初始集团选择、抽屉 | 定位字段，保留输入，不关闭表单/抽屉 |
| 编码冲突 4091 | 新建集团表单 | 提示编码已存在，保留原输入，不自动改名 |
| 集团已停用 4092 | 初始集团选择、归属抽屉 | 提示刷新启用集团选项后重试，保留已选集合 |
| 集团仍有租户 4093 | 集团详情停用 | 显示稳定文案，停留当前页，集团状态展示不变 |
| 数据异常 4094 | 归属抽屉、集团启停 | 固定“数据异常，请联系管理员”，保留内容，不自动重试、不提示可重试；不出现在租户启停 |
| 无权限 4010/4030 | 全部新增页面与抽屉 | 4010 走安全回跳；4030 提示无权限且不渲染业务数据 |
| 网络异常 | 全部新增页面与抽屉 | 提示可重试，保留输入和已选集合 |
| 未知错误含 5000 | 全部新增页面与抽屉 | 通用可重试提示，不展示原始错误、SQL、堆栈或路径；不自动重试 |

测试和实现均按“适用位置”注入，不要求只读集团列表产生编码冲突，也不要求集团详情产生抽屉专属错误。

### 11.5 空态与停用确认

1. “有效筛选”统一按 §6.1、§7.1 的定义判定，即 `keyword` 去除首尾空白后非空、`status` 非 `all`、`group` 非 `all` 三者任一成立；纯空白关键字与未传等价，不得被前端当作有效筛选。
2. 集团列表：无任何有效筛选且 `total=0` 显示“暂无集团”（`group.list.emptyNoData`）；存在任一有效筛选且 `total=0` 显示“没有符合筛选条件的集团”（`group.list.emptyNoMatch`）。两种文案与两个键均不得相同或互相复用；输入纯空格时必须落到“暂无集团”。
3. 租户列表：无任何有效筛选且 `total=0` 沿用 L1-SPEC-001 既有空态文案，不新增键；存在任一有效筛选（含 `group=unassigned`、指定集团、非 `all` 状态、trim 后非空关键字）且 `total=0` 显示“没有符合筛选条件的租户”（`tenant.list.emptyNoMatch`）。两类文案不得共用。
4. 旗下清单同时读取集团详情 `tenantCount` 和清单 `total`：`tenantCount=0` 显示“该集团当前无归属租户”（`group.tenants.emptyNoData`）；`tenantCount>0` 且状态筛选后 `total=0` 显示“当前筛选条件下无匹配租户”（`group.tenants.emptyNoMatch`）。两者不得共用文案。
5. 翻页、状态切换或归属调整后同步刷新集团详情和清单，避免空态依据使用过期计数。
6. 停用按钮在 `tenantCount>0` 时仍可见可点击，不隐藏、不禁用。确认对话框展示集团详情返回的真实数量，不以当前清单页条数代替；该数值必须与集团列表该行的所属租户数量、集团详情 `tenantCount` 三者相等（同源统计，见 §4.7 第 7 条）。
7. 数量为 0 允许提交；大于 0 仍可提交并由服务端返回 4093，页面不得预先伪造停用成功。

### 11.6 i18n 键位组织

资源采用命名空间：

```text
group.nav
group.list.*
group.detail.*
group.form.*
group.status.*
group.tenants.*
group.membership.*
group.validation.*
group.errors.*
tenant.list.*          # 本期仅 tenant.list.groupCountUnassigned 与 tenant.list.emptyNoMatch 两个键
```

1. `zh-CN` 提供全部真实文案；`zh-TW`、`en-US` 必须与 `zh-CN` 键集合完全相同，并填入与 `zh-CN` 相同的占位文案。
2. 默认语言固定 `zh-CN`，fallback 也为 `zh-CN`；不提供语言切换入口。缺失键回退只是兜底，不得以“可回退”为由缺少 `zh-TW`/`en-US` 键。
3. 新增集团页面、旗下清单、集团表单、归属抽屉及初始集团选择中的按钮、空态、提示和校验均通过 `$t/t` 或资源函数取值，不在模板或脚本写死中文。
4. `i18n/errors.ts` 按业务码和字段名选择资源键；新增界面不直接依赖服务端中文 message 作为首选文案。`http.ts` 的文案仅是兼容 L1-SPEC-001 的最后兜底。
5. 既有租户列表和详情其他文案保持现状；本期新增的集团相关局部组件仍必须使用 i18n。既有页面整体 i18n 化仅为同步登记，不是 AC 验收前提。租户列表只新增两个受控键：`tenant.list.groupCountUnassigned`（`groupCount=0` 的“未归属”，见 §11.2）与 `tenant.list.emptyNoMatch`（存在有效筛选但无结果，见 §11.5）。
6. 测试以键集合差集验证三语完全一致；另在测试副本临时移除一个键验证 fallback，不修改正式资源来“实现”回退。

### 11.7 主题与可访问性

1. 继续从 `@happy5333/suite-theme` 唯一入口消费颜色、字号、间距、圆角、阴影和布局尺寸；禁止复制公共变量或引入新主题版本。
2. 组件局部样式只处理布局，使用 `scoped` 和主题 CSS 变量；生产 sourcemap 保持关闭。
3. 抽屉、对话框、表格、筛选和分页使用 Element Plus 可访问组件，支持键盘焦点、Esc/关闭语义、表单 label 和屏幕阅读器提示；loading 不得造成焦点丢失。

## 12. 测试设计与 AC 追踪

### 12.1 测试层级与运行约定

1. 后端单元/API 测试使用 Node test runner + Supertest 和 fake repository，不访问真实数据库；前端使用 Vitest + Vue Test Utils + jsdom。
2. 真实迁移、唯一约束、当前读和并发测试使用独立 MySQL 8.0.16+ 测试库，顺序执行 001、002、003 up；测试结束执行 003、002、001 down，绝不连接开发或生产库。
3. 真实数据库用例仅在 `RUN_DB_TESTS=1` 时运行；未设置时明确标记 skipped，不得在发布验收中以 skip 冒充通过。PowerShell 约定：

   ```powershell
   $env:RUN_DB_TESTS = '1'
   npm run test:integration
   ```

4. 测试连接使用既有 `TEST_DB_*` 注入或受控 Docker runner，不读取真实 `.env`。发布验收必须保留实际执行日志，证明数据库用例未跳过。
5. 并发集成测试不得放进普通单元测试集；每个用例独立清理数据，使用确定性 barrier 和最终状态断言，不以任意 sleep 或“多次运行没失败”替代正确性证明。

### 12.2 可控调度与延迟注入

1. service 接受可选内部 `operationHooks`，生产为空操作；hook 不读取环境变量、不注册路由、不影响生产时序。
2. AC-21 计数可见性使用 `afterDisablePrecheckBeforeGroupLock`：测试等待停用事务进入 hook 后，再运行并提交另一租户的归属新增，最后释放停用事务 barrier。延迟点只属于停用事务，措辞和实现均不得误放到归属新增路径。
3. 跨租户锁顺序测试在两个不同租户行上并发，hook 记录集团锁请求次序并用 barrier 控制双方同时进入集团锁阶段；输入顺序相反，但断言实际锁请求均按集团 ID 升序。禁止用同一租户构造该用例。
4. 集团启用×归属写入使用 hook 控制集团锁获得顺序，覆盖启用先、归属先和真正竞争三种情形；终态均断言不存在 disabled 集团有归属。
5. 锁等待超时用独立测试连接显式持锁，并将被测事务锁等待超时调小；死锁 1213 的映射和回滚可通过受控 repository 故障注入验证，不能为制造死锁而让生产代码逆序加锁。
6. 所有 hook 和手工事务编排只存在于测试装配，失败时必须在 `finally` 释放 barrier、回滚手工事务并释放连接，避免测试互相阻塞。

### 12.3 故障注入与审计回滚

1. 分别包装集团审计、归属审计和创建快照 repository，在第 1 条及多条差异中的中间条抛错，验证整事务回滚。
2. 集团创建、编辑、启用、停用、新建租户初始归属、整体替换均覆盖“业务写成功但审计失败”；同时检查业务表、关联表、审计表和 `updated_at`。
3. 审计断言直接读取测试库或受控 repository，验证操作人来自认证管理员、动作枚举、前后值、规范化集合、UTC 时间及只追加接口边界。
4. 初始归属断言：一条既有 create 审计对应一条快照，快照数组为数值升序字符串；归属审计为 0 条。空集合也有快照 `[]`。
5. 1213/1205 断言响应 5000、无自动重试调用、无部分数据；4094 断言为业务前置拒绝而非 500，并有一条有界告警。

### 12.4 AC-01～AC-24 逐条映射

| AC | 测试用例与关键断言 |
| --- | --- |
| AC-01 新建集团 | 201、完整字段、trim、enabled、tenantCount=0、一条 `group_create` 及认证操作人；显式 status 4000且零副作用 |
| AC-02 编码并发唯一 | 两个真实并发同编码请求恰一个 201、一个 4091；库中一个集团、一条创建审计，失败者无快照/审计 |
| AC-03 编码不可修改 | 编辑携带 code/status 均 4000；所有成功响应编码不变；两个同名集团可按不同编码创建与检索 |
| AC-04 名称备注校验 | 空、100/500 边界、超长、trim、缺省空串；失败不更新数据、不推进时间、不审计 |
| AC-05 集团列表 | 默认/自定义/非法/越界分页、真实 total、OR/AND、大小写、三种通配符字面量、状态三态、稳定排序；含 tenantCount、不含 remark、无未归属集团筛选或数量排序 |
| AC-06 详情与旗下清单 | 详情/4042/disabled 可读；清单字段、排序、分页、状态三态、非法值含空串 4000；all 与未传完全一致，enabled+disabled 数量等于 all；all total=tenantCount；前端无解绑入口 |
| AC-07 编辑与幂等 | 名称/备注单独及同时修改，一条审计只含变化字段前后值；相同提交零 UPDATE/审计/时间变化；body 操作人无效；disabled 可编辑；对已有 2 个归属租户的 enabled 集团，编辑成功与相同提交幂等成功的响应都必须携带 `tenantCount=2`（等于集团列表该行数量），缺失、为 0 或取缓存值均判失败 |
| AC-08 启停幂等 | 空集团双向转换、时间、操作人和状态审计；重复状态幂等；并发同目标只有实际转换写审计；启用不受数量限制；路由与 UI 均无删除；enabled→enabled 且集团仍有归属时返回 200、真实 `tenantCount`、无 4094、无 UPDATE 与审计 |
| AC-09 停用前置 | 全 enabled 租户和全 disabled 租户两种均 4093且零副作用；手动清空后停用成功且只写一条审计，无自动解绑/级联；停用后清单 total=0 |
| AC-10 多归属与上限 | 依次归属 1/2/3 个，各产生一条添加审计并推进租户时间；第 4 个目标 4000且不截断、不部分写；响应无主集团/优先级字段 |
| AC-11 整体替换 | {A,B}→{B,C} 仅删 A 增 C，B 无审计；相同集合幂等；空集合逐条移除；仅增、仅删、全换、全清的条数均等于真实差异，集团时间不变 |
| AC-12 集合校验 | 重复 4000不去重、停用 4092、不存在 4042；合法元素与非法元素混排仍整体零写入、零时间变化、零审计 |
| AC-13 列表数量与筛选 | groupCount 仅数量、0 显示“未归属”、3 显示 3；all/指定/unassigned 与 keyword/status AND；缺省兼容；正常 disabled 筛选为空，直接构造残留后真实返回并告警，详情含 disabled 项 |
| AC-14 归属审计 | 校验 add/remove 固定动作、前后单值、完整前后集合数值升序、同批一致；不计入既有状态审计，租户状态不变，操作人取服务端 |
| AC-15 并发替换 | 同一租户不同目标集合按锁顺序串行，最终等于最后提交集合且审计逐次匹配；新增×停用不得双成功；多集团构造无 1213，具体顺序证据复用 AC-21 |
| AC-16 审计回滚 | 对集团创建、编辑、启停、归属替换逐点故障注入；多条审计中途失败亦无部分关联、时间或孤立审计；无 UPDATE/DELETE 审计能力 |
| AC-17 权限与异常 | 对全部新增及扩展接口执行无 Cookie、过期、撤销、退出 4010矩阵，非管理员 4030且零写入；写接口非法 Origin 4031；所有约定 400/404/409/500 码及无 SQL/堆栈/路径泄露 |
| AC-18 初始归属 | 0/1/3 个创建成功，详情集合一致；每个创建只有一条旧 create 审计和一条快照，归属审计始终 0；超限/重复/不存在/停用分别 400/400/4042/4092且租户完全不存在；与停用竞争时按锁内状态裁决 |
| AC-19 载体与迁移 | 001/002 校验值不变；003 up/down 真实通过，五表全字段 COMMENT、utf8mb4、InnoDB、DATETIME(6)、FK RESTRICT；旧表结构/动作不变，down 无新表残留 |
| AC-20 上限与唯一分工 | 相同集合幂等；两个不同三元集合并发最终无第 4 项；直接重复 `(tenant_id,group_id)` 被唯一键拒绝；直接插入第 4 条被允许且所有只读端真实返回；目标 4 项 4000，收敛到 ≤3 成功并写真实差异 |
| AC-21 锁顺序失败语义 | T1/T2 跨租户相反输入、实际集团锁均升序且双方成功无 1213；加入停用后仅合法胜负，1205/1213 为 5000且无自动重试/部分写；独立当前读用例按 §12.2 在停用预检后暂停、先提交归属，最终停用 4093而非错误成功 |
| AC-22 启用×归属 | 顺序覆盖启用后归属成功、disabled 时归属 4092后启用成功、竞争时按锁内状态决定；启用不因数量失败，终态无 disabled 集团有归属 |
| AC-23 前端契约 | 两路由、认证回跳、菜单顺序、默认 `/tenants`、非法回跳拒绝；两入口同抽屉、完整集合、上限和 loading；详情两个跳转且无解绑；三语键集合/占位文案/单独缺键兜底；无语言切换和公共变量副本 |
| AC-24 页面状态 | 按 §11.4 的适用位置注入十类状态；4094 专属文案且不可重试，401/403、字段保留、未知错误脱敏；集团列表、租户列表与旗下清单按 §11.5 选择空态，纯空白关键字落到“无数据”态，两类文案与 i18n 键互不相同；数量一致性断言：集团列表该行所属租户数量 = 集团详情 `tenantCount` = 停用确认弹窗展示数量，且在归属增删后的同一次刷新内三者同步更新并仍相等；`tenantCount>0` 时停用确认仍可点击并收到 4093 |

AC-01～AC-24 均有独立断言映射，无跳号、无仅以页面截图代替的并发或事务验收。

### 12.5 必要测试文件

```text
server/tests/group-create.test.js
server/tests/group-list.test.js
server/tests/group-detail.test.js
server/tests/group-update.test.js
server/tests/group-status.test.js
server/tests/group-tenants.test.js
server/tests/group-security.test.js
server/tests/tenant-membership.test.js
server/tests/tenant-membership-audit.test.js
server/tests/tenant-create-groups.test.js
server/tests/tenant-list-groups.test.js
server/tests/migrations.test.js                 # 修改，增加 003 与历史不变断言
server/tests/integration/group-mysql.test.js
server/tests/integration/group-concurrency.test.js

client/tests/GroupListView.spec.ts
client/tests/GroupDetailView.spec.ts
client/tests/GroupFormDialog.spec.ts
client/tests/TenantGroupMembershipDrawer.spec.ts
client/tests/group-states.spec.ts
client/tests/group-i18n.spec.ts
client/tests/auth-router.spec.ts                # 修改，增加集团路由
client/tests/redirect.spec.ts                   # 修改，增加集团白名单
client/tests/TenantListView.spec.ts             # 修改，增加集团列/筛选/入口
client/tests/TenantDetailView.spec.ts           # 修改，增加集团清单/入口
client/tests/theme.spec.ts                      # 修改，增加集团页面单一主题源断言
```

## 13. 完成门槛

只有同时满足以下条件，L1-SPEC-002 对应实现才可标记完成：

1. 本规格评审通过，实现与数据模型、接口、业务码、锁顺序和审计契约一致；
2. 无跨层 SQL、反向依赖、循环依赖、业务组件直接请求或第二处上限字面量；
3. 001/002 未改，003 up/down 在独立 MySQL 8.0.16+ 通过，旧表结构与新表回滚残留检查通过；
4. 后端、前端测试通过且 `RUN_DB_TESTS=1` 的真实数据库与并发用例有实际执行证据，AC-01～AC-24 全部可追踪；
5. AC-21 的三个子构造分别证明升序加锁、失败回滚和锁内计数可见性，不得互相替代；
6. 前端 `test`、`type-check`、`build` 通过，生产 sourcemap 关闭，三语键集合一致且主题无本地公共变量副本；
7. 无真实密钥、`.env` 改动、调试钩子暴露、禁区文件手工改动或依赖锁文件手编；
8. 实现评审写入 `docs/reviews/`，P0/P1 全部闭环。

## 14. 非目标、已知局限与后续扩展

### 14.1 非目标

1. 集团物理/逻辑删除、集团树、主集团、优先级、超过 3 的配置化能力；
2. 集团成员、集团管理员、RBAC、菜单/字段权限和集团级数据权限；
3. 集团产品授权、套餐、订阅、计费、用量统计；
4. 停用后的下游事件、授权撤销、访问阻断、自动解绑、强制迁移或级联；
5. 批量导入导出、批量归属、自定义字段、租户编码/名称/备注编辑；
6. 独立审计查询页面、审计 UPDATE/DELETE、跨库查询或跨库外键；
7. 既有租户页面整体 i18n 化、语言切换入口和主题升级。

### 14.2 已知局限

1. 存储层不强制每租户最多 3 行；受控直接 SQL 可制造第 4 条归属。唯一合法业务写入口必须走应用层共享常量与锁内校验，只读端必须暴露真实异常而不是掩盖。
2. MySQL DDL 会隐式提交，003 的“可回滚”指提供经测试的反向 down 脚本，不表示多条 DDL 可由 InnoDB 事务原子回滚；迁移必须在维护窗口和备份后执行。
3. 历史创建审计没有初始集团快照，不能据缺失快照推断其创建时集合为空；新创建数据才具有完整快照。
4. 页码 OFFSET 在深分页下可能有性能成本，本期为兼容 L1-SPEC-001 保留；达到实际规模阈值后应另立需求评估游标分页。

### 14.3 后续扩展边界

未来 RBAC、集团层级、主集团、授权计费、下游事件、游标分页或审计查询均须通过新需求/规格演进。不得提前增加冗余主集团字段、事件表、跨库访问、通用权限框架或数据库触发器。若未来引入数据库归属写入的其他合法通道，必须重新评审上限单一来源和并发不变量。

## 15. 变更记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| 0.1 | 2026-12-20 | 基于 L1-REQ-002 v0.6 与 L1-REVIEW-011 编写初始技术规格：确定 003 五表追加迁移、集团及租户接口扩展、独立审计与创建快照、五条写路径锁顺序和当前读、前端/i18n 契约及 AC-01～AC-24 测试映射 |
| 0.2 | 2026-12-20 | 闭环 L1-REVIEW-012：P1-01 修正 §9.4 集团编辑与 enabled 幂等启用必须保留一次计数联查以返回真实 `tenantCount`，并在 §3.2、§4.7、§6.2、§6.4、§6.5、§9.1、§9.5 同步口径；P2-01 在 §11.5、§12.4 补三方数量一致断言；P2-02 将 `groupCount=0` 显示“未归属”写入 §11.2 实现条款；P2-03 在 §6.1、§7.1、§11.5 统一定义有效筛选条件与两类空态 |

本规格评审通过前不得开始实现。
