import { afterEach, describe, expect, it, vi } from 'vitest';
import { processNostrAuthorEvents } from '../nostr/ingestion';
import { normalizeAiBaseUrl } from './openai-compatible';
import { synthesizeNewsletter } from './synthesizer';

const AUTHOR = 'a'.repeat(64);
const SECRET_KEY = 'sk-test-creator-secret-0123456789';
const BASE_URL = 'https://api.example-llm.com/v1';
const MODEL = 'gpt-4o-mini';

function emptyActivity() {
  return processNostrAuthorEvents(AUTHOR, []);
}

function chatResponse(content: string, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 321 } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Security: AI provider base URL guard', () => {
  it('accepts a public HTTPS endpoint and strips trailing slashes', () => {
    expect(normalizeAiBaseUrl(`${BASE_URL}/`)).toEqual({ ok: true, baseUrl: BASE_URL });
  });

  it.each([
    ['plain HTTP', 'http://api.example-llm.com/v1'],
    ['loopback IPv4', 'https://127.0.0.1/v1'],
    ['private IPv4', 'https://10.0.0.5/v1'],
    ['localhost name', 'https://localhost:8080/v1'],
    ['embedded credentials', 'https://user:pass@api.example-llm.com/v1'],
    ['not a URL', 'api.example-llm.com'],
  ])('rejects %s', (_label, rawUrl) => {
    expect(normalizeAiBaseUrl(rawUrl).ok).toBe(false);
  });
});

describe('Security: OpenAI-compatible synthesis request', () => {
  it('sends the key as a bearer token and refuses redirects', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(chatResponse('not json'));

    await expect(
      synthesizeNewsletter(emptyActivity(), {
        targetLanguage: 'en',
        linkProvider: 'njump',
        openAiCompatible: { baseUrl: BASE_URL, apiKey: SECRET_KEY, model: MODEL },
      })
    ).rejects.toThrow(`Failed to parse JSON response from AI provider (${MODEL})`);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE_URL}/chat/completions`);
    expect(init?.redirect).toBe('error');
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET_KEY}`);
    const body = JSON.parse(String(init?.body)) as { model: string; response_format: { type: string } };
    expect(body.model).toBe(MODEL);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });

  it('Security: error messages from the provider never echo the request body or key', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(`invalid key ${SECRET_KEY}`, { status: 401 })
    );

    const failure = synthesizeNewsletter(emptyActivity(), {
      targetLanguage: 'en',
      linkProvider: 'njump',
      openAiCompatible: { baseUrl: BASE_URL, apiKey: SECRET_KEY, model: MODEL },
    });
    await expect(failure).rejects.toThrow('AI provider responded with HTTP 401 during synthesis');
    await failure.catch((error: Error) => expect(error.message).not.toContain(SECRET_KEY));
  });

  it('reports an empty provider response as an error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(chatResponse(''));

    await expect(
      synthesizeNewsletter(emptyActivity(), {
        targetLanguage: 'en',
        linkProvider: 'njump',
        openAiCompatible: { baseUrl: BASE_URL, apiKey: SECRET_KEY, model: MODEL },
      })
    ).rejects.toThrow(`AI provider (${MODEL}) returned an empty response during synthesis`);
  });
});
