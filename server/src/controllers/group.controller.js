function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

export function createGroupController(groupService) {
  return {
    list: asyncRoute(async (req, res) => {
      const data = await groupService.list(req.query)
      res.json({ code: 0, message: 'ok', data })
    }),

    detail: asyncRoute(async (req, res) => {
      const data = await groupService.getById(req.params.id)
      res.json({ code: 0, message: 'ok', data })
    }),

    create: asyncRoute(async (req, res) => {
      const data = await groupService.create(req.body, req.auth.adminId)
      res.status(201).json({ code: 0, message: 'ok', data })
    }),

    update: asyncRoute(async (req, res) => {
      const data = await groupService.update(req.params.id, req.body, req.auth.adminId)
      res.json({ code: 0, message: 'ok', data })
    }),

    setStatus: asyncRoute(async (req, res) => {
      const data = await groupService.setStatus(req.params.id, req.body.status, req.auth.adminId)
      res.json({ code: 0, message: 'ok', data })
    }),

    listTenants: asyncRoute(async (req, res) => {
      const data = await groupService.listTenants(req.params.id, req.query)
      res.json({ code: 0, message: 'ok', data })
    })
  }
}
