import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { app } from '../src/app.js'

describe('application foundation', () => {
  it('returns health status', async () => {
    const response = await request(app).get('/health').expect(200)

    assert.equal(response.body.code, 0)
    assert.equal(response.body.data.status, 'ok')
    assert.equal(response.body.data.service, 'l1-platform')
  })

  it('returns the standard 404 response', async () => {
    const response = await request(app).get('/missing').expect(404)

    assert.deepEqual(response.body, { code: 4040, message: '接口不存在', data: null })
  })
})
