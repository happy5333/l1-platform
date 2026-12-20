ALTER TABLE platform_admins
  ADD CONSTRAINT chk_platform_admins_account CHECK (account <> ''),
  ADD CONSTRAINT chk_platform_admins_password_hash CHECK (password_hash <> '');

ALTER TABLE auth_sessions
  ADD CONSTRAINT fk_auth_sessions_admin FOREIGN KEY (admin_id) REFERENCES platform_admins (id) ON DELETE RESTRICT;

ALTER TABLE auth_login_throttles
  ADD CONSTRAINT chk_auth_login_throttles_scope CHECK (
    (BINARY scope_type = 'account_ip' AND BINARY scope_key REGEXP BINARY '^account-ip:[a-z0-9][a-z0-9._-]{0,63}\\|[0-9a-f:.]+$')
    OR (BINARY scope_type = 'ip' AND BINARY scope_key REGEXP BINARY '^ip:[0-9a-f:.]+$')
  );

ALTER TABLE tenants
  ADD CONSTRAINT chk_tenants_status CHECK (BINARY status IN ('enabled', 'disabled'));

ALTER TABLE tenant_audit_logs
  ADD CONSTRAINT fk_tenant_audit_logs_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_tenant_audit_logs_actor FOREIGN KEY (actor_admin_id) REFERENCES platform_admins (id) ON DELETE RESTRICT,
  ADD CONSTRAINT chk_tenant_audit_logs_transition CHECK (
    (BINARY action = 'create' AND before_status IS NULL AND BINARY after_status = 'enabled')
    OR (
      BINARY action IN ('enable', 'disable')
      AND before_status IS NOT NULL
      AND BINARY before_status IN ('enabled', 'disabled')
      AND BINARY after_status IN ('enabled', 'disabled')
      AND before_status <> after_status
      AND (
        (BINARY action = 'enable' AND BINARY after_status = 'enabled')
        OR (BINARY action = 'disable' AND BINARY after_status = 'disabled')
      )
    )
  );
