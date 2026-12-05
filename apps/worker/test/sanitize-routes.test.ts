import { describe, it, expect } from 'vitest';
import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { seedNewsletter, rows } from './helpers/sqlite-d1';

async function call(h: ReturnType<typeof createRouteHarness>, path: string, method: string, body: unknown) {
  const res = await worker.fetch(signedJsonRequest(path, method, h.secretKey, body), h.env, {} as any);
  return { res, json: (await res.json()) as any };
}

const UNSUB_LINK = `<a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a>`;

describe('Sanitizer: user-edited newsletter HTML (T15)', () => {
  it('Sanitizer: PUT with <script> and onerror= saves clean HTML', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId);

    const { res, json } = await call(h, '/api/newsletters/nl_1', 'PUT', {
      htmlContent: `<p>Hello</p><script>alert(1)</script><img src="https://cdn.example.com/a.png" onerror="alert(2)">${UNSUB_LINK}`,
    });

    expect(res.status).toBe(200);
    const [stored] = rows<{ html_content: string }>(h.d1, 'SELECT html_content FROM newsletters');
    expect(stored!.html_content).toBe(`<p>Hello</p><img src="https://cdn.example.com/a.png">${UNSUB_LINK}`);
    expect(json.data.htmlContent).toBe(stored!.html_content);
  });

  it('Sanitizer: rejects a save that removes the unsubscribe placeholder', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId, 'nl_1', `<p>Original</p>${UNSUB_LINK}`);

    const { res, json } = await call(h, '/api/newsletters/nl_1', 'PUT', { htmlContent: '<p>No way out</p>' });

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/unsubscribe link/);
    expect(rows(h.d1, 'SELECT html_content FROM newsletters')).toEqual([{ html_content: `<p>Original</p>${UNSUB_LINK}` }]);
  });

  it('Sanitizer: a placeholder hidden in a javascript: link does not count as an unsubscribe link', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId, 'nl_1', `<p>Original</p>${UNSUB_LINK}`);

    const { res } = await call(h, '/api/newsletters/nl_1', 'PUT', {
      htmlContent: `<a href="javascript:alert(1)//${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a>`,
    });

    expect(res.status).toBe(400);
  });
});

describe('Sanitizer: custom templates (T15)', () => {
  it('Sanitizer: POST stores a sanitized layout and rejects dangerous CSS', async () => {
    const h = createRouteHarness();

    const created = await call(h, '/api/templates', 'POST', {
      name: 'Custom',
      htmlLayout: '<div onclick="alert(1)">{{editorialIntro}}</div><a href="{{unsubscribeUrl}}">Unsubscribe</a><script>x()</script>',
      cssStyles: 'div { color: #333 }',
    });
    expect(created.res.status).toBe(200);
    const [stored] = rows<{ html_layout: string }>(h.d1, 'SELECT html_layout FROM templates');
    expect(stored!.html_layout).toBe('<div>{{editorialIntro}}</div><a href="{{unsubscribeUrl}}">Unsubscribe</a>');

    const badCss = await call(h, '/api/templates', 'POST', {
      name: 'Bad',
      htmlLayout: '<a href="{{unsubscribeUrl}}">Unsubscribe</a>',
      cssStyles: 'div { background: url(javascript:alert(1)) }',
    });
    expect(badCss.res.status).toBe(400);

    const noUnsub = await call(h, '/api/templates', 'POST', {
      name: 'No unsubscribe',
      htmlLayout: '<div>{{editorialIntro}}</div>',
      cssStyles: 'div { color: red }',
    });
    expect(noUnsub.res.status).toBe(400);
    expect(rows(h.d1, 'SELECT id FROM templates')).toHaveLength(1);
  });
});
