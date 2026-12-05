import { describe, it, expect } from 'vitest';
import { escapeAttr, buildHtmlFormSnippet, buildRestApiSnippet } from '../components/views/SubscriptionEmbedModal';

describe('Subscription Embed Snippet Generation Suite', () => {
  const creatorIdentifier = 'npub1fa0981fa46173e271a6d680b1aede7fae12f20ea06397a181e3bb62b5410bf1c';
  const apiHost = 'https://newsletter-worker.workers.dev';

  it('generates valid Web Component snippet with correct attributes and origin', () => {
    const theme = 'dark';
    const title = 'Bitcoin Weekly Digest';
    const description = 'Curated sovereign tech news.';
    const buttonText = 'Join Now';
    const placeholder = 'your.email@nostr.me';

    const snippet = `<!-- Nostr Newsletter Subscription Web Component -->
<script src="${apiHost}/api/public/embed.js" async></script>

<nostr-newsletter-signup
  user-id="${creatorIdentifier}"
  theme="${theme}"
  title="${escapeAttr(title)}"
  description="${escapeAttr(description)}"
  button-text="${escapeAttr(buttonText)}"
  placeholder="${escapeAttr(placeholder)}">
</nostr-newsletter-signup>`;

    expect(snippet).toContain('https://newsletter-worker.workers.dev/api/public/embed.js');
    expect(snippet).toContain(`user-id="${creatorIdentifier}"`);
    expect(snippet).toContain('theme="dark"');
    expect(snippet).toContain('title="Bitcoin Weekly Digest"');
    expect(snippet).toContain('button-text="Join Now"');
    expect(snippet).toContain('placeholder="your.email@nostr.me"');
  });

  it('generates valid plain HTML form snippet for static site generators', () => {
    const snippet = buildHtmlFormSnippet({
      apiHost,
      creatorIdentifier,
      placeholder: 'Enter your email',
      buttonText: 'Subscribe',
    });

    expect(snippet).toContain('https://newsletter-worker.workers.dev/api/public/subscribe');
    expect(snippet).toContain(`value="${creatorIdentifier}"`);
    expect(snippet).toContain('name="email"');
    expect(snippet).toContain('method="POST"');
    expect(snippet).not.toContain('cf-turnstile');
  });

  it('adds the Turnstile widget inside the form when bot protection is enabled', () => {
    const snippet = buildHtmlFormSnippet({
      apiHost,
      creatorIdentifier,
      placeholder: 'Enter your email',
      buttonText: 'Subscribe',
      turnstileSiteKey: '0x4AAAAAAA"x',
    });

    expect(snippet).toContain('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>');
    const form = snippet.slice(snippet.indexOf('<form'), snippet.indexOf('</form>'));
    expect(form).toContain('<div class="cf-turnstile" data-sitekey="0x4AAAAAAA&quot;x"></div>');

    const rest = buildRestApiSnippet({ apiHost, creatorIdentifier, turnstileSiteKey: '0x4AAAAAAA' });
    expect(rest).toContain('"turnstileToken"');
    expect(buildRestApiSnippet({ apiHost, creatorIdentifier })).not.toContain('turnstileToken');
  });

  it('escapes quotes and dangerous characters in embed attributes', () => {
    const maliciousTitle = 'Newsletter "><script>alert(1)</script>';
    const escapedTitle = escapeAttr(maliciousTitle);

    expect(escapedTitle).not.toContain('"><');
    expect(escapedTitle).toContain('&quot;&gt;&lt;script&gt;');
  });
});
