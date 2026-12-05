import { describe, it, expect } from 'vitest';
import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import {
  sanitizeEmailDocument,
  sanitizeTemplateCss,
  isSafeEmailUrl,
  isDangerousCss,
  hasUnsubscribePlaceholder,
} from '../compiler/document-sanitizer';
import { compileNewsletter } from '../renderer';
import { listTemplates } from '../templates/registry';
import type { TemplateSlug } from '../types';

/** True when the sanitized output still contains anything that can run script in a browser. */
function looksExecutable(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    /<script|<iframe|<object|<embed|<svg|<math|<form|<base|<link|srcdoc/.test(lower) ||
    /[\s/"']on[a-z]+\s*=/.test(lower) ||
    /(href|src|action|background|poster)\s*=\s*["']?\s*(javascript|vbscript|data):/.test(lower)
  );
}

describe('Sanitizer: email documents strip active content', () => {
  const payloads: Array<[string, string]> = [
    ['script element', '<p>Hi</p><script>alert(1)</script>'],
    ['uppercase script', '<SCRIPT SRC=//evil.example/x.js></SCRIPT>'],
    ['nested script evasion', '<scr<script>ipt>alert(1)</scr</script>ipt>'],
    ['onerror handler', '<img src="x.png" onerror="alert(1)">'],
    ['slash-separated handler', '<img/src="x"/onerror=alert(1)>'],
    ['unquoted handler', '<body onload=alert(1)>'],
    ['javascript href', '<a href="javascript:alert(1)">x</a>'],
    ['entity-encoded javascript href', '<a href="jav&#x09;ascript&colon;alert(1)">x</a>'],
    ['decimal-encoded scheme', '<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;:alert(1)">x</a>'],
    ['data html href', '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>'],
    ['vbscript', '<a href="vbscript:msgbox(1)">x</a>'],
    ['iframe srcdoc', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ['svg onload', '<svg onload=alert(1)><circle /></svg>'],
    ['object data', '<object data="javascript:alert(1)"></object>'],
    ['form action', '<form action="javascript:alert(1)"><button>go</button></form>'],
    ['base href hijack', '<base href="https://evil.example/">'],
    ['meta refresh', '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">'],
    ['link stylesheet', '<link rel="stylesheet" href="https://evil.example/x.css">'],
    ['comment closed with --!>', '<!-- x --!><img src=x onerror=alert(1)> -->'],
    ['script inside conditional comment', '<!--[if mso]><script>alert(1)</script><![endif]-->'],
    ['handler inside conditional comment', '<!--[if mso]><img src=x onerror=alert(1)><![endif]-->'],
    ['quoted > in attribute', '<a title=">" onclick="alert(1)">x</a>'],
    ['unterminated tag at end', '<p>ok</p><img src=x onerror=alert(1)'],
  ];

  for (const [label, payload] of payloads) {
    it(`Sanitizer: removes ${label}`, () => {
      const clean = sanitizeEmailDocument(payload);
      expect(looksExecutable(clean)).toBe(false);
    });
  }

  it('Sanitizer: strips dangerous CSS from style attributes and style blocks', () => {
    const clean = sanitizeEmailDocument(
      '<div style="width: expression(alert(1))">a</div>' +
        '<div style="background:url(&#106;avascript:alert(1))">b</div>' +
        '<style>@import url(https://evil.example/x.css); p { color: red }</style>' +
        '<style>p { -moz-binding: url(x.xml#xss) }</style>' +
        '<p style="color: red">kept</p><style>p { color: blue }</style>'
    );
    expect(clean).not.toMatch(/expression|javascript|@import|moz-binding/i);
    expect(clean).toContain('<p style="color: red">kept</p>');
    expect(clean).toContain('<style>p { color: blue }</style>');
  });

  it('Sanitizer: decodes CSS escapes and comments before checking', () => {
    expect(isDangerousCss('width: exp\\72 ession(alert(1))')).toBe(true);
    expect(isDangerousCss('background: url(java/**/script:alert(1))')).toBe(true);
    expect(isDangerousCss('background: url(data:text/html,<script>)')).toBe(true);
    expect(isDangerousCss('background: url(data:image/png;base64,AAAA)')).toBe(false);
    expect(isDangerousCss('color: #333; font-family: Georgia, serif')).toBe(false);
  });

  it('Sanitizer: rejects template CSS that could break out of the style element', () => {
    expect(sanitizeTemplateCss('p { color: red } </style><script>alert(1)</script>')).toBeNull();
    expect(sanitizeTemplateCss('p { color: red }')).toBe('p { color: red }');
  });

  it('Sanitizer: URL allowlist keeps safe schemes, relative URLs and merge tags', () => {
    for (const url of [
      'https://example.com/a?b=1',
      'mailto:a@example.com',
      'lightning:alice@getalby.com',
      'nostr:npub1abc',
      '/relative/path',
      '#top',
      UNSUBSCRIBE_URL_PLACEHOLDER,
      'https://example.com/{{ARTICLE_ID}}',
    ]) {
      expect(isSafeEmailUrl(url)).toBe(true);
    }
    for (const url of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', '{{x}}javascript:alert(1)', 'java{{x}}script:alert(1)', 'file:///etc/passwd']) {
      expect(isSafeEmailUrl(url)).toBe(false);
    }
  });
});

describe('Sanitizer: legitimate email markup survives', () => {
  it('keeps document structure, Outlook conditional comments and the unsubscribe link', () => {
    const doc =
      '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">' +
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml">' +
      '<head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />' +
      '<meta name="viewport" content="width=device-width" /><title>Issue</title>' +
      '<!--[if mso]><style>td { font-family: Arial }</style><![endif]--></head>' +
      '<body><!-- a plain comment --><table role="presentation" width="100%" cellpadding="0"><tr>' +
      '<td align="center" bgcolor="#ffffff"><a href="https://example.com" target="_blank">Read</a>' +
      `<img src="https://cdn.example.com/a.png" alt="A" width="600" /></td></tr></table>` +
      '<!--[if !mso]><!--><div>modern</div><!--<![endif]-->' +
      `<a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a></body></html>`;

    const clean = sanitizeEmailDocument(doc);

    expect(clean.startsWith('<!DOCTYPE html PUBLIC')).toBe(true);
    expect(clean).toContain('<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />');
    expect(clean).toContain('<!--[if mso]><style>td { font-family: Arial }</style><![endif]-->');
    expect(clean).toContain('<!--[if !mso]><!--><div>modern</div><!--<![endif]-->');
    expect(clean).not.toContain('a plain comment');
    expect(clean).toContain('<td align="center" bgcolor="#ffffff">');
    expect(clean).toContain(`<a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a>`);
    expect(hasUnsubscribePlaceholder(clean)).toBe(true);
    // Sanitizing is idempotent.
    expect(sanitizeEmailDocument(clean)).toBe(clean);
  });

  for (const meta of listTemplates()) {
    it(`Sanitizer: the ${meta.slug} template output survives sanitization`, () => {
      const compiled = compileNewsletter(meta.slug as TemplateSlug, {
        creatorName: 'Creator',
        creatorNpub: 'npub1creator',
        editionNumber: 1,
        dateFormatted: 'October 6, 2026',
        issueTitle: 'Issue',
        unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
        currentYear: 2026,
      } as any);

      const clean = sanitizeEmailDocument(compiled.html);
      const count = (html: string, needle: RegExp) => (html.match(needle) || []).length;

      expect(count(clean, /<table/g)).toBe(count(compiled.html, /<table/g));
      expect(count(clean, /<style/g)).toBe(count(compiled.html, /<style/g));
      expect(count(clean, /<!--\[if/g)).toBe(count(compiled.html, /<!--\[if/g));
      expect(count(clean, /<a /g)).toBe(count(compiled.html, /<a /g));
      expect(hasUnsubscribePlaceholder(clean)).toBe(true);
      expect(sanitizeEmailDocument(clean)).toBe(clean);
    });
  }
});
