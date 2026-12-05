import { describe, it, expect } from 'vitest';
import {
  compileNewsletter,
  resolveTemplateLocale,
  getTemplateTranslations,
  formatLocalizedDate,
  formatLocalizedReadingTime,
  formatReadingTime,
  formatEditionCode,
  type NewsletterRenderContext,
} from '../index';

const FULL_CONTEXT_BASE: NewsletterRenderContext = {
  creatorName: 'Emre Yılmaz',
  creatorAvatar: 'https://example.com/avatar.png',
  creatorNpub: 'npub1example1234567890abcdef',
  creatorNip05: 'emre@workouse.com',
  lightningAddress: 'emre@getalby.com',
  editionNumber: 3,
  dateFormatted: 'October 19, 2026',
  issueDate: '2026-10-19T12:00:00Z',
  issueTitle: 'Nostr Haftalık Bülteni',
  issueSubtitle: 'Merkeziyetsiz protokoller ve özgür yayıncılık',
  unsubscribeUrl: 'https://example.com/unsubscribe',
  managePreferencesUrl: 'https://example.com/preferences',
  currentYear: 2026,
  content: {
    issueTitle: 'Nostr Haftalık Bülteni',
    issueSubtitle: 'Merkeziyetsiz protokoller ve özgür yayıncılık',
    editorialIntro: 'Bu haftanın öne çıkan Nostr gelişmelerine hoş geldiniz.',
    featuredArticles: [
      {
        id: 'art-1',
        title: 'Açık Röleler Üzerinde Yayıncılık',
        summary: 'NIP-23 uzun biçimli içerikler ile sansüre dayanıklı yayıncılık rehberi.',
        keyTakeaways: [
          'NIP-23 makaleleri merkeziyetsiz rölelerde dağıtılır.',
          'Kriptografik imzalar yazar kimliğini doğrular.',
        ],
        readTimeMinutes: 2,
        url: 'https://primal.net/e/naddr1test',
      },
    ],
    quickTakes: [
      {
        id: 'qt-1',
        category: 'Protokol',
        summary: 'NIP-46 uzaktan imzalama donanım cüzdanlarıyla entegre edildi.',
        authorName: 'Alice',
        originalNoteId: 'note1test',
        url: 'https://primal.net/e/note1test',
      },
    ],
    highlights: [
      {
        id: 'hl-1',
        quote: 'Kriptografi, şiddet içermeyen doğrudan eylemin nihai biçimidir.',
        author: 'Satoshi',
        sourceTitle: 'Egemen Mühendis Manifestosu',
        comment: 'Açık standartların neden önemli olduğunu hatırlatıyor.',
        sourceUrl: 'https://primal.net/e/naddr1quote',
      },
    ],
    readingList: [
      {
        id: 'rl-1',
        title: 'Merkeziyetsiz Bülten Mimarisi',
        summary: 'Röle topolojileri üzerine teknik inceleme.',
        author: 'Bob',
        url: 'https://example.com/reading-1',
      },
    ],
    upcomingEvents: [
      {
        id: 'ev-1',
        title: 'Nostr Geliştirici Buluşması',
        date: '2026-10-25',
        location: 'İstanbul',
        description: 'Aylık açık kaynak protokol toplantısı.',
        url: 'https://example.com/event-1',
      },
    ],
    liveStreams: [
      {
        id: 'ls-1',
        title: 'Canlı Röle Tartışması',
        status: 'live',
        summary: 'Ölçeklenebilirlik ve ödeme kanalları.',
        url: 'https://example.com/stream-1',
      },
    ],
    communityPolls: [
      {
        id: 'poll-1',
        question: 'En çok hangi NIP standardını kullanıyorsunuz?',
        options: ['NIP-07', 'NIP-46', 'NIP-57'],
        url: 'https://example.com/poll-1',
      },
    ],
    codeReleases: [
      {
        id: 'code-1',
        repoName: 'nostr-newsletter',
        description: 'v1.4.0 sürümü yayınlandı.',
        url: 'https://github.com/example/nostr-newsletter',
      },
    ],
    mediaHighlights: [
      {
        id: 'media-1',
        title: 'Sıfır Güven Kenar Mimarisi',
        description: '15 dakikalık teknik sunum.',
        mediaUrl: 'https://example.com/video.mp4',
        noteUrl: 'https://primal.net/e/nevent1media',
        type: 'video',
        duration: '15:00',
      },
    ],
    topSupporters: [
      {
        pubkey: 'pub1',
        npub: 'npub1supporter1234567890abcdef',
        name: 'satoshi@bitcoin.org',
        nip05: 'satoshi@bitcoin.org',
        totalSats: 21000,
        comment: 'Harika içerik!',
      },
    ],
    closingThought: 'Gelecek açık protokoller üzerine inşa ediliyor. Haftaya görüşmek üzere!',
  },
};

describe('Email Template i18n & Turkish Localization (NOS-23)', () => {
  it('resolves language codes and human-readable names to canonical TemplateLocale', () => {
    expect(resolveTemplateLocale('tr')).toBe('tr');
    expect(resolveTemplateLocale('tr-TR')).toBe('tr');
    expect(resolveTemplateLocale('Turkish')).toBe('tr');
    expect(resolveTemplateLocale('Türkçe')).toBe('tr');
    expect(resolveTemplateLocale('en')).toBe('en');
    expect(resolveTemplateLocale('en-US')).toBe('en');
    expect(resolveTemplateLocale(undefined)).toBe('en');
    expect(resolveTemplateLocale('unknown-lang')).toBe('en');
  });

  it('formats dates and reading times in Turkish while preserving WW/MM/YY edition codes', () => {
    const trDate = formatLocalizedDate('October 19, 2026', 'tr');
    expect(trDate).toBe('19 Ekim 2026');

    const editionFromTrDate = formatEditionCode(trDate);
    expect(editionFromTrDate).toBe('03/10/26');

    expect(formatReadingTime(2, 'tr')).toBe('2 dk okuma');
    expect(formatLocalizedReadingTime(5, 'tr')).toBe('5 dk okuma');
    expect(formatReadingTime(2, 'en')).toBe('2 min read');
  });

  it('translates all Atelier Magazine static labels into Turkish when language="tr"', () => {
    const compiled = compileNewsletter('atelier-magazine', {
      ...FULL_CONTEXT_BASE,
      language: 'tr',
    });

    // HTML lang attribute
    expect(compiled.html).toContain('lang="tr"');

    // Header & Date (Edition 03/10/26 • October 19, 2026 -> Sayı 03/10/26 • 19 Ekim 2026)
    expect(compiled.html).toContain('Sayı 03/10/26');
    expect(compiled.html).toContain('19 Ekim 2026');
    expect(compiled.html).not.toContain('October 19, 2026');

    // Featured Articles (Key Takeaways, Read Article, 2 min read)
    expect(compiled.html).toContain('Öne Çıkan Noktalar');
    expect(compiled.html).toContain('Makaleyi Oku');
    expect(compiled.html).toContain('2 dk okuma');
    expect(compiled.html).not.toContain('Key Takeaways');
    expect(compiled.html).not.toContain('Read Article');
    expect(compiled.html).not.toContain('2 min read');

    // Quick Takes & Media (Read Note)
    expect(compiled.html).toContain('Dikkat Çeken Notlar ve Gözlemler');
    expect(compiled.html).toContain('Notu Oku');
    expect(compiled.html).not.toContain('Read Note');

    // Highlights & Quotes (Highlights & Notable Quotes, Source Article)
    expect(compiled.html).toContain('Öne Çıkanlar ve Seçme Alıntılar');
    expect(compiled.html).toContain('Kaynak Makale');
    expect(compiled.html).not.toContain('Highlights &amp; Notable Quotes');
    expect(compiled.html).not.toContain('Source Article');

    // Curated Feed (Curated Reading & Watchlist, Open Source & Code Releases)
    expect(compiled.html).toContain('Seçilmiş Okuma ve İzleme Listesi');
    expect(compiled.html).toContain('Açık Kaynak ve Kod Sürümleri');
    expect(compiled.html).not.toContain('Curated Reading &amp; Watchlist');
    expect(compiled.html).not.toContain('Open Source &amp; Code Releases');

    // Supporters (Patrons & Lightning Supporters, Value-for-Value: Support via Bitcoin Lightning, Send Direct Zap)
    expect(compiled.html).toContain('Hamiler ve Lightning Destekçileri');
    expect(compiled.html).toContain('Değere Değer: Bitcoin Lightning ile Destekleyin');
    expect(compiled.html).toContain('Doğrudan Zap Gönder ⚡');
    expect(compiled.html).not.toContain('Patrons &amp; Lightning Supporters');
    expect(compiled.html).not.toContain('Value-for-Value: Support via Bitcoin Lightning');
    expect(compiled.html).not.toContain('Send Direct Zap');

    // Footer (Published on Nostr, Unsubscribe, Printed digitally on the open Nostr protocol.)
    expect(compiled.html).toContain('Nostr&#39;da Yayınlandı:');
    expect(compiled.html).toContain('Abonelikten Çık');
    expect(compiled.html).toContain('Açık Nostr protokolü üzerinde dijital olarak basılmıştır.');
    expect(compiled.html).not.toContain('Published on Nostr');
    expect(compiled.html).not.toContain('>Unsubscribe<');
    expect(compiled.html).not.toContain('Printed digitally on the open Nostr protocol.');
  });

  it('translates all Bento Workbench static labels into Turkish when language="tr"', () => {
    const compiled = compileNewsletter('bento-workbench', {
      ...FULL_CONTEXT_BASE,
      language: 'tr',
    });

    // Header (Curated by, Edition 03/10/26, 19 Ekim 2026)
    expect(compiled.html).toContain('<strong style="color: #0f172a;">Emre Yılmaz</strong> tarafından derlendi');
    expect(compiled.html).toContain('Sayı 03/10/26');
    expect(compiled.html).toContain('19 Ekim 2026');
    expect(compiled.html).not.toContain('Curated by');

    // Layout Chrome (Executive Summary, Closing Note)
    expect(compiled.html).toContain('✦ Yönetici Özeti');
    expect(compiled.html).toContain('Kapanış Notu');
    expect(compiled.html).not.toContain('Executive Summary');
    expect(compiled.html).not.toContain('Closing Note');

    // Article Card (Featured, 2 min read, Key Insights, Read Article)
    expect(compiled.html).toContain('Öne Çıkan');
    expect(compiled.html).toContain('2 dk okuma');
    expect(compiled.html).toContain('Önemli Çıkarımlar');
    expect(compiled.html).toContain('Makaleyi Oku');
    expect(compiled.html).not.toContain('>Featured<');
    expect(compiled.html).not.toContain('Key Insights');

    // Quick Takes (Quick Takes & Radar, Read Note)
    expect(compiled.html).toContain('⚡ Kısa Notlar ve Radar');
    expect(compiled.html).toContain('Notu Oku');
    expect(compiled.html).not.toContain('Quick Takes &amp; Radar');

    // Highlights (Highlights & Notable Quotes, Read Original)
    expect(compiled.html).toContain('Öne Çıkanlar ve Seçme Alıntılar');
    expect(compiled.html).toContain('Orijinalini Oku');
    expect(compiled.html).not.toContain('Read Original');

    // Supporters (Top Supporters This Issue)
    expect(compiled.html).toContain('⚡ Bu Sayının En Çok Destekleyenleri');
    expect(compiled.html).not.toContain('Top Supporters This Issue');

    // Footer (Nostr Identity, Unsubscribe)
    expect(compiled.html).toContain('Nostr Kimliği');
    expect(compiled.html).toContain('Abonelikten Çık');
    expect(compiled.html).not.toContain('Nostr Identity');
  });

  it('translates Riso Indie and Terminal Signal static labels into Turkish when language="tr"', () => {
    const riso = compileNewsletter('riso-indie', {
      ...FULL_CONTEXT_BASE,
      language: 'tr',
    });
    expect(riso.html).toContain('★ Editörün Masasından ★');
    expect(riso.html).toContain('★ Son Sözler');
    expect(riso.html).toContain('⚡ Vitrin');
    expect(riso.html).toContain('Dergi Aboneliğinden Çık');
    expect(riso.html).not.toContain('★ From the Desk ★');
    expect(riso.html).not.toContain('Unsubscribe from Zine');

    const terminal = compileNewsletter('terminal-signal', {
      ...FULL_CONTEXT_BASE,
      language: 'tr',
    });
    expect(terminal.html).toContain('// YAYIN_ÖZETİ');
    expect(terminal.html).toContain('// SİSTEM_GÜNLÜĞÜ_SONU');
    expect(terminal.html).toContain('[ABONELİKTEN ÇIK]');
    expect(terminal.html).not.toContain('// TRANSMISSION_OVERVIEW');
    expect(terminal.html).not.toContain('[UNSUBSCRIBE]');
  });

  it('translates plain-text counterpart labels into Turkish when language="tr"', () => {
    const compiled = compileNewsletter('atelier-magazine', {
      ...FULL_CONTEXT_BASE,
      language: 'tr',
    });

    const t = getTemplateTranslations('tr');
    expect(compiled.text).toContain('Sayı 03/10/26 | 19 Ekim 2026');
    expect(compiled.text).toContain(t.plainText.featuredStoriesHeading);
    expect(compiled.text).toContain('⏱️ 2 dk okuma');
    expect(compiled.text).toContain(t.plainText.keyTakeawaysHeading);
    expect(compiled.text).toContain('Makaleyi Oku: https://primal.net/e/naddr1test');
    expect(compiled.text).toContain('Notu Oku: https://primal.net/e/note1test');
    expect(compiled.text).toContain('Abonelikten Çık: https://example.com/unsubscribe');
  });
});

