import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createDatabase } from '../../src/config/database.js'
import { createAppMysqlContext } from './app-test-context.js'
import { isGrantCurrentlyEffective } from '../../src/models/app-grant.js'

const enabled = process.env.RUN_DB_TESTS === '1'
const APP_TABLES = ['apps', 'tenant_app_grants', 'app_audit_logs', 'tenant_app_grant_audit_logs']

describe('SPEC-003 real MySQL integration', { skip: enabled ? false : 'requires RUN_DB_TESTS=1' }, () => {
  let context
  let api

  before(async () => {
    context = await createAppMysqlContext()
  })

  after(async () => {
    if (!context) return
    const config = context.config
    await context.close()
    const probe = createDatabase(config, { allowPublicKeyRetrieval: true })
    try {
      const [rows] = await probe.pool.execute(
        'SELECT table_name FROM information_schema.tables WHERE table_schema = ?', [config.DB_NAME]
      )
      assert.deepEqual(rows, [], 'down migrations must remove every table in reverse order')
    } finally {
      await probe.end()
    }
  })

  beforeEach(async () => {
    await context.resetData()
    api = context.createApi()
  })

  it('creates the four tables with InnoDB, utf8mb4, DATETIME(6), comments and RESTRICT foreign keys', async () => {
    const tables = await context.query(
      `SELECT table_name, engine, table_collation, table_comment FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name IN (?, ?, ?, ?) ORDER BY table_name`,
      APP_TABLES
    )
    assert.equal(tables.length, 4)
    for (const table of tables) {
      assert.equal(table.ENGINE, 'InnoDB', table.TABLE_NAME)
      assert.equal(table.TABLE_COLLATION, 'utf8mb4_general_ci', table.TABLE_NAME)
      assert.ok(table.TABLE_COMMENT.length > 0, table.TABLE_NAME)
    }

    const columns = await context.query(
      `SELECT table_name, column_name, column_type, column_comment, extra
       FROM information_schema.columns WHERE table_schema = DATABASE()
         AND table_name IN (?, ?, ?, ?) ORDER BY table_name, ordinal_position`,
      APP_TABLES
    )
    for (const column of columns) {
      assert.ok(column.COLUMN_COMMENT.length > 0, `${column.TABLE_NAME}.${column.COLUMN_NAME} needs a comment`)
      if (['created_at', 'updated_at'].includes(column.COLUMN_NAME)) {
        assert.equal(column.COLUMN_TYPE, 'datetime(6)', `${column.TABLE_NAME}.${column.COLUMN_NAME}`)
      }
    }
    assert.equal((await context.scalar(
      `SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()
       AND table_name IN (?, ?, ?, ?) AND column_name = 'id' AND column_type = 'bigint unsigned'
       AND extra = 'auto_increment'`, APP_TABLES
    )), 4)

    const indexes = await context.query(
      `SELECT table_name AS table_name, index_name AS index_name,
         GROUP_CONCAT(column_name ORDER BY seq_in_index) AS index_columns
       FROM information_schema.statistics WHERE table_schema = DATABASE()
         AND table_name IN (?, ?, ?, ?) GROUP BY table_name, index_name`, APP_TABLES
    )
    const indexColumns = Object.fromEntries(indexes.map((row) => [row.index_name, row.index_columns]))
    assert.equal(indexColumns.uk_apps_code, 'code')
    assert.equal(indexColumns.uk_tenant_app_grants_tenant_app, 'tenant_id,app_id')
    assert.ok(indexColumns.idx_apps_created_id)
    assert.ok(indexColumns.idx_apps_status_created_id)
    assert.ok(indexColumns.idx_tenant_app_grants_tenant_status_created_id)
    assert.ok(indexColumns.idx_tenant_app_grants_app_status_created_id)
    assert.ok(indexColumns.idx_app_audit_logs_app)
    assert.ok(indexColumns.idx_tenant_app_grant_audit_tenant)

    const foreignKeys = await context.query(
      `SELECT constraint_name AS constraint_name, referenced_table_name AS referenced_table_name,
         delete_rule AS delete_rule
       FROM information_schema.referential_constraints
       WHERE constraint_schema = DATABASE() AND table_name IN (?, ?, ?, ?)`, APP_TABLES
    )
    assert.equal(foreignKeys.length, 7)
    for (const foreignKey of foreignKeys) assert.equal(foreignKey.delete_rule, 'RESTRICT')
    assert.deepEqual(foreignKeys.map((row) => row.constraint_name).sort(), [
      'fk_app_audit_logs_actor',
      'fk_app_audit_logs_app',
      'fk_tenant_app_grant_audit_actor',
      'fk_tenant_app_grant_audit_app',
      'fk_tenant_app_grant_audit_tenant',
      'fk_tenant_app_grants_app',
      'fk_tenant_app_grants_tenant'
    ])
  })

  it('enforces the status and audit transition CHECK constraints', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const rejects = async (sql, params) => {
      await assert.rejects(context.query(sql, params), (error) => error.errno === 3819 || error.code === 'ER_CHECK_CONSTRAINT_VIOLATED')
    }
    await rejects("INSERT INTO apps (code, name, status) VALUES ('x-1', 'X', 'paused')")
    await rejects(
      'INSERT INTO tenant_app_grants (tenant_id, app_id, status) VALUES (?, ?, ?)', [tenantId, appId, 'paused']
    )
    await rejects(
      `INSERT INTO app_audit_logs (app_id, actor_admin_id, action, before_status, after_status)
       VALUES (?, ?, 'app_create', 'disabled', 'enabled')`, [appId, context.actorAdminId]
    )
    await rejects(
      `INSERT INTO app_audit_logs (app_id, actor_admin_id, action, before_status, after_status)
       VALUES (?, ?, 'app_enable', 'disabled', 'disabled')`, [appId, context.actorAdminId]
    )
    await rejects(
      `INSERT INTO tenant_app_grant_audit_logs (tenant_id, app_id, actor_admin_id, action, before_status, after_status)
       VALUES (?, ?, ?, 'grant_restore', 'enabled', 'disabled')`, [tenantId, appId, context.actorAdminId]
    )
    await context.query(
      `INSERT INTO app_audit_logs (app_id, actor_admin_id, action, before_status, after_status)
       VALUES (?, ?, 'app_create', NULL, 'enabled')`, [appId, context.actorAdminId]
    )
    assert.equal(await context.scalar('SELECT COUNT(*) FROM app_audit_logs'), 1)
  })

  it('rejects deleting a tenant or app that still owns grants or audits', async () => {
    const tenantId = await context.insertTenant('restrict-tenant')
    const appId = await context.insertApp('restrict-app')
    await context.insertGrant(tenantId, appId)
    for (const statement of [
      ['DELETE FROM apps WHERE id = ?', [appId]],
      ['DELETE FROM tenants WHERE id = ?', [tenantId]]
    ]) {
      await assert.rejects(context.query(...statement), (error) => error.errno === 1451)
    }
    await context.query('DELETE FROM tenant_app_grants WHERE tenant_id = ? AND app_id = ?', [tenantId, appId])
    await context.query(
      `INSERT INTO app_audit_logs (app_id, actor_admin_id, action, before_status, after_status)
       VALUES (?, ?, 'app_create', NULL, 'enabled')`, [appId, context.actorAdminId]
    )
    await assert.rejects(context.query('DELETE FROM apps WHERE id = ?', [appId]), (error) => error.errno === 1451)
    await context.query('DELETE FROM app_audit_logs WHERE app_id = ?', [appId])
    await context.query('DELETE FROM apps WHERE id = ?', [appId])
    assert.equal(await context.scalar('SELECT COUNT(*) FROM apps WHERE id = ?', [appId]), 0)
  })

  it('AC-01/AC-02: creates an app through the API with audit, 4095 conflict and 4043 detail', async () => {
    const created = await api.post('/api/system/apps', { code: 'l2-console', name: ' L2 控制台 ', remark: ' 备注 ' })
      .expect(201)
    assert.equal(created.body.data.status, 'enabled')
    assert.equal(created.body.data.name, 'L2 控制台')
    assert.equal(created.body.data.remark, '备注')
    const [audit] = await context.appAuditRows(created.body.data.id)
    assert.deepEqual(
      [audit.action, audit.before_status, audit.after_status, String(audit.actor_admin_id)],
      ['app_create', null, 'enabled', context.actorAdminId]
    )

    const conflict = await api.post('/api/system/apps', { code: 'l2-console', name: '另一个' }).expect(409)
    assert.equal(conflict.body.code, 4095)
    assert.equal(conflict.body.data, null)
    assert.equal(await context.scalar("SELECT COUNT(*) FROM apps WHERE code = 'l2-console'"), 1)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM app_audit_logs'), 1)

    const missing = await api.get('/api/system/apps/999999').expect(404)
    assert.equal(missing.body.code, 4043)
  })

  it('AC-03/AC-05: filters, escapes LIKE wildcards and paginates on the real database', async () => {
    await context.insertApp('alpha', { name: '100%完成' })
    await context.insertApp('beta', { name: '100A完成' })
    await context.insertApp('gamma', { name: 'Gamma 控制台', status: 'disabled' })

    const percent = await api.get(`/api/system/apps?keyword=${encodeURIComponent('100%')}`).expect(200)
    assert.deepEqual(percent.body.data.items.map((item) => item.code), ['alpha'])
    const underscore = await api.get(`/api/system/apps?keyword=${encodeURIComponent('100_')}`).expect(200)
    assert.deepEqual(underscore.body.data.items, [])
    const escaped = await api.get('/api/system/apps?keyword=100').expect(200)
    assert.equal(escaped.body.data.total, 2)

    const disabled = await api.get('/api/system/apps?status=disabled').expect(200)
    assert.deepEqual(disabled.body.data.items.map((item) => item.code), ['gamma'])

    const paged = await api.get('/api/system/apps?page=2&pageSize=2').expect(200)
    assert.equal(paged.body.data.total, 3)
    assert.equal(paged.body.data.items.length, 1)
    assert.deepEqual(paged.body.data.items.map((item) => item.code), ['alpha'])

    const beyond = await api.get('/api/system/apps?page=99').expect(200)
    assert.deepEqual(beyond.body.data.items, [])
    assert.equal(beyond.body.data.total, 3)
  })

  it('AC-04/AC-06: app status transitions are transactional, audited and idempotent', async () => {
    const appId = await context.insertApp('bpc')
    const disabled = await api.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(200)
    assert.equal(disabled.body.data.status, 'disabled')
    const rowAfterDisable = await context.appRow(appId)
    assert.equal(rowAfterDisable.status, 'disabled')

    const repeated = await api.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(200)
    assert.equal(repeated.body.data.updatedAt, disabled.body.data.updatedAt)
    assert.equal((await context.appRow(appId)).updated_at.getTime(), rowAfterDisable.updated_at.getTime())

    await api.post(`/api/system/apps/${appId}/status`, { status: 'enabled' }).expect(200)
    const audits = await context.appAuditRows(appId)
    assert.deepEqual(audits.map((audit) => [audit.action, audit.before_status, audit.after_status]), [
      ['app_disable', 'enabled', 'disabled'],
      ['app_enable', 'disabled', 'enabled']
    ])
    assert.equal((await api.get(`/api/system/apps/${appId}`).expect(200)).body.data.status, 'enabled')
  })

  it('AC-07/AC-09/AC-12: grant create, restore and idempotent re-apply use one write entry', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')

    const created = await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(201)
    assert.equal(created.body.data.outcome, 'created')
    assert.equal(created.body.data.currentEffective, true)

    const unchanged = await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(200)
    assert.equal(unchanged.body.data.outcome, 'unchanged')
    assert.equal(unchanged.body.data.updatedAt, created.body.data.updatedAt)

    const disabled = await api.post(`/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {}).expect(200)
    assert.equal(disabled.body.data.status, 'disabled')
    assert.equal(disabled.body.data.currentEffective, false)

    const repeatedDisable = await api.post(`/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {}).expect(200)
    assert.equal(repeatedDisable.body.data.updatedAt, disabled.body.data.updatedAt)

    const restored = await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(200)
    assert.equal(restored.body.data.outcome, 'restored')
    assert.equal(restored.body.data.createdAt, created.body.data.createdAt)

    const audits = await context.grantAuditRows(tenantId, appId)
    assert.deepEqual(audits.map((audit) => [audit.action, audit.before_status, audit.after_status]), [
      ['grant_create', null, 'enabled'],
      ['grant_disable', 'enabled', 'disabled'],
      ['grant_restore', 'disabled', 'enabled']
    ])
    const grant = await context.grantRow(tenantId, appId)
    assert.equal(grant.status, 'enabled')
  })

  it('AC-08/AC-11: rejects missing main data with 4041/4043/4044 and never creates rows', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    assert.equal((await api.post('/api/system/tenants/999999/app-grants', { appId }).expect(404)).body.code, 4041)
    assert.equal((await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId: '999999' }).expect(404)).body.code, 4043)
    assert.equal((await api.post(`/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {}).expect(404)).body.code, 4044)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grants'), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'), 0)
  })

  it('AC-09/AC-10: disabled main data blocks opening and restoring with 4096/4097', async () => {
    const disabledTenant = await context.insertTenant('off-tenant', { status: 'disabled' })
    const disabledApp = await context.insertApp('off-app', { status: 'disabled' })
    const enabledTenant = await context.insertTenant('on-tenant')
    const enabledApp = await context.insertApp('on-app')

    assert.equal((await api.post(`/api/system/tenants/${disabledTenant}/app-grants`, { appId: enabledApp }).expect(409)).body.code, 4096)
    assert.equal((await api.post(`/api/system/tenants/${enabledTenant}/app-grants`, { appId: disabledApp }).expect(409)).body.code, 4097)
    assert.equal((await api.post(`/api/system/tenants/${disabledTenant}/app-grants`, { appId: disabledApp }).expect(409)).body.code, 4096)

    const grantId = await context.insertGrant(disabledTenant, enabledApp, { status: 'disabled' })
    assert.equal((await api.post(`/api/system/tenants/${disabledTenant}/app-grants`, { appId: enabledApp }).expect(409)).body.code, 4096)
    assert.equal((await context.grantRow(disabledTenant, enabledApp)).status, 'disabled')
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs WHERE tenant_id = ?', [disabledTenant]), 0)

    await context.setStatus('tenants', disabledTenant, 'enabled')
    const restored = await api.post(`/api/system/tenants/${disabledTenant}/app-grants`, { appId: enabledApp }).expect(200)
    assert.equal(restored.body.data.outcome, 'restored')
    assert.equal(restored.body.data.id, grantId)
  })

  it('AC-13/AC-14: both list directions derive currentEffective identically to the pure function', async () => {
    const acme = await context.insertTenant('acme')
    const beta = await context.insertTenant('beta', { status: 'disabled' })
    const bpc = await context.insertApp('bpc')
    const erp = await context.insertApp('erp', { status: 'disabled' })
    await context.insertGrant(acme, bpc)
    await context.insertGrant(acme, erp)
    await context.insertGrant(beta, bpc, { status: 'disabled' })

    const byTenant = await api.get(`/api/system/tenants/${acme}/app-grants`).expect(200)
    assert.equal(byTenant.body.data.total, 2)
    assert.deepEqual(byTenant.body.data.items.map((item) => item.currentEffective).sort(), [false, true])

    const byApp = await api.get(`/api/system/apps/${bpc}/app-grants`).expect(200)
    assert.equal(byApp.body.data.total, 2)
    assert.deepEqual(byApp.body.data.items.map((item) => item.status).sort(), ['disabled', 'enabled'])

    const disabledOnly = await api.get(`/api/system/tenants/${acme}/app-grants?status=enabled`).expect(200)
    assert.equal(disabledOnly.body.data.total, 2)

    const rows = await context.query(
      `SELECT g.status AS grant_status, t.status AS tenant_status, a.status AS app_status,
        CASE WHEN t.status = 'enabled' AND a.status = 'enabled' AND g.status = 'enabled' THEN 1 ELSE 0 END AS current_effective
       FROM tenant_app_grants g
       JOIN tenants t ON t.id = g.tenant_id JOIN apps a ON a.id = g.app_id`
    )
    for (const row of rows) {
      assert.equal(Number(row.current_effective) === 1, isGrantCurrentlyEffective({
        tenantStatus: row.tenant_status,
        appStatus: row.app_status,
        grantStatus: row.grant_status
      }))
    }
  })

  it('timestamps: grant and app timestamps are stored in UTC with microsecond precision (§14.3.4)', async () => {
    const [zone] = await context.query('SELECT @@session.time_zone AS time_zone')
    assert.equal(zone.time_zone, '+00:00')

    const tenantId = await context.insertTenant('acme')
    const created = await api.post('/api/system/apps', { code: 'utc-app', name: 'UTC' }).expect(201)
    const appId = created.body.data.id
    const grant = await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(201)

    const appRow = await context.appRow(appId)
    const grantRecord = await context.grantRow(tenantId, appId)
    assert.equal(appRow.created_at.toISOString(), created.body.data.createdAt)
    assert.equal(grantRecord.created_at.toISOString(), grant.body.data.createdAt)
    assert.ok(Date.now() - appRow.created_at.getTime() < 60_000)
    assert.ok(Date.now() - grantRecord.created_at.getTime() < 60_000)

    const updated = await api.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(200)
    assert.ok(updated.body.data.updatedAt > updated.body.data.createdAt)
  })

  it('AC-07/AC-13: grant changes never cascade into other tables and app status leaves grants untouched', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await context.insertGrant(tenantId, appId)
    const before = await context.grantRow(tenantId, appId)

    await api.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(200)
    const after = await context.grantRow(tenantId, appId)
    assert.equal(after.status, before.status)
    assert.equal(after.updated_at.getTime(), before.updated_at.getTime())
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'), 0)

    const listed = await api.get(`/api/system/apps/${appId}/app-grants`).expect(200)
    assert.equal(listed.body.data.items[0].currentEffective, false)
    assert.equal(listed.body.data.items[0].status, 'enabled')
  })

  it('AC-06: no API surface exists for deleting apps or removing grants', async () => {
    const appId = await context.insertApp('bpc')
    const tenantId = await context.insertTenant('acme')
    await context.insertGrant(tenantId, appId)
    assert.equal((await api.post(`/api/system/apps/${appId}`, {}).expect(404)).body.code, 4040)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM apps'), 1)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grants'), 1)
  })

  it('AC-10: the unique key rejects a duplicate grant inserted directly by SQL', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(201)
    await assert.rejects(
      context.query(
        'INSERT INTO tenant_app_grants (tenant_id, app_id, status) VALUES (?, ?, ?)',
        [tenantId, appId, 'enabled']
      ),
      (error) => error.errno === 1062
    )
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grants'), 1)
  })

  it('AC-16: group membership and group status changes never touch grants, effectiveness or grant audits', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const secondAppId = await context.insertApp('erp')
    await api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(201)
    await context.insertGrant(tenantId, secondAppId, { status: 'disabled' })

    const snapshot = async () => {
      const grants = await context.query(
        `SELECT id, tenant_id, app_id, status, created_at, updated_at
         FROM tenant_app_grants ORDER BY id`
      )
      const listed = await api.get(`/api/system/tenants/${tenantId}/app-grants`).expect(200)
      return {
        grants: grants.map((row) => ({
          ...row,
          created_at: row.created_at.getTime(),
          updated_at: row.updated_at.getTime()
        })),
        auditCount: await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'),
        effective: listed.body.data.items.map((item) => `${item.app.id}:${item.currentEffective}`).sort()
      }
    }
    const before = await snapshot()
    assert.deepEqual(before.effective, [`${appId}:true`, `${secondAppId}:false`].sort())

    const groupA = (await api.post('/api/system/groups', { code: 'group-a', name: 'Group A' }).expect(201)).body.data.id
    const groupB = (await api.post('/api/system/groups', { code: 'group-b', name: 'Group B' }).expect(201)).body.data.id

    await api.put(`/api/system/tenants/${tenantId}/groups`, { groupIds: [groupA] }).expect(200)
    assert.deepEqual(await snapshot(), before, 'adding membership must not touch grants')

    await api.put(`/api/system/tenants/${tenantId}/groups`, { groupIds: [groupA, groupB] }).expect(200)
    assert.deepEqual(await snapshot(), before, 'replacing memberships must not touch grants')

    await api.put(`/api/system/tenants/${tenantId}/groups`, { groupIds: [] }).expect(200)
    assert.deepEqual(await snapshot(), before, 'removing memberships must not touch grants')

    await api.post(`/api/system/groups/${groupA}/status`, { status: 'disabled' }).expect(200)
    assert.deepEqual(await snapshot(), before, 'disabling a group must not touch grants')
    await api.post(`/api/system/groups/${groupA}/status`, { status: 'enabled' }).expect(200)
    assert.deepEqual(await snapshot(), before, 'enabling a group must not touch grants')

    const unowned = await context.insertTenant('unowned')
    const opened = await api.post(`/api/system/tenants/${unowned}/app-grants`, { appId }).expect(201)
    assert.equal(opened.body.data.outcome, 'created')
    assert.equal(opened.body.data.currentEffective, true)
  })

  it('AC-19: audit write failures roll back every app and grant write path with zero residue', async () => {
    const failAudit = async () => {
      throw new Error('audit insert failed')
    }
    const appAuditApi = context.createApi(context.createServices({
      appAuditRepository: { ...context.repositories.appAuditRepository, insert: failAudit }
    }))
    const grantAuditApi = context.createApi(context.createServices({
      grantAuditRepository: { ...context.repositories.grantAuditRepository, insert: failAudit }
    }))

    const failedCreate = await appAuditApi.post('/api/system/apps', { code: 'rollback-app', name: 'Rollback' }).expect(500)
    assert.equal(failedCreate.body.code, 5000)
    assert.equal(await context.scalar("SELECT COUNT(*) FROM apps WHERE code = 'rollback-app'"), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM app_audit_logs'), 0)

    const appId = await context.insertApp('bpc')
    const appBefore = await context.appRow(appId)
    const failedStatus = await appAuditApi.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(500)
    assert.equal(failedStatus.body.code, 5000)
    const appAfter = await context.appRow(appId)
    assert.equal(appAfter.status, 'enabled')
    assert.equal(appAfter.updated_at.getTime(), appBefore.updated_at.getTime())
    assert.equal(await context.scalar('SELECT COUNT(*) FROM app_audit_logs'), 0)

    const tenantId = await context.insertTenant('acme')
    const failedOpen = await grantAuditApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(500)
    assert.equal(failedOpen.body.code, 5000)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grants'), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'), 0)

    await context.insertGrant(tenantId, appId, { status: 'disabled' })
    const disabledBefore = await context.grantRow(tenantId, appId)
    const failedRestore = await grantAuditApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(500)
    assert.equal(failedRestore.body.code, 5000)
    const stillDisabled = await context.grantRow(tenantId, appId)
    assert.equal(stillDisabled.status, 'disabled')
    assert.equal(stillDisabled.updated_at.getTime(), disabledBefore.updated_at.getTime())
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'), 0)

    await context.query(
      "UPDATE tenant_app_grants SET status = 'enabled' WHERE tenant_id = ? AND app_id = ?", [tenantId, appId]
    )
    const enabledBefore = await context.grantRow(tenantId, appId)
    const failedDisable = await grantAuditApi.post(
      `/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {}
    ).expect(500)
    assert.equal(failedDisable.body.code, 5000)
    const stillEnabled = await context.grantRow(tenantId, appId)
    assert.equal(stillEnabled.status, 'enabled')
    assert.equal(stillEnabled.updated_at.getTime(), enabledBefore.updated_at.getTime())
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'), 0)

    let auditInsertCalls = 0
    const countingGrantAudit = {
      ...context.repositories.grantAuditRepository,
      async insert(...args) {
        auditInsertCalls += 1
        return context.repositories.grantAuditRepository.insert(...args)
      }
    }
    const countingApi = context.createApi(context.createServices({ grantAuditRepository: countingGrantAudit }))
    const unchanged = await countingApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(200)
    assert.equal(unchanged.body.data.outcome, 'unchanged')
    assert.equal(auditInsertCalls, 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs'), 0)
  })
})
