function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

export function createTenantController(tenantService, membershipService = {}) {
  return {
    list: asyncRoute(async (req, res) => {
      const data = await tenantService.list(req.query)
      res.json({ code: 0, message: 'ok', data })
    }),

    detail: asyncRoute(async (req, res) => {
      const data = await tenantService.getById(req.params.id)
      res.json({ code: 0, message: 'ok', data })
    }),

    create: asyncRoute(async (req, res) => {
      const data = await tenantService.create(req.body, req.auth.adminId)
      res.status(201).json({ code: 0, message: 'ok', data })
    }),

    setStatus: asyncRoute(async (req, res) => {
      const data = await tenantService.setStatus(req.params.id, req.body.status, req.auth.adminId)
      res.json({ code: 0, message: 'ok', data })
    }),

    replaceGroups: asyncRoute(async (req, res) => {
      const data = await membershipService.replaceGroups(req.params.id, req.body.groupIds, req.auth.adminId)
      res.json({ code: 0, message: 'ok', data })
    })
  }
}
