export function healthController(req, res) {
  res.json({
    code: 0,
    message: 'ok',
    data: {
      status: 'ok',
      service: 'l1-platform'
    }
  })
}
