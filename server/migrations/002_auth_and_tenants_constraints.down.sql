ALTER TABLE tenant_audit_logs
  DROP FOREIGN KEY fk_tenant_audit_logs_tenant,
  DROP FOREIGN KEY fk_tenant_audit_logs_actor,
  DROP CHECK chk_tenant_audit_logs_transition;

ALTER TABLE tenants DROP CHECK chk_tenants_status;
ALTER TABLE auth_login_throttles DROP CHECK chk_auth_login_throttles_scope;
ALTER TABLE auth_sessions DROP FOREIGN KEY fk_auth_sessions_admin;

ALTER TABLE platform_admins
  DROP CHECK chk_platform_admins_account,
  DROP CHECK chk_platform_admins_password_hash;
