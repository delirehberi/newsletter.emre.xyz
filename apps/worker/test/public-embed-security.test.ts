import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { createRouteHarness } from './helpers/route-harness';

const ctx = {} as ExecutionContext;

async function fetchEmbedScript(): Promise<string> {
  const h = createRouteHarness();
  const res = await worker.fetch(new Request('http://localhost/api/public/embed.js'), h.env, ctx);
  expect(res.status).toBe(200);
  return res.text();
}

/** Returns the markup template assigned to `shadowRoot.innerHTML` in the served script. */
function innerHtmlTemplate(script: string): string {
  const start = script.indexOf('this.shadowRoot.innerHTML = `');
  expect(start).toBeGreaterThan(-1);
  const end = script.indexOf('`;', start);
  return script.slice(start, end);
}

describe('Security: embed web component attribute handling (T20)', () => {
  it('Security: host-page attributes are never interpolated into innerHTML markup', async () => {
    const template = innerHtmlTemplate(await fetchEmbedScript());

    for (const name of ['title', 'description', 'placeholder', 'buttonText']) {
      expect(template).not.toContain(`\${${name}}`);
    }
    expect(template).not.toContain('placeholder=');
  });

  it('Security: attributes are assigned through textContent and setAttribute', async () => {
    const script = await fetchEmbedScript();

    expect(script).toContain("getElementById('title-text').textContent = title");
    expect(script).toContain("getElementById('description-text').textContent = description");
    expect(script).toContain("emailInput.setAttribute('placeholder', placeholder)");
    expect(script).toContain('submitBtn.textContent = buttonText');
  });
});
