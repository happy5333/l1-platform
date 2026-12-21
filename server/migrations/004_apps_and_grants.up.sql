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
