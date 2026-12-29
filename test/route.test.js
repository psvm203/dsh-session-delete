import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { apply, ROUTE } from '../index.js'

const owner = { principal: { kind: 'owner' } }

/** Mount the plugin on a stub context and serve its route over real HTTP. */
async function mount(t, deleteSession, peer = owner, services = {}) {
  let route
  const listeners = {}
  const emitted = []
  const calls = []
  apply({
    get: name => services[name],
    effect: run => run(),
    on: (event, listener) => { listeners[event] = listener },
    emit: (...args) => { emitted.push(args) },
    logger: { info() {}, warn() {} },
    webServer: { register: (value) => { route = value; return () => {} } },
    workspaceRegistry: { deleteSession: async (id) => { calls.push(id); return deleteSession(id) } },
  })
  const server = createServer((req, res) => { void route.handler(req, res, peer) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const post = (body, headers = { 'content-type': 'application/json' }, method = 'POST') =>
    fetch(`http://127.0.0.1:${server.address().port}${ROUTE}`, { method, headers, body })
  return { route, post, calls, emitted, listeners }
}

const failWith = name => () => { throw Object.assign(new Error('internal detail'), { name }) }

test('deletes the requested session and reports every deleted id', async (t) => {
  const { post, calls } = await mount(t, id => [id, 'child'])
  const response = await post('{"sessionId":"a"}')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { deleted: ['a', 'child'] })
  assert.deepEqual(calls, ['a'])
})

test('requires authentication and refuses peers that are not the owner', async (t) => {
  for (const peer of [null, { principal: { kind: 'viewer' } }]) {
    const { route, post, calls } = await mount(t, id => [id], peer)
    assert.equal(route.auth, undefined) // the harness default is "required"
    assert.equal((await post('{"sessionId":"a"}')).status, 403)
    assert.deepEqual(calls, [])
  }
})

test('rejects malformed requests without deleting', async (t) => {
  const { post, calls } = await mount(t, id => [id])
  assert.equal((await post(undefined, {}, 'GET')).status, 405)
  assert.equal((await post('{"sessionId":"a"}', { 'content-type': 'text/plain' })).status, 415)
  for (const body of ['', 'nope', 'null', '{}', '{"sessionId":""}', '{"sessionId":["a"]}', JSON.stringify({ sessionId: 'x'.repeat(5000) })]) {
    assert.equal((await post(body)).status, 400, body.slice(0, 30))
  }
  assert.deepEqual(calls, [])
})

test('maps harness failures to codes without leaking the message', async (t) => {
  const expected = {
    WorkspaceUnknownSessionError: [404, 'not-found'],
    WorkspaceSessionDeleteOriginError: [409, 'subagent'],
    WorkspaceSessionDeleteUnsupportedError: [501, 'unsupported'],
    WorkspaceSessionReleaseTimeoutError: [409, 'busy'],
    SessionAlreadyOwnedError: [409, 'in-use'],
    WorkspaceSessionDeleteFailedError: [500, 'incomplete'],
    TypeError: [500, 'failed'],
  }
  for (const [name, [status, code]] of Object.entries(expected)) {
    const { post } = await mount(t, failWith(name))
    const response = await post('{"sessionId":"a"}')
    assert.equal(response.status, status, name)
    assert.deepEqual(await response.json(), { code }, name)
  }
})

test('announces every deleted session to connected browsers', async (t) => {
  const { listeners, emitted } = await mount(t, id => [id])
  listeners['workspace/session-deleted']({ sessionIds: ['a', 'b'] })
  assert.deepEqual(emitted, [['api-session/removed', 'a'], ['api-session/removed', 'b']])
})

/** An agent whose teardown is registered on its parent fiber, as the agent loop does. */
function agentWithTeardown(id, run) {
  const teardown = Object.assign(() => run(id), { [Symbol.for('cordis.effect')]: { label: `agentLoop.scope(${id})` } })
  const loop = { _disposables: [() => { throw new Error('unrelated effect disposed') }, teardown] }
  return { ctx: { fiber: { _disposables: [], parent: { fiber: loop } } } }
}

test('releases live agents only for its own deletion, not for an archive', async (t) => {
  const released = []
  const agents = new Map(['a', 'child'].map(id => [id, agentWithTeardown(id, value => released.push(value))]))
  const mounted = await mount(t, async (id) => {
    await mounted.listeners['workspace/session-stop']({ sessionIds: [id, 'child', 'cold'] })
    return [id]
  }, owner, { agents })
  await mounted.listeners['workspace/session-stop']({ sessionIds: ['a'] })
  assert.deepEqual(released, [])
  assert.equal((await mounted.post('{"sessionId":"a"}')).status, 200)
  assert.deepEqual(released, ['a', 'child'])
  await mounted.listeners['workspace/session-stop']({ sessionIds: ['a'] })
  assert.deepEqual(released, ['a', 'child'])
})

test('removes cached projections and refreshes the search index, tolerating failures', async (t) => {
  const removed = []
  let searches = 0
  const storageDomain = { get: () => ({ table: () => ({ delete: async (id) => { removed.push(id) } }) }) }
  const sessionSearch = { search: async () => { searches++ } }
  const { listeners } = await mount(t, id => [id], owner, { storageDomain, sessionSearch })
  await listeners['workspace/session-deleted']({ sessionIds: ['a', 'b'] })
  assert.deepEqual(removed, ['a', 'b'])
  assert.equal(searches, 1)

  const broken = { get: () => { throw new Error('closed') } }
  const second = await mount(t, id => [id], owner, { storageDomain: broken, sessionSearch })
  await second.listeners['workspace/session-deleted']({ sessionIds: ['a'] })
  assert.equal(searches, 2)
})
