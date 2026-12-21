function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

export function createAppController(appService) {
  return {
    list: asyncRoute(async (req, res) => {
      const data = await appService.list(req.query)
      res.json({ code: 0, message: 'ok', data })
    }),

    detail: asyncRoute(async (req, res) => {
      const data = await appService.getById(req.params.id)
      res.json({ code: 0, message: 'ok', data })
    }),

    create: asyncRoute(async (req, res) => {
      const data = await appService.create(req.body, req.auth.adminId)
      res.status(201).json({ code: 0, message: 'ok', data })
    }),

    setStatus: asyncRoute(async (req, res) => {
      const data = await appService.setStatus(req.params.id, req.body.status, req.auth.adminId)
      res.json({ code: 0, message: 'ok', data })
    })
  }
}
