import { describe, it, expect, vi, beforeEach } from 'vitest';
import { synthesizeNewsletter } from '@nostr-newsletter/core';
import worker from '../src/index';
import { resolveOpenAiCompatibleProvider } from '../src/routes/ai-provider';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { balanceOf, rows } from './helpers/sqlite-d1';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, synthesizeNewsletter: vi.fn() };
});

const mockedSynthesize = vi.mocked(synthesizeNewsletter);

const BASE_URL = 'https://api.example-llm.com/v1';
const MODEL = 'gpt-4o-mini';
const SECRET_KEY = 'sk-test-creator-secret-0123456789';
const STARTING_BALANCE = 1000;

const SYNTHESIS = {
  content: {
    issueTitle: 'Weekly Digest',
    issueSubtitle: 'Notes from the week',
    introduction: 'Hello',
    sections: [],
  },
  tokensUsed: 100,
} as any;

function harness() {
  return createRouteHarness({ balanceCredits: STARTING_BALANCE });
}

function putConfig(h: ReturnType<typeof harness>, body: unknown) {
  return worker.fetch(signedJsonRequest('/api/ai-provider', 'PUT', h.secretKey, body), h.env, {} as any);
}

function getConfig(h: ReturnType<typeof harness>) {
  return worker.fetch(signedJsonRequest('/api/ai-provider', 'GET', h.secretKey), h.env, {} as any);
}

function synthesize(h: ReturnType<typeof harness>) {
  return worker.fetch(
    signedJsonRequest('/api/newsletters/synthesize', 'POST', h.secretKey, {
      modelTier: 'gemini-3.8-flash',
      rawEvents: [],
    }),
    h.env,
    {} as any
  );
}

describe('Security: BYOK AI provider settings', () => {
  beforeEach(() => {
    mockedSynthesize.mockReset();
  });

  it('Security: stores the API key encrypted and never returns it', async () => {
    const h = harness();
    const saved = await putConfig(h, { baseUrl: BASE_URL, model: MODEL, apiKey: SECRET_KEY });
    expect(saved.status).toBe(200);
    const savedBody = await saved.text();
    expect(savedBody).not.toContain(SECRET_KEY);

    const stored = rows<{ encrypted_api_key: string }>(h.d1, 'SELECT encrypted_api_key FROM ai_provider_configs');
    expect(stored).toHaveLength(1);
    expect(stored[0]?.encrypted_api_key).not.toContain(SECRET_KEY);

    const read = await getConfig(h);
    const readBody = (await read.json()) as { data: { baseUrl: string; model: string; hasApiKey: boolean } };
    expect(readBody.data).toMatchObject({ baseUrl: BASE_URL, model: MODEL, hasApiKey: true });
    expect(JSON.stringify(readBody)).not.toContain(SECRET_KEY);
  });

  it('Security: rejects a non-HTTPS or private-network base URL (SSRF guard)', async () => {
    const h = harness();
    for (const baseUrl of ['http://api.example-llm.com/v1', 'https://127.0.0.1:8080/v1', 'https://localhost/v1']) {
      const res = await putConfig(h, { baseUrl, model: MODEL, apiKey: SECRET_KEY });
      expect(res.status, baseUrl).toBe(400);
    }
    expect(rows(h.d1, 'SELECT id FROM ai_provider_configs')).toHaveLength(0);
  });

  it('requires an API key for the first configuration', async () => {
    const h = harness();
    const res = await putConfig(h, { baseUrl: BASE_URL, model: MODEL });
    expect(res.status).toBe(400);
    expect(rows(h.d1, 'SELECT id FROM ai_provider_configs')).toHaveLength(0);
  });

  it('keeps the stored key when an update omits apiKey', async () => {
    const h = harness();
    await putConfig(h, { baseUrl: BASE_URL, model: MODEL, apiKey: SECRET_KEY });
    const updated = await putConfig(h, { baseUrl: 'https://other.example-llm.com/v1/', model: 'llama-3.1-70b' });
    expect(updated.status).toBe(200);

    const provider = await resolveOpenAiCompatibleProvider(h.db, h.userId, h.env);
    expect(provider).toEqual({ baseUrl: 'https://other.example-llm.com/v1', apiKey: SECRET_KEY, model: 'llama-3.1-70b' });
  });

  it('removes the configuration on DELETE', async () => {
    const h = harness();
    await putConfig(h, { baseUrl: BASE_URL, model: MODEL, apiKey: SECRET_KEY });
    const deleted = await worker.fetch(signedJsonRequest('/api/ai-provider', 'DELETE', h.secretKey), h.env, {} as any);
    expect(deleted.status).toBe(200);
    expect(await resolveOpenAiCompatibleProvider(h.db, h.userId, h.env)).toBeNull();
  });
});

describe('BYOK synthesis routing', () => {
  beforeEach(() => {
    mockedSynthesize.mockReset();
    mockedSynthesize.mockResolvedValue(SYNTHESIS);
  });

  it('synthesizes with the creator endpoint and charges no credits', async () => {
    const h = harness();
    await putConfig(h, { baseUrl: BASE_URL, model: MODEL, apiKey: SECRET_KEY });

    const res = await synthesize(h);
    expect(res.status).toBe(200);
    expect(mockedSynthesize).toHaveBeenCalledTimes(1);
    expect(mockedSynthesize.mock.calls[0]?.[1]).toMatchObject({
      openAiCompatible: { baseUrl: BASE_URL, apiKey: SECRET_KEY, model: MODEL },
    });
    expect(balanceOf(h.d1, h.userId)).toBe(STARTING_BALANCE);
  });

  it('falls back to the platform Gemini path and debits credits without a configuration', async () => {
    const h = createRouteHarness({ balanceCredits: STARTING_BALANCE, env: { GEMINI_API_KEY: 'platform-key' } });
    const res = await synthesize(h);
    expect(res.status).toBe(200);
    expect(mockedSynthesize.mock.calls[0]?.[1]).toMatchObject({ apiKey: 'platform-key', openAiCompatible: undefined });
    expect(balanceOf(h.d1, h.userId)).toBeLessThan(STARTING_BALANCE);
  });
});
