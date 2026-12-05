import { describe, it, expect, vi, afterEach } from 'vitest';
import worker from '../src/index';
import { createMockDb, createTestEnv, createTestIdentity, signedJsonRequest } from './helpers/mock-env';

const ctx = {} as ExecutionContext;
const INTERNAL_DETAIL = 'D1_ERROR: no such column users.secret_internal_detail';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Security: unhandled errors do not leak internals (T30)', () => {
  it('Security: a throwing route returns a generic message with the request ID, and logs the detail', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { secretKey } = createTestIdentity();
    const mock = createMockDb({
      users: { findFirst: vi.fn().mockRejectedValue(new Error(INTERNAL_DETAIL)) },
    });

    const res = await worker.fetch(
      signedJsonRequest('/api/auth/me', 'GET', secretKey),
      createTestEnv(mock.db),
      ctx
    );

    expect(res.status).toBe(500);
    const requestId = res.headers.get('X-Request-Id');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);

    const text = await res.text();
    expect(text).not.toContain(INTERNAL_DETAIL);
    expect(JSON.parse(text)).toMatchObject({ success: false, error: 'Internal Server Error', requestId });

    const logged = errorLog.mock.calls.map((args) => args.map(String).join(' ')).join('\n');
    expect(logged).toContain(INTERNAL_DETAIL);
    expect(logged).toContain(requestId);
  });

  it('every response carries a distinct X-Request-Id exposed to CORS clients', async () => {
    const first = await worker.fetch(new Request('http://localhost/health'), {} as never, ctx);
    const second = await worker.fetch(new Request('http://localhost/health'), {} as never, ctx);

    expect(first.headers.get('X-Request-Id')).toBeTruthy();
    expect(first.headers.get('X-Request-Id')).not.toBe(second.headers.get('X-Request-Id'));
    expect(first.headers.get('Access-Control-Expose-Headers')).toContain('X-Request-Id');
  });

  it('Security: a client-supplied X-Request-Id is not echoed back', async () => {
    const res = await worker.fetch(
      new Request('http://localhost/health', { headers: { 'X-Request-Id': 'forged-id' } }),
      {} as never,
      ctx
    );

    expect(res.headers.get('X-Request-Id')).not.toBe('forged-id');
  });
});
