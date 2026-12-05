import { createMiddleware } from 'hono/factory';
import type { Bindings, Variables } from '../types';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/**
 * Assigns every request a random ID, exposes it as `c.get('requestId')` and returns it in the
 * X-Request-Id response header, so a generic error shown to a client can be matched to the logs.
 * Client-supplied request IDs are ignored: they would let a caller forge log correlation.
 */
export const requestIdMiddleware = createMiddleware<{
  Bindings: Bindings;
  Variables: Variables;
}>(async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set('requestId', requestId);
  c.header(REQUEST_ID_HEADER, requestId);
  await next();
  // Handlers that return a raw Response bypass the prepared headers above.
  if (!c.res.headers.has(REQUEST_ID_HEADER)) {
    c.res.headers.set(REQUEST_ID_HEADER, requestId);
  }
});
