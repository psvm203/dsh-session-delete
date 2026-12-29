/**
 * Host half: one owner-only HTTP route over `ctx.workspaceRegistry.deleteSession()`.
 *
 * The harness owns the deletion itself: it stops running work, takes the write
 * locks, removes the logs of the session and its subagent/side descendants, and
 * updates the workspace, archive and pin state.
 *
 * Harness 0.4.0-rc.1 leaves two jobs to "owners" that do not do them yet, so this
 * plugin does: releasing the live agent of an opened session, and removing the
 * deleted session's projection cache and search index entries.
 */

export const name = 'session-delete-menu'
export const inject = ['webServer', 'workspaceRegistry']

export const ROUTE = '/session-delete-menu/delete'
const MAX_BODY_BYTES = 4096
/** Cordis's key for an effect's diagnostic metadata. */
const EFFECT = Symbol.for('cordis.effect')

/** Harness error class name -> [HTTP status, code the browser half translates]. */
const FAILURES = {
  WorkspaceUnknownSessionError: [404, 'not-found'],
  WorkspaceSessionDeleteOriginError: [409, 'subagent'],
  WorkspaceSessionDeleteUnsupportedError: [501, 'unsupported'],
  WorkspaceSessionReleaseTimeoutError: [409, 'busy'],
  SessionAlreadyOwnedError: [409, 'in-use'],
  WorkspaceSessionDeleteFailedError: [500, 'incomplete'],
}

function send(res, status, body) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return undefined
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

/**
 * Run the agent loop's own teardown for one live agent: it stops the turn, waits
 * for quiescence, flushes and closes the log, and detaches agent and session.
 *
 * Only the agent's creator holds the public disposer, so this finds the same
 * teardown among the effects of the fibers that own the agent. If a later harness
 * registers it differently nothing is released, and the deletion is refused with
 * "in-use" before anything is removed.
 */
async function releaseAgent(ctx, sessionId) {
  const label = `agentLoop.scope(${sessionId})`
  const seen = new Set()
  let fiber = ctx.get('agents')?.get(sessionId)?.ctx?.fiber
  while (fiber && !seen.has(fiber)) {
    seen.add(fiber)
    for (const dispose of fiber._disposables ?? []) {
      if (dispose[EFFECT]?.label === label) return dispose()
    }
    fiber = fiber.parent?.fiber
  }
}

/** Remove derived copies of deleted sessions. Failures are logged: the sessions are already gone. */
async function removeDerivedData(ctx, sessionIds) {
  const attempt = async (what, run) => {
    try {
      await run()
    } catch (error) {
      ctx.logger.warn(`session-delete-menu: cleaning the ${what} failed: ${String(error)}`)
    }
  }
  await attempt('projection cache', async () => {
    const table = ctx.get('storageDomain')?.get('session_projcache')?.table('sessions')
    if (table !== undefined) for (const id of sessionIds) await table.delete(id)
  })
  // The search index drops sessions that left storage, but only when it next
  // updates, which a query triggers. The query text itself does not matter.
  await attempt('search index', async () => {
    const search = ctx.get('sessionSearch')
    if (search === undefined) return
    ctx.get('sessionPersistence')?.drainFlushed()
    await search.search({ query: 'session', limit: 1 })
  })
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx) {
  /** Sessions this plugin is deleting; the stop event below also fires for archiving. */
  const deleting = new Set()

  const handler = async (req, res, peer) => {
    if (peer?.principal?.kind !== 'owner') return send(res, 403, { code: 'forbidden' })
    if (req.method !== 'POST') return send(res, 405, { code: 'bad-request' })
    // A cross-site form cannot send this content type without a CORS preflight.
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(res, 415, { code: 'bad-request' })
    const sessionId = (await readBody(req))?.sessionId
    if (typeof sessionId !== 'string' || sessionId === '') return send(res, 400, { code: 'bad-request' })

    deleting.add(sessionId)
    try {
      const deleted = await ctx.workspaceRegistry.deleteSession(sessionId)
      ctx.logger.info(`session-delete-menu: deleted ${deleted.join(', ')}`)
      send(res, 200, { deleted })
    } catch (error) {
      const [status, code] = FAILURES[error?.name] ?? [500, 'failed']
      ctx.logger.warn(`session-delete-menu: deleting ${sessionId} failed: ${String(error)}`)
      send(res, status, { code })
    } finally {
      deleting.delete(sessionId)
    }
  }

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: ROUTE, handler }),
    'session-delete-menu: delete route',
  )

  // Awaited by the registry before it takes the write locks. Root comes first.
  ctx.on('workspace/session-stop', async ({ sessionIds }) => {
    if (deleting.has(sessionIds[0])) await Promise.all(sessionIds.map(id => releaseAgent(ctx, id)))
  })

  // The harness announces a removal to browsers only when a *live* session is
  // disposed. Announce the others too, so every open window drops the row.
  ctx.on('workspace/session-deleted', async ({ sessionIds }) => {
    for (const id of sessionIds) ctx.emit('api-session/removed', id)
    await removeDerivedData(ctx, sessionIds)
  })
}
