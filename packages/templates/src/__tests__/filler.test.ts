import { describe, it, expect } from 'vitest';
import {
  UNSUBSCRIBE_URL_PLACEHOLDER,
  applyUnsubscribeUrl,
} from '@nostr-newsletter/core';
import {
  fillHtmlTemplate,
  processConditionals,
  formatParagraphs,
} from '../compiler/filler';
import {
  compileCustomHtmlTemplate,
  listTemplates,
  getTemplate,
} from '../renderer';
import type { NewsletterRenderContext } from '../types';

describe('HTML Template Slot-Filling Engine (filler.ts)', () => {
  const sampleContext: NewsletterRenderContext = {
    creatorName: 'Satoshi Nakamoto',
    creatorAvatar: 'https://example.com/avatar.png',
    creatorNpub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
    lightningAddress: 'satoshi@nakamoto.org',
    editionNumber: 42,
    dateFormatted: 'September 23, 2026',
    issueTitle: 'The Sovereign Epoch',
    issueSubtitle: 'Decentralized Money and Free Speech',
    accentColor: '#f59e0b',
    unsubscribeUrl: 'https://newsletter.example.com/unsub?id=123',
    currentYear: 2026,
    content: {
      issueTitle: 'The Sovereign Epoch',
      issueSubtitle: 'Decentralized Money and Free Speech',
      editorialIntro: 'First paragraph of reflections.\n\nSecond paragraph of insights.',
      featuredArticles: [
        {
          id: 'art_1',
          title: 'Peer-to-Peer Electronic Cash',
          summary: 'A purely peer-to-peer version of electronic cash would allow online payments.',
          keyTakeaways: ['No financial intermediaries', 'Cryptographic proof instead of trust'],
          readTimeMinutes: 5,
          url: 'https://bitcoin.org/bitcoin.pdf',
        },
      ],
      quickTakes: [
        {
          id: 'qt_1',
          category: 'Bitcoin',
          summary: 'Blocks are arriving on schedule.',
        },
      ],
      mediaHighlights: [
        {
          id: 'med_1',
          title: 'Genesis Block Documentary',
          description: 'A visual retrospective of the 2009 launch.',
          mediaUrl: 'https://example.com/video.mp4',
          type: 'video',
        },
      ],
      topSupporters: [
        {
          pubkey: '0000000000000000000000000000000000000000000000000000000000000000',
          npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
          name: 'Hal Finney',
          totalSats: 21000,
          comment: 'Running bitcoin',
        },
      ],
      closingThought: 'Stay sovereign and keep verifying.',
    },
  };

  it('correctly processes conditional blocks with processConditionals', () => {
    const template = `
      <!-- IF:HAS_INTRO -->
      <div>Intro is present</div>
      <!-- /IF:HAS_INTRO -->
      <!-- IF:HAS_MEDIA -->
      <div>Media is present</div>
      <!-- /IF:HAS_MEDIA -->
    `;

    const result = processConditionals(template, {
      HAS_INTRO: true,
      HAS_MEDIA: false,
    });

    expect(result).toContain('<div>Intro is present</div>');
    expect(result).not.toContain('<div>Media is present</div>');
    expect(result).not.toContain('<!-- IF:');
    expect(result).not.toContain('<!-- /IF:');
  });

  it('formats multi-paragraph text into styled semantic <p> tags', () => {
    const raw = 'Paragraph one.\n\nParagraph two with\nline break.';
    const formatted = formatParagraphs(raw, 'color: #333;');

    expect(formatted).toContain('<p style="color: #333;">Paragraph one.</p>');
    expect(formatted).toContain('Paragraph two with<br />line break.');
  });

  it('fills all atomic placeholder tokens in a full HTML layout', () => {
    const layout = `
      <!DOCTYPE html>
      <html>
      <head><title>{{issueTitle}}</title></head>
      <body>
        <h1>{{issueTitle}}</h1>
        <h2>{{issueSubtitle}}</h2>
        <p>By {{creatorName}} (Edition #{{editionNumber}}) on {{dateFormatted}}</p>
        <div class="intro">{{editorialIntro}}</div>
        <!-- IF:HAS_ARTICLES -->
        <div class="articles">{{featuredArticles}}</div>
        <!-- /IF:HAS_ARTICLES -->
        <!-- IF:HAS_QUICK_TAKES -->
        <div class="takes">{{quickTakes}}</div>
        <!-- /IF:HAS_QUICK_TAKES -->
        <!-- IF:HAS_MEDIA -->
        <div class="media">{{mediaHighlights}}</div>
        <!-- /IF:HAS_MEDIA -->
        <!-- IF:HAS_SUPPORTERS -->
        <div class="zaps">{{topSupporters}}</div>
        <!-- /IF:HAS_SUPPORTERS -->
        <!-- IF:HAS_CLOSING -->
        <div class="closing">{{closingThought}}</div>
        <!-- /IF:HAS_CLOSING -->
        <a href="{{unsubscribeUrl}}">Unsubscribe</a>
        <p>&copy; {{currentYear}}</p>
      </body>
      </html>
    `;

    const filled = fillHtmlTemplate(layout, sampleContext, { variant: 'bento' });

    expect(filled).toContain('The Sovereign Epoch');
    expect(filled).toContain('Decentralized Money and Free Speech');
    expect(filled).toContain('By Satoshi Nakamoto (Edition #04/09/26) on September 23, 2026');
    expect(filled).toContain('First paragraph of reflections.');
    expect(filled).toContain('Peer-to-Peer Electronic Cash');
    expect(filled).toContain('Blocks are arriving on schedule.');
    expect(filled).toContain('Genesis Block Documentary');
    expect(filled).toContain('Hal Finney');
    expect(filled).toContain('Stay sovereign and keep verifying.');
    expect(filled).toContain('https://newsletter.example.com/unsub?id=123');
    expect(filled).toContain('&copy; 2026');
    expect(filled).not.toContain('{{');
    expect(filled).not.toContain('}}');
  });

  it('prunes empty conditional sections completely when no content exists', () => {
    const emptyContext: NewsletterRenderContext = {
      ...sampleContext,
      content: {
        issueTitle: 'Empty Edition',
        issueSubtitle: 'Nothing to see here',
        editorialIntro: '',
        featuredArticles: [],
        quickTakes: [],
        mediaHighlights: [],
        topSupporters: [],
        closingThought: '',
      },
      lightningAddress: undefined,
    };

    const layout = `
      <div>
        <!-- IF:HAS_INTRO -->
        <section id="intro">{{editorialIntro}}</section>
        <!-- /IF:HAS_INTRO -->
        <!-- IF:HAS_ARTICLES -->
        <section id="articles">{{featuredArticles}}</section>
        <!-- /IF:HAS_ARTICLES -->
        <!-- IF:HAS_MEDIA -->
        <section id="media">{{mediaHighlights}}</section>
        <!-- /IF:HAS_MEDIA -->
        <!-- IF:HAS_CLOSING -->
        <section id="closing">{{closingThought}}</section>
        <!-- /IF:HAS_CLOSING -->
      </div>
    `;

    const filled = fillHtmlTemplate(layout, emptyContext);

    expect(filled).not.toContain('id="intro"');
    expect(filled).not.toContain('id="articles"');
    expect(filled).not.toContain('id="media"');
    expect(filled).not.toContain('id="closing"');
    expect(filled).not.toContain('<section');
  });

  it('sanitizes malicious script and HTML injections in AI content', () => {
    const maliciousContext: NewsletterRenderContext = {
      ...sampleContext,
      creatorName: '<script>alert("hacked")</script>Emre',
      issueTitle: 'XSS Attack <img src="x" onerror="steal()"/>',
      content: {
        issueTitle: 'XSS Attack <img src="x" onerror="steal()"/>',
        issueSubtitle: 'Sub <script>hack()</script>',
        editorialIntro: 'Paragraph <script>alert(1)</script> safe text.',
        featuredArticles: [],
        quickTakes: [],
        mediaHighlights: [],
        topSupporters: [],
        closingThought: '<script>evil()</script>Farewell',
      },
    };

    const layout = '<h1>{{issueTitle}}</h1><h2>{{creatorName}}</h2><div>{{editorialIntro}}</div><p>{{closingThought}}</p>';
    const filled = fillHtmlTemplate(layout, maliciousContext);

    expect(filled).not.toContain('<script>');
    expect(filled).not.toContain('<img src=');
    expect(filled).toContain('&lt;script&gt;');
    expect(filled).toContain('&lt;img');
  });

  it('verifies that all predefined system templates expose full valid htmlLayout', () => {
    const templates = listTemplates();
    expect(templates.length).toBe(4);

    for (const meta of templates) {
      const t = getTemplate(meta.slug);
      expect(t.htmlLayout).toBeDefined();
      expect(t.htmlLayout).toContain('<!DOCTYPE html');
      expect(t.htmlLayout).toContain('{{issueTitle}}');
      expect(t.htmlLayout).toContain('{{footer}}');

      // Verify rendering via fillHtmlTemplate
      const rendered = t.render(sampleContext);
      expect(rendered).toContain('<!DOCTYPE html');
      expect(rendered).toContain('The Sovereign Epoch');
      expect(rendered).toContain('Satoshi Nakamoto');
    }
  });

  it('compiles a custom user-defined HTML template with CSS inlining', () => {
    const customLayout = `
      <!DOCTYPE html>
      <html>
      <head><style>.headline { color: red; font-size: 24px; }</style></head>
      <body>
        <h1 class="headline">{{issueTitle}}</h1>
        <p>By {{creatorName}}</p>
      </body>
      </html>
    `;
    const customCss = '.headline { color: #dc2626; font-weight: bold; }';

    const compiled = compileCustomHtmlTemplate(customLayout, customCss, sampleContext);

    expect(compiled.subject).toBe('The Sovereign Epoch');
    expect(compiled.html).toContain('The Sovereign Epoch');
    expect(compiled.html).toContain('By Satoshi Nakamoto');
    // CSS inlined
    expect(compiled.html).toContain('color: #dc2626');
  });

  it('renders {{header}}, {{footer}}, and {{word}} literally in content without secondary expansion or stripping', () => {
    const decodeBraces = (html: string) => html.replace(/&#123;/g, '{');

    const tokenBearingContext: NewsletterRenderContext = {
      ...sampleContext,
      creatorName: 'Alice {{footer}}',
      issueTitle: 'Templates 101: {{header}} vs {{word}}',
      issueSubtitle: 'Subtitle with {{footer}} and {{custom_slot}}',
      physicalAddress: '123 {{header}} Lane, {{city}}',
      content: {
        issueTitle: 'Templates 101: {{header}} vs {{word}}',
        issueSubtitle: 'Subtitle with {{footer}} and {{custom_slot}}',
        editorialIntro:
          'AI intro mentioning {{footer}}, {{header}}, and literal {{word}} plus $& $$ $1.',
        featuredArticles: [
          {
            id: 'art_tok',
            title: 'Article about {{footer}}',
            summary: 'Use {{header}} and {{unknown_token}} in layouts.',
            keyTakeaways: ['Keep {{word}} intact', 'Never expand {{footer}} twice'],
            readTimeMinutes: 4,
            url: 'https://example.com/post',
          },
        ],
        quickTakes: [
          {
            id: 'qt_tok',
            category: '{{header}}',
            authorName: 'bob_{{word}}',
            summary: 'Note text with {{footer}} and {{mystery}}.',
          },
        ],
        highlights: [
          {
            id: 'hl_tok',
            quote: 'Quote with {{header}} and {{word}}',
            author: 'Carol {{footer}}',
            comment: 'Curator note {{keep_me}}',
          },
        ],
        readingList: [
          {
            id: 'read_tok',
            title: 'Guide to {{header}}',
            summary: 'Covers {{word}} syntax',
            url: 'https://example.com/guide',
          },
        ],
        mediaHighlights: [
          {
            id: 'med_tok',
            title: 'Video {{footer}}',
            description: 'Explains {{word}}',
            mediaUrl: 'https://example.com/v.mp4',
            type: 'video',
          },
        ],
        topSupporters: [
          {
            pubkey: '0000000000000000000000000000000000000000000000000000000000000000',
            npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
            name: 'Dave {{header}}',
            totalSats: 1000,
            comment: 'Zapping {{footer}} and {{word}}!',
          },
        ],
        closingThought: 'Final note with {{header}}, {{footer}}, and {{word}}.',
      },
    };

    const layout = `
      <!DOCTYPE html>
      <html>
      <head><title>{{issueTitle}}</title></head>
      <body>
        {{header}}
        <!-- IF:HAS_INTRO --><div id="intro">{{editorialIntro}}</div><!-- /IF:HAS_INTRO -->
        <!-- IF:HAS_ARTICLES --><div id="articles">{{featuredArticles}}</div><!-- /IF:HAS_ARTICLES -->
        <!-- IF:HAS_QUICK_TAKES --><div id="takes">{{quickTakes}}</div><!-- /IF:HAS_QUICK_TAKES -->
        <!-- IF:HAS_HIGHLIGHTS --><div id="highlights">{{highlights}}</div><!-- /IF:HAS_HIGHLIGHTS -->
        <!-- IF:HAS_CURATED_FEED --><div id="curated">{{curatedFeed}}</div><!-- /IF:HAS_CURATED_FEED -->
        <!-- IF:HAS_MEDIA --><div id="media">{{mediaHighlights}}</div><!-- /IF:HAS_MEDIA -->
        <!-- IF:HAS_SUPPORTERS --><div id="supporters">{{topSupporters}}</div><!-- /IF:HAS_SUPPORTERS -->
        <!-- IF:HAS_CLOSING --><div id="closing">{{closingThought}}</div><!-- /IF:HAS_CLOSING -->
        {{unusedTemplateSlot}}
        {{footer}}
      </body>
      </html>
    `;

    const filled = fillHtmlTemplate(layout, tokenBearingContext, { variant: 'atelier' });

    // Only one header and one footer should be rendered despite {{header}}/{{footer}} appearing throughout content
    const unsubscribeLinks = filled.match(/href="https:\/\/newsletter\.example\.com\/unsub\?id=123"/g) || [];
    expect(unsubscribeLinks).toHaveLength(1);
    const h1Headings = filled.match(/<h1\b/g) || [];
    expect(h1Headings).toHaveLength(1);

    // Unused template slot is cleaned, and all braces in user text are escaped as &#123;
    expect(filled).not.toContain('unusedTemplateSlot');
    expect(filled).not.toContain('{{');
    expect(filled).toContain('&#123;&#123;footer}}');
    expect(filled).toContain('&#123;&#123;header}}');
    expect(filled).toContain('&#123;&#123;word}}');

    // Decoded HTML renders every {{...}} token literally
    const renderedText = decodeBraces(filled);
    expect(renderedText).toContain(
      'AI intro mentioning {{footer}}, {{header}}, and literal {{word}} plus $&amp; $$ $1.'
    );
    expect(renderedText).toContain('Templates 101: {{header}} vs {{word}}');
    expect(renderedText).toContain('Use {{header}} and {{unknown_token}} in layouts.');
    expect(renderedText).toContain('Keep {{word}} intact');
    expect(renderedText).toContain('Note text with {{footer}} and {{mystery}}.');
    expect(renderedText).toContain('Quote with {{header}} and {{word}}');
    expect(renderedText).toContain('Curator note {{keep_me}}');
    expect(renderedText).toContain('Covers {{word}} syntax');
    expect(renderedText).toContain('Explains {{word}}');
    expect(renderedText).toContain('Zapping {{footer}} and {{word}}!');
    expect(renderedText).toContain('Final note with {{header}}, {{footer}}, and {{word}}.');
  });

  it('escapes {{UNSUBSCRIBE_URL}} in user text while keeping the genuine send-time unsubscribe placeholder intact', () => {
    const contextWithPlaceholder: NewsletterRenderContext = {
      ...sampleContext,
      creatorName: 'Creator {{UNSUBSCRIBE_URL}}',
      unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
      content: {
        ...sampleContext.content,
        editorialIntro: 'Include {{UNSUBSCRIBE_URL}} in custom templates.',
      },
    };

    const layout = '<div>{{header}}{{editorialIntro}}{{footer}}</div>';
    const filled = fillHtmlTemplate(layout, contextWithPlaceholder, { variant: 'bento' });

    // Exactly one real {{UNSUBSCRIBE_URL}} merge tag (in the footer <a href="...">)
    expect(filled.match(/\{\{UNSUBSCRIBE_URL\}\}/g)).toHaveLength(1);
    expect(filled).toContain(`href="${UNSUBSCRIBE_URL_PLACEHOLDER}"`);
    expect(filled).toContain('Include &#123;&#123;UNSUBSCRIBE_URL}} in custom templates.');
    expect(filled).toContain('Creator &#123;&#123;UNSUBSCRIBE_URL}}');

    // Send-time substitution replaces only the real link and never leaks the signed URL into body copy
    const personalized = applyUnsubscribeUrl(filled, 'https://example.com/api/public/unsubscribe?sig=secret');
    expect(personalized.match(/sig=secret/g)).toHaveLength(1);
    expect(personalized.replace(/&#123;/g, '{')).toContain(
      'Include {{UNSUBSCRIBE_URL}} in custom templates.'
    );
  });

  it('does not re-expand or delete tokens inside rawHtmlContent or leak Object.prototype properties', () => {
    const rawContext: NewsletterRenderContext = {
      ...sampleContext,
      content: undefined,
      rawHtmlContent: '<p>Raw {{footer}} and {{word}} stay literal</p>',
    };

    const layout = '<div>{{rawHtmlContent}}{{constructor}}{{toString}}</div>{{footer}}';
    const filled = fillHtmlTemplate(layout, rawContext);

    expect(filled).toContain('<p>Raw {{footer}} and {{word}} stay literal</p>');
    expect(filled).not.toContain('function');
    const unsubscribeLinks = filled.match(/href="https:\/\/newsletter\.example\.com\/unsub\?id=123"/g) || [];
    expect(unsubscribeLinks).toHaveLength(1);
  });

  it('escapes braces in formatParagraphs and preserves unused template slots when cleanUnusedPlaceholders is false', () => {
    expect(formatParagraphs('Hello {{footer}} and {brace}')).toBe(
      '<p>Hello &#123;&#123;footer}} and &#123;brace}</p>'
    );

    const layout = '<div>{{issueTitle}} {{keepUnusedSlot}}</div>';
    const filled = fillHtmlTemplate(layout, sampleContext, {
      cleanUnusedPlaceholders: false,
    });
    expect(filled).toContain('The Sovereign Epoch {{keepUnusedSlot}}');
  });
});
