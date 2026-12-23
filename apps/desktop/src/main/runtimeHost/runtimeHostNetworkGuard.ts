import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { errorMonitor } from 'node:events'
import { ClientRequest } from 'node:http'

const REQUEST_CREATED = 'http.client.request.created'

// A dependency can leave Node's ClientRequest error event unhandled (including
// HTTPS and WebSocket upgrades). Catch orphaned resets at the request boundary,
// before EventEmitter turns them into process-wide uncaught exceptions.
export function installRuntimeHostNetworkGuard(): () => void {
  const onRequestCreated = (event: unknown): void => {
    const request = (event as { request?: unknown }).request
    if (!(request instanceof ClientRequest)) return

    request.on(errorMonitor, (error: NodeJS.ErrnoException) => {
      if (error?.code !== 'ECONNRESET' || request.listenerCount('error') > 0) return

      // The monitor runs before Node checks whether the error has a listener.
      // Leave library/caller error handlers and their recovery behavior alone.
      request.once('error', () => {
        // Never log the path, query, headers, or raw error from a request.
        console.warn('[runtime-host] Unhandled HTTP request reset (ECONNRESET)')
      })
    })
  }

  subscribe(REQUEST_CREATED, onRequestCreated)
  return () => unsubscribe(REQUEST_CREATED, onRequestCreated)
}
