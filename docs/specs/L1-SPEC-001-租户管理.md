# L1-SPEC-001 最小平台认证与租户管理技术规格

| 项目 | 内容 |
| --- | --- |
| 规格编号 | L1-SPEC-001 |
| 所属系统 | L1_PLATFORM |
| 对应需求 | L1-REQ-001 v0.3（已评审通过） |
| 需求评审 | L1-REVIEW-002（通过） |
| 规格评审 | L1-REVIEW-003（v0.1 不通过）；L1-REVIEW-004（v0.2 通过） |
| 规格版本 | 0.2 |
| 文档状态 | 已评审通过 |
| 编写日期 | 2026-12-20 |
| 主题基线 | `@happy5333/suite-theme` `v0.1.0` |

## 1. 目标与范围

本规格将 L1-REQ-001 v0.3 转化为可实施、可测试的技术契约，覆盖：

1. 首个平台管理员本机一次性初始化；
2. 管理员登录、当前会话查询、退出及服务端鉴权；
3. 登录双维度限流、会话双超时、Cookie 与 CSRF 防护；
4. 租户列表、新建、详情、启停及审计；
5. L1 独立登录页、受保护页面和统一主题接入。

不包含管理员管理页面、角色权限体系、SSO、租户编辑或删除、产品授权、下游事件和跨库访问。本规格评审通过前不得开始实现。

## 2. 技术决策

| 决策项 | 方案 | 理由 |
| --- | --- | --- |
| 后端 | 现有 Node.js 22 + Express + zod | 延续当前工程与工作区规范 |
| 数据库 | 独立 MySQL 8.0.16 或更高版本，`mysql2/promise` 连接池 | 支持事务、唯一约束、行锁、强制执行 CHECK 及多实例共享状态 |
| 密码 | Argon2id，独立 16 字节盐，32 字节哈希 | 满足单向哈希和抗破解要求 |
| 会话 | 高熵随机凭据 + 服务端可撤销会话，不使用 JWT | 直接满足退出撤销、空闲超时和绝对超时 |
| 会话存储 | L1 MySQL；数据库只保存凭据的 HMAC-SHA256 摘要 | 多实例可共享，数据库泄露时不直接暴露原始凭据 |
| CSRF | 所有 `/api` 写请求执行严格同源 `Origin` 校验 | 配合 `SameSite=Strict`，无需额外 CSRF Token 端点 |
| 登录限流 | MySQL 固定窗口计数，账号 + IP 与 IP 双维度 | 避免单实例内存状态和多实例绕过 |
| 前端 | 现有 Vue 3 + TypeScript + Pinia + Vue Router + Axios + Element Plus | 延续当前工程 |
| 主题 | Git 标签固定依赖 `@happy5333/suite-theme#v0.1.0` | 消除公共主题变量副本，版本可追溯 |
| 时间 | 数据库连接统一 UTC；API 输出 ISO 8601 UTC 字符串 | 避免部署时区差异 |

明确不采用：明文或 bcrypt 截断密码、纯前端退出、localStorage 会话、运行时远程主题、跨系统 Cookie/Token、跨库 JOIN 或外键。

## 3. 工程与分层约束

依赖方向固定为：

```text
routes → controllers → services → repositories
                         ↓
                    models / utils
middlewares 可调用 services 提供的认证结果，不得直接访问 repositories
```

所有 SQL 仅出现在 `repositories/` 和迁移脚本。controllers 不写业务规则，services 不处理 HTTP，repositories 不返回面向用户的错误文案。

### 3.1 后端规划文件

```text
server/src/
├── cli/init-admin.js
├── cli/cleanup-auth.js
├── config/env.js
├── config/database.js
├── routes/auth.routes.js
├── routes/tenant.routes.js
├── controllers/auth.controller.js
├── controllers/tenant.controller.js
├── services/admin-bootstrap.service.js
├── services/auth.service.js
├── services/auth-cleanup.service.js
├── services/tenant.service.js
├── repositories/admin.repository.js
├── repositories/session.repository.js
├── repositories/login-throttle.repository.js
├── repositories/tenant.repository.js
├── repositories/tenant-audit.repository.js
├── middlewares/validate.js
├── middlewares/require-origin.js
├── middlewares/require-auth.js
├── middlewares/error-handler.js
├── schemas/auth.schema.js
├── schemas/tenant.schema.js
├── models/tenant.js
├── utils/app-error.js
├── utils/crypto.js
└── utils/logger.js
```

`config/database.js` 提供连接池及通用 `withTransaction()`，不包含业务 SQL。服务层通过该事务边界把同一连接的 repository 调用组合为一个原子操作。

### 3.2 前端规划文件

```text
client/src/
├── api/auth.ts
├── api/tenants.ts
├── api/http.ts
├── layouts/AdminLayout.vue
├── router/index.ts
├── stores/auth.ts
├── types/auth.ts
├── types/tenant.ts
├── utils/redirect.ts
├── views/LoginView.vue
├── views/TenantListView.vue
├── views/TenantDetailView.vue
└── main.ts
```

现有 `HomeView.vue` 不再作为业务首页；根路由重定向到 `/tenants`。

### 3.3 依赖调整

后端新增：

- `mysql2`：连接池和参数化查询；
- `argon2`：Argon2id 哈希与校验；
- `ipaddr.js`：合法 IP 解析及 IPv4/IPv6 规范化，禁止自写 IP 解析器。

会话 Cookie 由后端使用 Node 标准能力解析和序列化，不新增 Cookie 依赖。前端新增：

```json
{
  "@happy5333/suite-theme": "git+ssh://git@github.com/happy5333/suite-theme.git#v0.1.0"
}
```

服务端 `package.json` 增加 `"admin:init": "node src/cli/init-admin.js"` 和 `"auth:cleanup": "node src/cli/cleanup-auth.js"`。远程主题仓库和标签可访问是实施前置条件。锁文件只能由 npm 安装命令更新。

## 4. 配置与环境变量

仅 `server/src/config/env.js` 读取 `process.env`，启动和 CLI 均通过 zod 校验，失败立即退出。

| 变量 | 必填 | 默认/示例 | 规则 |
| --- | --- | --- | --- |
| `NODE_ENV` | 否 | `development` | `development/test/production` |
| `PORT` | 否 | `3101` | 1～65535 |
| `LOG_LEVEL` | 否 | `info` | 沿用现有枚举 |
| `TRUST_PROXY_HOPS` | 否 | `0` | 0～10；仅在真实受信代理拓扑下调整 |
| `APP_ORIGIN` | 是 | 开发示例 `http://localhost:5181` | 单一绝对 Origin；生产必须为 HTTPS，不允许路径、查询或通配符 |
| `DB_HOST` | 是 | 无 | 数据库主机 |
| `DB_PORT` | 否 | `3306` | 1～65535 |
| `DB_USER` | 是 | 无 | 非 root 最小权限账号 |
| `DB_PASSWORD` | 是 | 无 | 仅安全注入，不写真实值到示例文件 |
| `DB_NAME` | 是 | 无 | L1 独立数据库名 |
| `SESSION_SECRET` | 是 | 无 | 至少 32 字节的随机 UTF-8 密钥，用于会话摘要 HMAC |

数据库连接固定：`connectionLimit: 10`、`waitForConnections: true`、`connectTimeout: 5000`、`multipleStatements: false`、连接时区 `+00:00`。启用 `supportBigNumbers` 和 `bigNumberStrings`，BIGINT 标识在领域对象与 API 中统一序列化为十进制字符串。

生产 Cookie 的 `Secure` 由 `NODE_ENV=production` 强制得出，不提供关闭开关。`.env.example` 只记录非敏感示例和空白占位，不得包含真实密码或密钥。

## 5. 数据模型与迁移

新增首个可回滚迁移：

```text
server/migrations/001_auth_and_tenants.up.sql
server/migrations/001_auth_and_tenants.down.sql
```

应用启动不自动执行 DDL；由受控迁移流程执行。回滚顺序与创建顺序相反。所有表使用 `utf8mb4` / `utf8mb4_general_ci`，InnoDB，字段必须有业务 COMMENT。下列 `created_at`、`updated_at` 均为 `DATETIME(6)`，分别默认 `CURRENT_TIMESTAMP(6)` 和 `CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)`。

### 5.1 `platform_admins`

| 列 | 类型 | 约束与含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED | 主键，AUTO_INCREMENT |
| `account` | VARCHAR(64) | 非空，规范化管理员账号，`uk_platform_admins_account` 唯一 |
| `password_hash` | VARCHAR(255) | 非空，Argon2id 完整编码哈希 |
| `created_at` | DATETIME(6) | 创建时间 |
| `updated_at` | DATETIME(6) | 最后更新时间 |

不增加角色、状态、邮箱或资料字段；本期唯一可登录主体即平台管理员。

### 5.2 `auth_sessions`

| 列 | 类型 | 约束与含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED | 主键，AUTO_INCREMENT |
| `admin_id` | BIGINT UNSIGNED | 非空，关联 `platform_admins.id`，`ON DELETE RESTRICT` |
| `token_hash` | CHAR(64) | 非空，原始会话凭据的 HMAC-SHA256 十六进制摘要，唯一 |
| `last_seen_at` | DATETIME(6) | 非空，最近一次通过认证的时间，用于 30 分钟空闲判断 |
| `absolute_expires_at` | DATETIME(6) | 非空，登录时间 + 8 小时，不随活动延长 |
| `revoked_at` | DATETIME(6) | 可空，服务端撤销时间 |
| `created_at` | DATETIME(6) | 登录时间 |
| `updated_at` | DATETIME(6) | 最后更新时间 |

索引：`uk_auth_sessions_token_hash(token_hash)`、`idx_auth_sessions_admin_id(admin_id)`、`idx_auth_sessions_expiry(absolute_expires_at, last_seen_at)`。

### 5.3 `auth_login_throttles`

| 列 | 类型 | 约束与含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED | 主键，AUTO_INCREMENT |
| `scope_type` | VARCHAR(16) | 非空，仅 `account_ip` 或 `ip` |
| `scope_key` | VARCHAR(160) | 非空，规范化账号与 IP 或独立 IP 的限定键 |
| `failure_count` | INT UNSIGNED | 非空，默认 0，当前固定窗口失败次数 |
| `window_started_at` | DATETIME(6) | 非空，当前 5 分钟窗口起点 |
| `created_at` | DATETIME(6) | 创建时间 |
| `updated_at` | DATETIME(6) | 最后更新时间 |

约束：`uk_auth_login_throttles_scope(scope_type, scope_key)`；`scope_key` 格式分别为 `account-ip:<account>|<ip>` 和 `ip:<ip>`。另建 `idx_auth_login_throttles_window(window_started_at)` 支持过期清理。该表不保存密码、密码哈希或会话凭据。

### 5.4 `tenants`

| 列 | 类型 | 约束与含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED | 主键，AUTO_INCREMENT，内部不可变标识 |
| `code` | VARCHAR(32) | 非空，租户编码，`uk_tenants_code` 唯一 |
| `name` | VARCHAR(100) | 非空，已 trim 的显示名称 |
| `status` | VARCHAR(16) | 非空，默认 `enabled`，CHECK 仅允许 `enabled/disabled` |
| `remark` | VARCHAR(500) | 非空，默认空字符串 |
| `created_at` | DATETIME(6) | 创建时间 |
| `updated_at` | DATETIME(6) | 最后实际业务变更时间 |

索引：`uk_tenants_code(code)`、`idx_tenants_created_id(created_at, id)`、`idx_tenants_status_created_id(status, created_at, id)`。

### 5.5 `tenant_audit_logs`

| 列 | 类型 | 约束与含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED | 主键，AUTO_INCREMENT |
| `tenant_id` | BIGINT UNSIGNED | 非空，关联 `tenants.id`，`ON DELETE RESTRICT` |
| `actor_admin_id` | BIGINT UNSIGNED | 非空，关联 `platform_admins.id`，`ON DELETE RESTRICT` |
| `action` | VARCHAR(16) | 非空，仅 `create/enable/disable` |
| `before_status` | VARCHAR(16) | 创建时 NULL，其余为变更前状态 |
| `after_status` | VARCHAR(16) | 非空，变更后状态 |
| `created_at` | DATETIME(6) | 服务端操作时间 |
| `updated_at` | DATETIME(6) | 仅为统一表结构保留，业务永不更新 |

索引：`idx_tenant_audit_logs_tenant_id(tenant_id, id)`、`idx_tenant_audit_logs_actor(actor_admin_id, id)`。CHECK 约束保证创建审计为 `before_status IS NULL AND after_status='enabled'`，启停审计前后状态合法且不同。

### 5.6 领域对象映射

数据库 snake_case 仅在 repository 内转换为 API camelCase：

```json
{
  "id": "1",
  "code": "acme",
  "name": "ACME",
  "status": "enabled",
  "remark": "",
  "createdAt": "2026-12-20T08:00:00.000Z",
  "updatedAt": "2026-12-20T08:00:00.000Z"
}
```

列表项省略 `remark`。审计创建时间映射为需求中的操作时间。任何领域对象均不包含 `password_hash` 或 `token_hash`。

## 6. 接口通用契约

### 6.1 响应与业务码

成功：`{ "code": 0, "message": "ok", "data": ... }`。失败：`{ "code": 非0, "message": "稳定提示", "data": null 或字段错误 }`。

| HTTP | code | 场景 | message |
| --- | --- | --- | --- |
| 400 | 4000 | JSON、字段或分页校验失败 | `请求参数错误` |
| 401 | 4010 | 未认证、会话过期、撤销或退出 | `请先登录` |
| 401 | 4011 | 登录凭据错误 | `账号或密码错误` |
| 403 | 4030 | 已认证但非平台管理员 | `无权访问` |
| 403 | 4031 | Origin 缺失或不匹配 | `请求来源不合法` |
| 404 | 4040 | 接口不存在，沿用现有约定 | `接口不存在` |
| 404 | 4041 | 租户不存在 | `租户不存在` |
| 409 | 4090 | 租户编码冲突 | `租户编码已存在` |
| 413 | 4000 | 请求体超过 16 KB | `请求体过大` |
| 429 | 4290 | 通用接口限流 | `请求过于频繁` |
| 429 | 4291 | 登录双维度限流 | `登录尝试过于频繁，请稍后重试` |
| 500 | 5000 | 未预期服务端错误 | `服务器内部错误` |

字段校验失败时 `data` 为 `{ "fieldErrors": { "<field>": ["<稳定提示>"] } }`，不得回显密码、请求体、SQL 或堆栈。生产 500 只记录安全的结构化上下文。

### 6.2 通用中间件顺序

1. 禁用 `x-powered-by`，设置受信代理和 helmet；
2. `/api` 保留现有 100 次/分钟通用限流；
3. JSON 解析限制调整为 16 KB，严格 JSON；
4. 对 `/api` 的 POST、PUT、PATCH、DELETE 执行 `Origin === APP_ORIGIN` 校验，缺失或多个值均拒绝；
5. 路由级 zod 校验；
6. 受保护路由执行会话认证和平台管理员授权；
7. controller → service；
8. 统一 404 与全局错误处理。

`/health` 不要求认证或 Origin。开发前端通过 Vite 同源代理访问后端，不开放 `Access-Control-Allow-Origin: *`。

### 6.3 Cookie

- 名称：`l1_session`；值：32 字节加密安全随机数的 base64url 编码；
- 属性：`Path=/`、`HttpOnly`、`SameSite=Strict`、生产 `Secure`、`Max-Age=28800`；
- 不设置 `Domain`，不出现在响应 JSON、URL 或日志；
- 数据库存储 `HMAC_SHA256(SESSION_SECRET, rawToken)` 的十六进制结果；
- 清除 Cookie 时使用相同 Path 和安全属性，`Max-Age=0`。

## 7. 认证接口

### 7.1 创建会话（登录）

`POST /api/auth/sessions`

请求：

```json
{
  "account": "Admin",
  "password": "user-supplied-password"
}
```

校验：

- body 仅允许 `account`、`password`；
- `account` 原始字符串先 trim、转小写，再匹配 `^[a-z0-9][a-z0-9._-]{0,63}$`；
- `password` 为 8～128 字符，不 trim、不截断；
- 登录失败不区分未知账号与错误密码。

成功 HTTP 200：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "admin": { "id": "1", "account": "admin" },
    "absoluteExpiresAt": "2026-12-20T16:00:00.000Z"
  }
}
```

同时设置会话 Cookie。失败包括 4000、4011、4291、4031、5000；失败不得设置新会话 Cookie。

### 7.2 查询当前会话

`GET /api/auth/sessions/current`

需要有效平台管理员会话。成功数据结构同登录的 `data`，用于前端刷新后的会话恢复。该请求也算活动并刷新 `last_seen_at`，但绝不延长 `absolute_expires_at`。

### 7.3 删除当前会话（退出）

`DELETE /api/auth/sessions/current`

需要合法 Origin。若当前会话有效，必须先成功持久化 `revoked_at`，再清除浏览器 Cookie 并返回成功；撤销写库失败时返回 5000、保留原 Cookie，不得返回成功退出。若会话不存在、已撤销、空闲过期或绝对过期，则幂等清除 Cookie 并返回：

```json
{ "code": 0, "message": "ok", "data": null }
```

已撤销、过期或退出的原始凭据随后访问受保护 GET/写接口均返回 4010。

## 8. 租户接口

除明确说明外，下列接口均需要有效平台管理员会话；写接口同时需要合法 Origin。

### 8.1 租户列表

`GET /api/system/tenants`

查询参数：

| 参数 | 规则 |
| --- | --- |
| `page` | 可选，默认 1，正整数 |
| `pageSize` | 可选，默认 20，1～100 整数 |
| `keyword` | 可选，trim 后最长 100；空串等同未传 |
| `status` | 可选，`all/enabled/disabled`，默认 `all` |

未知查询参数拒绝。关键字对 `code`、`name` 做不区分大小写包含匹配，二者 OR；状态与关键字 AND。`%`、`_`、反斜杠先按 LIKE 转义规则处理，不允许用户注入通配符。

固定排序：`created_at DESC, id DESC`。使用参数化 `LIMIT/OFFSET`；本接口不开放客户端排序字段。

成功：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "items": [
      {
        "id": "2",
        "code": "acme",
        "name": "ACME",
        "status": "enabled",
        "createdAt": "2026-12-20T08:00:00.000Z",
        "updatedAt": "2026-12-20T08:00:00.000Z"
      }
    ],
    "page": 1,
    "pageSize": 20,
    "total": 1
  }
}
```

越界页返回 `items: []` 和真实 `total`，不自动改写请求的 `page`。

### 8.2 新建租户

`POST /api/system/tenants`

请求：

```json
{
  "code": "acme",
  "name": " ACME ",
  "remark": " 可选备注 "
}
```

body 仅允许 `code/name/remark`。`code` 为 2～32 字符并匹配需求正则；`name` trim 后 1～100；`remark` 可选，trim 后最多 500，缺省为空字符串。出现 `status` 时必须返回 `fieldErrors.status`，不得忽略。

成功 HTTP 201，`data` 为完整租户对象，初始状态由服务端写为 `enabled`。创建租户与创建审计在同一事务完成。

### 8.3 租户详情

`GET /api/system/tenants/:id`

`id` 必须先匹配 `^[1-9][0-9]{0,19}$`，再通过 `BigInt` 校验范围为 `1n`～`18446744073709551615n`。超出 `BIGINT UNSIGNED` 上限时在访问数据库前返回 4000；repository 始终以十进制字符串绑定，禁止转换为 JavaScript `Number`。合法存在时 HTTP 200 返回完整租户对象；合法但不存在时返回 4041。

### 8.4 设置租户状态

`POST /api/system/tenants/:id/status`

请求仅允许：

```json
{ "status": "enabled" }
```

或：

```json
{ "status": "disabled" }
```

成功 HTTP 200 返回最新完整租户对象。状态实际变化时更新 `updated_at` 并写审计；状态相同时不执行 UPDATE、不插入审计、不改变 `updated_at`，但仍返回成功。

## 9. 核心流程与事务

### 9.1 首个管理员初始化

命令：`npm run admin:init`，入口 `src/cli/init-admin.js`，只在部署本机由人员主动执行，不注册 HTTP 路由。

流程：

1. 加载并校验环境变量，从 TTY 交互读取账号、密码和二次密码确认；密码输入不回显；
2. 按登录同一规则规范化账号并校验密码，确认不一致则退出且不写库；
3. 在获取数据库命名锁和开启事务之前，使用 Argon2id（64 MiB、3 次迭代、并行度 1、16 字节随机盐、32 字节哈希）完成慢哈希计算；
4. 从连接池获取一个专用连接；`GET_LOCK`、事务内全部语句和 `RELEASE_LOCK` 必须固定使用这一连接，不得中途交还连接池；
5. 在该连接上获取 10 秒超时的 MySQL 命名锁 `l1_platform_admin_bootstrap`，未获得则失败退出；
6. 开启短事务并复查管理员数量，非空则拒绝；仍为空时插入已计算的密码哈希；
7. 成功则提交，任一步失败则回滚；在 `finally` 中释放同一连接上的命名锁、释放专用连接并关闭连接池。

并发命令必须使用同一命名锁；使用不同且均合法的账号并发执行时，无其他故障也必须恰好一个成功，不能依赖账号唯一键制造假通过。任何失败不输出密码、哈希或完整连接串，不覆盖已有管理员。

### 9.2 登录与限流

固定窗口为 5 分钟。来源 IP 先取 Express 在受信代理配置下计算的 `req.ip`，再使用 `ipaddr.js` 解析和规范化：只接受无 zone 标识的合法 IPv4/IPv6；IPv4 使用标准点分十进制；IPv6 使用库生成的确定性压缩小写形式；IPv4-mapped IPv6 统一转换为 IPv4。非法或无法规范化的来源失败关闭为 5000，在管理员查询和哈希前终止，并记录不含原始凭据的安全错误日志。

登录采用“只读预检 + 事务外慢哈希 + 短事务最终裁决”，预检不能代替最终裁决：

1. 用规范化账号和规范化 IP 生成 `account_ip` 与 `ip` 两个 scope。
2. 执行短只读预检，以数据库 UTC 时间判断活动窗口；已到期窗口在预检中视为 0 但不写库。若 `account_ip.failure_count >= 5` 或 `ip.failure_count >= 20`，直接返回 4291，不查询管理员、不执行 Argon2、不创建会话。
3. 在任何数据库事务和 throttle 行锁之外查询管理员并执行真实或虚拟 Argon2id 校验。未知账号使用参数相同的虚拟哈希，避免明显的账号存在时序差。
4. 密码校验完成后开启最终裁决短事务。固定按先 `ip`、后 `account_ip` 的顺序，通过唯一键 upsert 确保行存在并分别 `SELECT ... FOR UPDATE`；所有并发请求必须采用同一锁顺序。
5. 在锁内读取同一数据库连接的 UTC 时间，重置各自已满 5 分钟的窗口，然后重新检查两个阈值。最终发现 `ip >= 20` 或 `account_ip >= 5` 时回滚本次计数/会话变更并返回 4291，不增加计数、不创建会话。
6. 密码校验失败且最终未阻断时，在同一事务内将两个 scope 各加一；**提交成功后才返回 4011**。不得在计数事务尚未提交时抛出会触发回滚的 4011。前五次账号 + IP 失败返回 4011，第六次起返回 4291；IP 同理。
7. 密码校验成功且最终未阻断时，只删除该 `account_ip` scope 的失败记录，保留 IP 失败计数；在同一事务创建随机会话，以数据库当前 UTC 时间写 `created_at/last_seen_at`，以其 + 8 小时写 `absolute_expires_at`。
8. 最终事务提交成功后才设置 Cookie 并返回管理员安全字段；回滚、提交结果未知或会话未持久化时均不得设置新 Cookie。
9. 并发响应顺序以最终裁决事务的串行化顺序为准。预检时尚未阻断的在途请求可以完成哈希，但最终提交前阈值已满时必须返回 4291，成功密码也不能绕过该检查。
10. 最终事务的查询超时固定为 5 秒、锁等待超时固定为 2 秒。仅对提交前的 MySQL 1213/1205 做最多 3 次有界重试，重试只重放最终事务，不重复 Argon2；提交结果未知时返回 5000，不盲目重放或设置 Cookie。

预检或最终裁决的限流存储故障均失败关闭为 5000，不绕过限流。两个 scope 的最终更新必须原子；注入第二个 scope 更新失败时，第一个 scope 也不得留下部分计数。

### 9.3 会话认证与授权

`require-auth` 对每个受保护请求：

1. 解析 Cookie，缺失直接 4010；
2. 计算 HMAC 摘要并联查会话与管理员；
3. 会话不存在、管理员不存在、`revoked_at` 非空、当前时间达到 `absolute_expires_at`，或当前时间 - `last_seen_at >= 30 分钟`，均视为无效；
4. 对过期会话尽量标记撤销，随后返回 4010；
5. 有效会话更新 `last_seen_at`，生成仅含 `adminId/account` 的服务端认证主体；
6. `requirePlatformAdmin` 只接受由上述平台管理员会话产生的主体；其他主体返回 4030。

认证主体、角色和管理员 ID 不得从请求 body/query 读取。本期没有创建非平台管理员账号的入口，4030 分支通过中间件单元测试覆盖。

### 9.4 认证数据清理

提供 `npm run auth:cleanup`，由操作系统或容器平台的受控定时调度器每 5 分钟执行一次，不新增 HTTP 端点：

1. 使用同一专用连接获取 MySQL 命名锁 `l1_auth_cleanup`；未取得锁时本轮安全退出，避免多实例清理重叠；锁、事务和释放均固定在该连接。
2. 限流记录仅删除 `window_started_at < UTC_TIMESTAMP(6) - INTERVAL 10 MINUTE` 的窗口，保留期必须长于活动 5 分钟窗口，禁止清理仍活动的计数。
3. 会话仅删除 `absolute_expires_at < UTC_TIMESTAMP(6) - INTERVAL 24 HOUR` 的行；空闲过期或提前撤销的行也最终由该绝对时间条件清理。
4. 每张表按 ID 升序限量分批删除，每批最多 500 行、每轮每表最多 10 批；每批使用短事务，固定 LIMIT 数值，不接受外部动态排序。
5. 清理幂等。单批失败时回滚该批、记录不含敏感信息的错误并以非零状态结束，由后续调度重试；已提交批次无需撤销。
6. 清理与登录/认证写操作通过数据库行锁协调，不得删除经并发更新后已重新进入有效期的记录。已清理的旧会话凭据因记录不存在仍返回 4010。

### 9.5 创建租户

1. service 接收已校验输入和认证管理员 ID；
2. 开启事务，repository 插入 `enabled` 租户；
3. 获取完整租户行，插入 `create` 审计：操作人为当前管理员、前状态 NULL、后状态 `enabled`；
4. 任一步失败回滚；
5. 唯一键 `uk_tenants_code` 的 MySQL 1062 冲突映射为 4090；其他数据库错误不伪装为业务冲突。

### 9.6 启停与幂等

1. 开启事务并 `SELECT ... FOR UPDATE` 锁定目标租户；
2. 不存在则回滚并返回 4041；
3. 当前状态等于目标状态则直接提交读取结果，不 UPDATE、不写审计；
4. 状态不同才 UPDATE `status/updated_at`；
5. 插入 `enable` 或 `disable` 审计，记录锁定行前状态和目标状态；
6. 提交并返回最新完整对象；审计失败回滚状态更新。

行锁串行化同一租户的并发启停，确保只有实际转换产生审计。停用不调用任何 L2/L3/BPC client，不发布事件，不撤销会话。

### 9.7 列表与审计

列表 repository 使用同一组参数化过滤条件分别执行 COUNT 和 SELECT，固定排序与分页，不在应用层聚合。审计只提供 insert 和测试/后续受控查询能力，本期不注册审计 HTTP 路由，也不提供 UPDATE/DELETE repository 方法。

## 10. 前端契约

### 10.1 路由

Vue Router 使用 `createWebHistory(import.meta.env.BASE_URL)`，业务路径不包含 `/platform`。

| 路径 | 页面 | 访问规则 |
| --- | --- | --- |
| `/login` | `LoginView` | 独立全屏布局，无后台壳 |
| `/tenants` | `TenantListView` | 需要平台管理员会话 |
| `/tenants/:id` | `TenantDetailView` | 需要平台管理员会话 |
| `/` | 重定向 `/tenants` | 由目标路由守卫处理认证 |
| 未匹配路径 | 重定向 `/tenants` | 不作为合法回跳目标 |

`AdminLayout` 只包含统一顶栏、必要导航、内容区和退出按钮，不增加用户中心或其他菜单。

### 10.2 会话与安全回跳

- Pinia `auth` store 仅保存内存中的管理员和会话到期信息，不把凭据或会话写入 localStorage/sessionStorage；
- 首次进入受保护路由时调用 `GET /api/auth/sessions/current` 恢复会话；
- 4010 时清空内存身份，并跳转 `/login?redirect=<encodeURIComponent(fullPath)>`；
- 回跳工具只接受以单个 `/` 开头、无反斜杠、经 `router.resolve` 后匹配 `/tenants` 或 `/tenants/:id` 的路径；
- 拒绝 `https://...`、`//host`、反斜杠、登录页和未知路由；无合法值时使用 `/tenants`；
- 登录提交期间按钮 loading 且禁用，防止重复提交；
- 仅在退出接口返回 200 后清空 store 并进入 `/login`；会话本已无效时也按 200 完成本地清理。撤销写库失败或网络错误时保留当前页面和重试入口，明确提示尚未确认服务端退出，禁止展示“退出成功”；
- Axios 统一处理字段错误、4010、4291 和网络错误；组件不直接调用 axios。

### 10.3 页面行为

`LoginView`：产品标识、账号、密码、登录按钮、加载和统一错误提示；无注册、找回密码或租户选择。

`TenantListView`：

- 关键字、状态筛选和分页；
- 表格展示 ID、编码、名称、状态、创建和更新时间；
- 新建对话框只含编码、名称、备注；
- 启停操作显示确认和请求状态，成功后刷新对应数据；
- 处理 loading、空列表、字段错误、冲突、无权限、网络和未知错误。

`TenantDetailView`：展示完整字段及状态，不提供编码、名称、备注编辑入口；不存在时显示明确未找到状态并提供返回列表。

### 10.4 API 与部署基础路径

Axios `baseURL` 由 `import.meta.env.BASE_URL` 拼接 `api`，保证默认部署为 `/api`，子路径部署为 `/platform/api`。路由、回跳和资源路径均使用同一 Vite base，禁止写死 `/platform`。

### 10.5 主题

`main.ts` 只从 `@happy5333/suite-theme` 引入公共主题入口；Element Plus 映射由主题包提供。实施时移除 L1 本地 `assets/styles/variables.scss` 中的公共主题副本。应用样式只保留布局结构和组件局部样式，通过主题包 CSS 变量消费颜色、字号、圆角、阴影和布局尺寸。

## 11. 日志、可靠性与运维

- 使用 pino 输出结构化日志，不记录 body、Cookie、Authorization、密码、哈希、会话原始值或连接串；
- 业务错误不记录堆栈，500 记录 error 和请求关联信息；
- `server.js` 启动前验证数据库可用，失败则不监听端口；
- `/health` 保持现有无鉴权响应，不暴露数据库连接信息；
- SIGTERM/SIGINT 时停止接收请求，关闭 HTTP 服务和连接池；
- 多表写入只使用短事务，不在事务内调用外部网络服务；
- 数据库应用账号不授予 DDL；迁移通过独立受控账号执行；
- 生产只开放 HTTPS 入口，数据库不对公网开放。

## 12. 测试设计与 AC 追踪

后端使用 Node test runner + Supertest + 独立 MySQL 测试库；前端使用 Vitest + Vue Test Utils + jsdom。测试不得连接开发或生产库，不得读取真实 `.env`。

### 12.1 AC 映射

| 需求验收 | 自动化测试要点 |
| --- | --- |
| AC-01 初始化 | 空库成功；TTY 不回显；重复拒绝；两个不同且合法的账号并发初始化恰一个成功、仅赢者可登录且仅一个管理员；另测同账号竞争；证明哈希在命名锁和事务外；密码不明文落库或入日志 |
| AC-02 账号密码 | 账号 trim/小写/字符/64 边界；密码 8/128 边界、空白不 trim；16 KB 与超限；Argon2id 参数和敏感字段检查 |
| AC-03 登录 | 正确登录可访问列表；未知账号和错误密码均为 4011；两种失败都不设置 Cookie；虚拟哈希分支被覆盖 |
| AC-04 鉴权会话 | 对列表、详情、新建、启停分别执行无 Cookie、伪造、30 分钟空闲、8 小时绝对过期、撤销和退出凭据矩阵，均 4010；写操作额外断言租户与审计无变化；非管理员逐接口 4030 且无写入；有效会话撤销故障返回 5000 且不得出现“200 后旧凭据仍有效”，成功退出后旧凭据失败；有效会话不被清理，过期会话分批清理后仍不可重放 |
| AC-05 限流 | 账号 + IP 第 6 次及 IP 第 21 次顺序尝试为 4291；IP 维度使用至少 20 个不同规范化账号；分别发起 6 个、21 个并发失败请求，按最终裁决断言恰 5/20 个 4011、其余 4291、计数一致且无新会话；成功只清账号 + IP；第二 scope 更新失败时两个维度均无部分计数；存储故障 5000 且无 Cookie/会话；锁重试不重复 Argon2；窗口重置、活动窗口不被清理、过期窗口分批删除；受信代理及等价 IPv6 文本归一 |
| AC-06 创建 | 201、完整字段、默认 enabled、trim、创建审计操作人和前后状态 |
| AC-07 并发唯一 | 两个 Promise 并发恰一个 201、一个 4090；最终一租户一创建审计，失败无副作用 |
| AC-08 输入 | 编码正则与长度、空白名称、100/500 边界、显式 status 字段错误、未知字段、数据库无变化 |
| AC-09 列表 | 默认/自定义/非法分页、越界页、真实 total、OR/AND、大小写、通配符转义、空结果、确定性排序 |
| AC-10 详情 | 完整字段且不泄露其他租户；`18446744073709551615` 合法但通常 4041；其加一及 20 位全 9 在访问数据库前 4000；0、前导零、非数字 4000；绑定和断言传回 ID 不经过 Number、不丢精度 |
| AC-11 启停 | 双向转换、重复状态无 UPDATE/审计/时间变化、停用仍可查询和启用、无下游 client 调用 |
| AC-12 审计事务 | 创建和启停故障注入同回滚；并发状态只有实际转换写审计；时间 UTC、只追加接口边界 |
| AC-13 页面回跳主题 | `/login` 独立元素、无禁用入口、默认 `/tenants`、合法回跳、外部回跳拒绝、主题依赖和公共变量单一来源 |
| AC-14 Cookie/CSRF | 生产 Cookie 属性；合法 Origin 通过；缺失/不匹配 Origin 4031；伪造跨站登录、租户写和退出均不改变业务或会话；生产部署冒烟验证 HTTP 不可访问或明确跳转 HTTPS，HTTPS 下 Cookie 与 Origin 校验实际生效 |

### 12.2 必要测试文件

```text
server/tests/migrations.test.js
server/tests/admin-bootstrap.test.js
server/tests/auth.test.js
server/tests/auth-security.test.js
server/tests/auth-cleanup.test.js
server/tests/tenant-create.test.js
server/tests/tenant-list.test.js
server/tests/tenant-status.test.js
server/tests/tenant-audit.test.js
client/tests/LoginView.spec.ts
client/tests/auth-router.spec.ts
client/tests/TenantListView.spec.ts
client/tests/TenantDetailView.spec.ts
client/tests/redirect.spec.ts
client/tests/theme.spec.ts
```

时间边界测试通过向测试会话写入明确的过去/临界时间构造，不依赖真实等待。并发测试必须独立清理数据并重复验证无间歇性失败。事务测试在 repository 故障注入后同时检查租户、审计和更新时间。

## 13. 完成门槛

只有同时满足以下条件，SPEC 对应的实现任务才可标记完成：

1. 本 SPEC 已评审通过，实现与接口、数据模型、错误码一致；
2. 分层依赖合规，无跨层 SQL、反向依赖或循环依赖；
3. 服务端和前端测试全部通过，AC-01～AC-14 有可追踪断言；
4. 前端 `test`、`type-check`、`build` 通过，生产 sourcemap 关闭；
5. 后端测试通过，Node 22 启动和 `/health` 正常；
6. 迁移 up/down 在独立 MySQL 8.0.16+ 测试库验证，无外键或回滚残留；验证 CHECK 实际拒绝非法数据、五张表主键自动生成及 BIGINT 关联不丢精度；
7. 统一主题来自锁定依赖，公共变量无本地副本；
8. 无真实密钥、调试残留、明文密码或禁区文件手工改动；
9. 实现评审写入 `docs/reviews/`，P0/P1 全部闭环。

## 14. 后续扩展边界

后续统一 IdP、管理员体系、产品授权和租户事件均通过新需求/规格演进。不得为了提前支持这些能力而在本期增加跨库外键、共享数据库、通用权限框架或 L2/L3 业务调用。

## 15. 变更记录

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| 0.1 | 2026-12-20 | 初始技术规格，覆盖最小认证、租户管理、数据模型、前端和 AC 测试映射 |
| 0.2 | 2026-12-20 | 根据 L1-REVIEW-003 闭环 6 项 P1 和 2 项 P2：重写限流最终裁决与慢哈希边界，增加认证数据分批清理、完整主键、uint64 ID 校验、退出故障语义、关键并发/故障/HTTPS 测试、MySQL 版本及 IP 规范化 |
