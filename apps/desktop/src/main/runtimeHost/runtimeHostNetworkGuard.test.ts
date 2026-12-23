import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, get } from 'node:http'
import test, { type TestContext } from 'node:test'

import { installRuntimeHostNetworkGuard } from './runtimeHostNetworkGuard.ts'

async function startServer(t: TestContext): Promise<string> {
  const server = createServer((request, response) => {
    if (request.url === '/disconnect') {
      request.socket.destroy()
    } else {
      response.end('ok')
    }
  })
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  return `http://127.0.0.1:${address.port}`
}

test(
  'an unhandled HTTP connection reset does not prevent the next request',
  { timeout: 2000 },
  async (t) => {
    const warn = t.mock.method(console, 'warn', () => {})
    t.after(installRuntimeHostNetworkGuard())
    const baseUrl = await startServer(t)

    await new Promise<void>((resolve) => {
      // events.once() would register an error handler and hide the regression.
      get(`${baseUrl}/disconnect`).once('close', resolve)
    })

    const [response] = await once(get(baseUrl), 'response')
    assert.equal(response.statusCode, 200)
    response.resume()
    assert.equal(warn.mock.callCount(), 1)
  }
)

test('an existing request error handler still receives the reset', { timeout: 2000 }, async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  t.after(installRuntimeHostNetworkGuard())
  const baseUrl = await startServer(t)

  const [error] = await once(get(`${baseUrl}/disconnect`), 'error')
  assert.equal(error.code, 'ECONNRESET')
  assert.equal(warn.mock.callCount(), 0)
})

test('unexpected request errors still throw when the caller has no handler', async (t) => {
  t.after(installRuntimeHostNetworkGuard())
  const baseUrl = await startServer(t)
  const request = get(baseUrl)
  const error = new Error('unexpected application error')
  try {
    assert.throws(
      () => request.emit('error', error),
      (thrown) => thrown === error
    )
  } finally {
    request.on('error', () => {})
    request.destroy()
  }
})
