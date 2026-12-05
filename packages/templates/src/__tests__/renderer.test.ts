import { describe, it, expect } from 'vitest';
import {
  compileNewsletter,
  renderEmailTemplate,
  previewNewsletter,
  listTemplates,
  getTemplate,
} from '../renderer';
import type { NewsletterRenderContext } from '../types';

describe('Newsletter Compiler & Renderer Pipeline (Hallmark Templates)', () => {
  const context: NewsletterRenderContext = {
    creatorName: 'Alice Nostr',
    editionNumber: 1,
    issueTitle: 'Welcome to Nostr Newsletter',
    issueSubtitle: 'Your weekly decentralized digest',
    unsubscribeUrl: 'https://example.com/unsub',
    currentYear: 2026,
    content: {
      issueTitle: 'Welcome to Nostr Newsletter',
      issueSubtitle: 'Your weekly decentralized digest',
      editorialIntro: 'This is the very first edition.',
      featuredArticles: [],
      quickTakes: [],
      mediaHighlights: [],
      topSupporters: [],
      closingThought: 'Stay tuned!',
    },
  };

  it('compiles a newsletter with inlined CSS, text/plain fallback, and metadata', () => {
    const compiled = compileNewsletter('atelier-magazine', context);

    expect(compiled.subject).toBe('Welcome to Nostr Newsletter');
    expect(compiled.preheader).toBe('Your weekly decentralized digest');
    expect(compiled.html).toContain('<!DOCTYPE html');
    expect(compiled.html).toContain('Welcome to Nostr Newsletter');
    expect(compiled.text).toContain('Welcome to Nostr Newsletter');
    expect(compiled.text).toContain('This is the very first edition.');
  });

  it('renders all 4 registered Hallmark templates without errors', () => {
    const templates = listTemplates();
    expect(templates.length).toBe(4);

    const slugs = templates.map((t) => t.slug);
    expect(slugs).toContain('atelier-magazine');
    expect(slugs).toContain('terminal-signal');
    expect(slugs).toContain('bento-workbench');
    expect(slugs).toContain('riso-indie');

    for (const t of templates) {
      const rendered = renderEmailTemplate(t.slug, context);
      expect(rendered).toContain('Welcome to Nostr Newsletter');
      expect(rendered).toContain('Alice Nostr');
    }
  });

  it('falls back to default template for unknown slug', () => {
    const fallback = getTemplate('non-existent-template' as any);
    expect(fallback.meta.slug).toBe('atelier-magazine');
  });

  it('generates an un-inlined preview HTML string for browser dashboard', () => {
    const preview = previewNewsletter('terminal-signal', context);
    expect(preview).toContain('Welcome to Nostr Newsletter');
    expect(preview).toContain('// DISPATCH_');
  });

  it('renders NIP-05 identifier in footer across template themes when provided', () => {
    const nip05Context: NewsletterRenderContext = {
      ...context,
      creatorName: 'Emre Yılmaz',
      creatorNpub: 'npub1delirehberi00000000000000000000000000000000000000000000000000',
      creatorNip05: 'delirehberi@workouse.com',
    };

    const terminalHtml = renderEmailTemplate('terminal-signal', nip05Context);
    expect(terminalHtml).toContain('delirehberi@workouse.com');
    expect(terminalHtml).toContain('[IDENT:');

    const bentoHtml = renderEmailTemplate('bento-workbench', nip05Context);
    expect(bentoHtml).toContain('delirehberi@workouse.com');
    expect(bentoHtml).toContain('Nostr Identity:');

    const risoHtml = renderEmailTemplate('riso-indie', nip05Context);
    expect(risoHtml).toContain('delirehberi@workouse.com');

    const atelierHtml = renderEmailTemplate('atelier-magazine', nip05Context);
    expect(atelierHtml).toContain('delirehberi@workouse.com');
    expect(atelierHtml).toContain('Published on Nostr:');
  });
});

