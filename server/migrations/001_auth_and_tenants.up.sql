CREATE TABLE platform_admins (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '平台管理员内部标识',
  account VARCHAR(64) NOT NULL COMMENT '规范化后的平台管理员登录账号',
  password_hash VARCHAR(255) NOT NULL COMMENT 'Argon2id 完整编码密码哈希',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '管理员创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '管理员最后更新时间（UTC）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_platform_admins_account (account)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='L1 平台管理员';

CREATE TABLE auth_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '认证会话内部标识',
  admin_id BIGINT UNSIGNED NOT NULL COMMENT '所属平台管理员标识',
  token_hash CHAR(64) NOT NULL COMMENT '随机会话凭据的 HMAC-SHA256 十六进制摘要',
  last_seen_at DATETIME(6) NOT NULL COMMENT '最近一次通过认证的时间（UTC）',
  absolute_expires_at DATETIME(6) NOT NULL COMMENT '不可延长的会话绝对到期时间（UTC）',
  revoked_at DATETIME(6) NULL COMMENT '服务端撤销时间（UTC），未撤销为空',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '会话创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '会话最后更新时间（UTC）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_auth_sessions_token_hash (token_hash),
  KEY idx_auth_sessions_admin_id (admin_id),
  KEY idx_auth_sessions_expiry (absolute_expires_at, last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='可撤销的平台管理员会话';

CREATE TABLE auth_login_throttles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '登录限流记录内部标识',
  scope_type VARCHAR(16) NOT NULL COMMENT '限流维度：account_ip 或 ip',
  scope_key VARCHAR(160) NOT NULL COMMENT '规范化账号与来源 IP 或独立来源 IP 的限定键',
  failure_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '当前固定窗口内已提交的登录失败次数',
  window_started_at DATETIME(6) NOT NULL COMMENT '当前五分钟固定窗口的起点（UTC）',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '限流记录创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '限流记录最后更新时间（UTC）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_auth_login_throttles_scope (scope_type, scope_key),
  KEY idx_auth_login_throttles_window (window_started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='共享登录失败固定窗口计数';

CREATE TABLE tenants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '租户不可变内部标识',
  code VARCHAR(32) NOT NULL COMMENT '全库唯一且不可修改的租户编码',
  name VARCHAR(100) NOT NULL COMMENT '去除首尾空白后的租户显示名称',
  status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT '租户主体状态：enabled 或 disabled',
  remark VARCHAR(500) NOT NULL DEFAULT '' COMMENT '去除首尾空白后的租户备注',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '租户创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '租户最后实际业务变更时间（UTC）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenants_code (code),
  KEY idx_tenants_created_id (created_at, id),
  KEY idx_tenants_status_created_id (status, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='L1 租户主数据';

CREATE TABLE tenant_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '租户审计记录内部标识',
  tenant_id BIGINT UNSIGNED NOT NULL COMMENT '被操作租户的内部标识',
  actor_admin_id BIGINT UNSIGNED NOT NULL COMMENT '执行操作的平台管理员标识',
  action VARCHAR(16) NOT NULL COMMENT '审计动作：create、enable 或 disable',
  before_status VARCHAR(16) NULL COMMENT '变更前租户状态，创建审计为空',
  after_status VARCHAR(16) NOT NULL COMMENT '变更后租户状态',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '服务端审计操作时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，业务永不更新',
  PRIMARY KEY (id),
  KEY idx_tenant_audit_logs_tenant_id (tenant_id, id),
  KEY idx_tenant_audit_logs_actor (actor_admin_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='只追加的租户创建与启停审计';
