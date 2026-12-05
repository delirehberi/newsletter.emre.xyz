import { describe, it, expect } from 'vitest';
import { parseCss, mergeStyles, inlineCss, splitDeclarations } from '../compiler/inliner';
import { renderEmailTemplate, listTemplates } from '../renderer';
import type { NewsletterRenderContext } from '../types';

const RENDER_CONTEXT: NewsletterRenderContext = {
  creatorName: 'Alice Nostr',
  editionNumber: 1,
  issueTitle: 'Quoting test',
  issueSubtitle: 'Subtitle',
  unsubscribeUrl: 'https://example.com/unsub',
  currentYear: 2026,
  content: {
    issueTitle: 'Quoting test',
    issueSubtitle: 'Subtitle',
    editorialIntro: 'Intro.',
    featuredArticles: [],
    quickTakes: [],
    mediaHighlights: [],
    topSupporters: [],
    closingThought: 'Bye.',
  },
};

/**
 * Strict start-tag grammar: every attribute must be a bare name, or a name
 * with an unquoted, double-quoted or single-quoted value. A corrupted style
 * attribute (a stray quote ending the value early) fails this match.
 */
const WELL_FORMED_START_TAG =
  /^<[a-zA-Z][-a-zA-Z0-9:]*(?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>$/;

function startTags(html: string): string[] {
  return html.match(/<[a-zA-Z][-a-zA-Z0-9:]*(?:[^>"']|"[^"]*"|'[^']*')*>/g) ?? [];
}

describe('CSS Inliner Engine', () => {
  describe('parseCss', () => {
    it('parses tag, class, and ID rules and extracts media queries', () => {
      const css = `
        body { margin: 0; padding: 0; }
        .card { background-color: #ffffff; border-radius: 8px; }
        #header { font-size: 24px; }
        table.container { width: 100%; max-width: 600px; }
        @media (max-width: 600px) {
          .card { width: 100% !important; }
        }
      `;

      const result = parseCss(css);
      expect(result.rules.length).toBeGreaterThanOrEqual(4);
      expect(result.mediaQueries.length).toBe(1);
      expect(result.mediaQueries[0]).toContain('@media (max-width: 600px)');
    });
  });

  describe('mergeStyles', () => {
    it('merges CSS declaration strings with override precedence', () => {
      const base = 'color: red; font-size: 14px;';
      const override = 'color: blue; margin: 0;';
      const merged = mergeStyles(base, override);

      expect(merged).toContain('color: blue');
      expect(merged).toContain('font-size: 14px');
      expect(merged).toContain('margin: 0');
    });
  });

  describe('splitDeclarations', () => {
    it('ignores semicolons inside quotes and parentheses', () => {
      expect(
        splitDeclarations(`font-family: "A;B", serif; background: url(data:image/png;base64,AA); color: red`)
      ).toEqual([
        'font-family: "A;B", serif',
        'background: url(data:image/png;base64,AA)',
        'color: red',
      ]);
    });
  });

  describe('inlineCss quoting', () => {
    it('keeps a single-quoted font-family intact across repeated rule matches', () => {
      const html = '<td class="cell">Hi</td>';
      const css = `td { font-family: Georgia, 'Times New Roman', serif; } .cell { color: #333; }`;
      const result = inlineCss(html, css);

      expect(result).toBe(
        `<td class="cell" style="color: #333; font-family: Georgia, 'Times New Roman', serif;">Hi</td>`
      );
    });

    it('escapes double-quoted values into the double-quoted attribute', () => {
      const result = inlineCss('<p>Hi</p>', 'p { font-family: "Segoe UI", sans-serif; }');

      expect(result).toBe('<p style="font-family: &quot;Segoe UI&quot;, sans-serif;">Hi</p>');
      for (const tag of startTags(result)) expect(tag).toMatch(WELL_FORMED_START_TAG);
    });

    it('merges an existing style containing quotes without truncating it', () => {
      const html = `<div class="card" style="font-family: 'Segoe UI', sans-serif; padding: 4px">x</div>`;
      const result = inlineCss(html, '.card { color: red; }');

      expect(result).toContain(`style="color: red; font-family: 'Segoe UI', sans-serif; padding: 4px;"`);
      for (const tag of startTags(result)) expect(tag).toMatch(WELL_FORMED_START_TAG);
    });

    it('does not double-escape an already escaped existing style', () => {
      const html = '<p style="font-family: &quot;Segoe UI&quot;">x</p>';
      const result = inlineCss(html, 'p { color: red; }');

      expect(result).toBe('<p style="color: red; font-family: &quot;Segoe UI&quot;;">x</p>');
    });

    it('does not treat data-style as the style attribute', () => {
      const result = inlineCss('<p data-style="keep">x</p>', 'p { color: red; }');

      expect(result).toBe('<p data-style="keep" style="color: red;">x</p>');
    });

    it('renders every bundled template with well-formed start tags', () => {
      for (const template of listTemplates()) {
        const html = renderEmailTemplate(template.slug, RENDER_CONTEXT);
        for (const tag of startTags(html)) expect(tag).toMatch(WELL_FORMED_START_TAG);
      }
    });
  });

  describe('inlineCss', () => {
    it('inlines class rules directly into style attributes', () => {
      const html = '<div class="card"><p class="text">Hello</p></div>';
      const css = '.card { background-color: #fff; } .text { color: #333; }';
      const result = inlineCss(html, css);

      expect(result).toContain('style="background-color: #fff;"');
      expect(result).toContain('style="color: #333;"');
    });

    it('merges with existing inline style attributes', () => {
      const html = '<div class="card" style="padding: 10px;">Hello</div>';
      const css = '.card { background-color: #fff; }';
      const result = inlineCss(html, css);

      expect(result).toContain('padding: 10px');
      expect(result).toContain('background-color: #fff');
    });

    it('preserves media queries in head block', () => {
      const html = '<html><head><title>Test</title></head><body><div class="box">Content</div></body></html>';
      const css = '.box { color: black; } @media (prefers-color-scheme: dark) { .box { color: white; } }';
      const result = inlineCss(html, css);

      expect(result).toContain('<style type="text/css">');
      expect(result).toContain('@media (prefers-color-scheme: dark)');
      expect(result).toContain('style="color: black;"');
    });
  });
});
