import { GRANT_OUTCOMES } from '../models/app-grant.js'

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

export function createAppGrantController(appGrantService) {
  return {
    listByTenant: asyncRoute(async (req, res) => {
      const data = await appGrantService.listByTenant(req.params.id, req.query)
      res.json({ code: 0, message: 'ok', data })
    }),

    listByApp: asyncRoute(async (req, res) => {
      const data = await appGrantService.listByApp(req.params.id, req.query)
      res.json({ code: 0, message: 'ok', data })
    }),

    ensureEffective: asyncRoute(async (req, res) => {
      const data = await appGrantService.ensureGrantEffective(req.params.id, req.body.appId, req.auth.adminId)
      res.status(data.outcome === GRANT_OUTCOMES.CREATED ? 201 : 200)
        .json({ code: 0, message: 'ok', data })
    }),

    disable: asyncRoute(async (req, res) => {
      const data = await appGrantService.disableGrant(req.params.id, req.params.appId, req.auth.adminId)
      res.json({ code: 0, message: 'ok', data })
    })
  }
}
