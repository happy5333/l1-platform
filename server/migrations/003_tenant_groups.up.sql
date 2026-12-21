CREATE TABLE tenant_groups (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '集团不可变内部标识',
  code VARCHAR(32) NOT NULL COMMENT '全库唯一且创建后不可修改的集团编码',
  name VARCHAR(100) NOT NULL COMMENT '去除首尾空白后的集团显示名称，不要求唯一',
  status VARCHAR(16) NOT NULL DEFAULT 'enabled' COMMENT '集团主数据状态：enabled 或 disabled',
  remark VARCHAR(500) NOT NULL DEFAULT '' COMMENT '去除首尾空白后的集团备注',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '集团创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '集团自身最后实际业务变更时间（UTC）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenant_groups_code (code),
  KEY idx_tenant_groups_created_id (created_at, id),
  KEY idx_tenant_groups_status_created_id (status, created_at, id),
  CONSTRAINT chk_tenant_groups_status CHECK (BINARY status IN ('enabled', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='L1 集团主数据';

CREATE TABLE tenant_group_memberships (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '租户与集团归属关系内部标识',
  tenant_id BIGINT UNSIGNED NOT NULL COMMENT '被归属租户的内部标识',
  group_id BIGINT UNSIGNED NOT NULL COMMENT '归属目标集团的内部标识',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '归属创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，归属变更以删建行表达',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenant_group_memberships_tenant_group (tenant_id, group_id),
  KEY idx_tenant_group_memberships_group_tenant (group_id, tenant_id),
  CONSTRAINT fk_tenant_group_memberships_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_group_memberships_group FOREIGN KEY (group_id) REFERENCES tenant_groups (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='租户与集团的多对多归属关系';

CREATE TABLE tenant_group_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '集团审计记录内部标识',
  group_id BIGINT UNSIGNED NOT NULL COMMENT '被操作集团的内部标识',
  actor_admin_id BIGINT UNSIGNED NOT NULL COMMENT '执行操作的平台管理员标识',
  action VARCHAR(32) NOT NULL COMMENT '集团审计动作：group_create、group_enable、group_disable 或 group_update',
  before_value JSON NULL COMMENT '变更前值，group_create 为空，其余动作为 JSON 对象',
  after_value JSON NOT NULL COMMENT '变更后值，四个动作均为 JSON 对象',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '服务端审计操作时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，业务永不更新',
  PRIMARY KEY (id),
  KEY idx_tenant_group_audit_logs_group (group_id, id),
  KEY idx_tenant_group_audit_logs_actor (actor_admin_id, id),
  CONSTRAINT fk_tenant_group_audit_logs_group FOREIGN KEY (group_id) REFERENCES tenant_groups (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_group_audit_logs_actor FOREIGN KEY (actor_admin_id) REFERENCES platform_admins (id) ON DELETE RESTRICT,
  CONSTRAINT chk_tenant_group_audit_logs_transition CHECK (
    (BINARY action = 'group_create' AND before_value IS NULL AND JSON_TYPE(after_value) = 'OBJECT')
    OR (
      BINARY action IN ('group_enable', 'group_disable', 'group_update')
      AND JSON_TYPE(before_value) = 'OBJECT'
      AND JSON_TYPE(after_value) = 'OBJECT'
    )
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='只追加的集团创建、编辑与启停审计';

CREATE TABLE tenant_group_membership_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '归属审计记录内部标识',
  tenant_id BIGINT UNSIGNED NOT NULL COMMENT '被调整归属的租户内部标识',
  group_id BIGINT UNSIGNED NOT NULL COMMENT '本次实际增加或移除的集团内部标识',
  actor_admin_id BIGINT UNSIGNED NOT NULL COMMENT '执行操作的平台管理员标识',
  action VARCHAR(32) NOT NULL COMMENT '归属审计动作：group_membership_add 或 group_membership_remove',
  before_group_id BIGINT UNSIGNED NULL COMMENT '移除动作的集团标识，添加动作为空',
  after_group_id BIGINT UNSIGNED NULL COMMENT '添加动作的集团标识，移除动作为空',
  before_group_ids JSON NOT NULL COMMENT '本次替换前完整集团标识字符串数组，按数值升序',
  after_group_ids JSON NOT NULL COMMENT '本次替换后完整集团标识字符串数组，按数值升序',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '服务端审计操作时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，业务永不更新',
  PRIMARY KEY (id),
  KEY idx_tenant_group_membership_audit_tenant (tenant_id, id),
  KEY idx_tenant_group_membership_audit_group (group_id, id),
  KEY idx_tenant_group_membership_audit_actor (actor_admin_id, id),
  CONSTRAINT fk_tenant_group_membership_audit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_group_membership_audit_group FOREIGN KEY (group_id) REFERENCES tenant_groups (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tenant_group_membership_audit_actor FOREIGN KEY (actor_admin_id) REFERENCES platform_admins (id) ON DELETE RESTRICT,
  CONSTRAINT chk_tenant_group_membership_audit_shape CHECK (
    JSON_TYPE(before_group_ids) = 'ARRAY'
    AND JSON_TYPE(after_group_ids) = 'ARRAY'
    AND (
      (BINARY action = 'group_membership_add' AND before_group_id IS NULL AND after_group_id = group_id)
      OR (BINARY action = 'group_membership_remove' AND before_group_id = group_id AND after_group_id IS NULL)
    )
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='只追加的租户归属整体替换差异审计';

CREATE TABLE tenant_creation_group_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '创建时初始归属快照标识',
  tenant_audit_log_id BIGINT UNSIGNED NOT NULL COMMENT '唯一关联的租户创建审计标识',
  initial_group_ids JSON NOT NULL COMMENT '创建时完整初始集团标识字符串数组，按数值升序，无归属为空数组',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '快照创建时间（UTC）',
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '统一表结构保留时间，业务永不更新',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenant_creation_group_snapshots_audit (tenant_audit_log_id),
  CONSTRAINT fk_tenant_creation_group_snapshots_audit FOREIGN KEY (tenant_audit_log_id) REFERENCES tenant_audit_logs (id) ON DELETE RESTRICT,
  CONSTRAINT chk_tenant_creation_group_snapshots_array CHECK (JSON_TYPE(initial_group_ids) = 'ARRAY')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='租户创建审计的初始集团集合一对一扩展明细';
