/**
 * Email Template Internationalization (i18n) & Localization Utilities
 *
 * Provides localized UI chrome, section headers, CTAs, footer compliance labels,
 * reading time formatters, and localized date formatting across all 4 Hallmark
 * email templates (Atelier Magazine, Bento Workbench, Riso Indie, Terminal Signal)
 * and the plain-text MIME counterpart.
 */

export type TemplateLocale = 'en' | 'tr' | 'es' | 'de' | 'fr' | 'pt' | 'ja' | 'zh';

export interface TemplateTranslations {
  langAttr: TemplateLocale;
  common: {
    defaultCreatorName: string;
    editionLabel: string;
    readArticle: string;
    readNote: string;
    unsubscribe: string;
    preferences: string;
    managePreferences: string;
    settings: string;
    allRightsReserved: string;
    minReadSuffix: string;
  };
  layout: {
    terminalIntroHeading: string;
    terminalClosingHeading: string;
    bentoIntroHeading: string;
    bentoClosingHeading: string;
    risoIntroHeading: string;
    risoClosingHeading: string;
  };
  header: {
    terminalDispatchPrefix: string;
    terminalStatusActive: string;
    terminalNodeLabel: string;
    bentoCuratedByPrefix: string;
    bentoCuratedBySuffix: string;
  };
  article: {
    atelierKeyTakeaways: string;
    bentoFeaturedBadge: string;
    bentoKeyInsights: string;
    risoSpotlightBadge: string;
    risoQuickPoints: string;
    terminalReadTimePrefix: string;
    terminalKeyFindings: string;
    terminalReadArticle: string;
  };
  quickTakes: {
    atelierSectionTitle: string;
    bentoSectionTitle: string;
    bentoViaPrefix: string;
    bentoViaSuffix: string;
    risoSectionTitle: string;
    terminalSectionTitle: string;
    terminalReadNote: string;
  };
  highlights: {
    defaultSectionTitle: string;
    terminalSectionTitle: string;
    risoSectionTitle: string;
    atelierSourceArticle: string;
    bentoDefaultSource: string;
    bentoReadOriginal: string;
    risoNotePrefix: string;
    risoOpenSource: string;
    terminalViewSource: string;
  };
  curatedFeed: {
    readingListTitle: string;
    defaultReadingItemTitle: string;
    upcomingEventsTitle: string;
    defaultEventItemTitle: string;
    eventDetailsCta: string;
    liveStreamsTitle: string;
    defaultStreamItemTitle: string;
    streamStatusLive: string;
    streamStatusEnded: string;
    streamStatusPlanned: string;
    watchReplayCta: string;
    communityPollsTitle: string;
    defaultPollQuestion: string;
    voteOnNostrCta: string;
    codeReleasesTitle: string;
    defaultProjectName: string;
    repositoryCta: string;
  };
  media: {
    atelierSectionTitle: string;
    atelierAudioEssay: string;
    atelierRecordedLecture: string;
    bentoSectionTitle: string;
    bentoAudioBadge: string;
    bentoImageBadge: string;
    bentoVideoBadge: string;
    risoSectionTitle: string;
    risoAudioBadge: string;
    risoImageBadge: string;
    risoVideoBadge: string;
    terminalSectionTitle: string;
    terminalAudioBadge: string;
    terminalImageBadge: string;
    terminalVideoBadge: string;
    terminalReadNote: string;
  };
  supporters: {
    atelierSectionTitle: string;
    atelierAnonymousReader: string;
    atelierValueForValueHeading: string;
    atelierSendDirectZap: string;
    bentoSectionTitle: string;
    bentoAnonymous: string;
    bentoSupportViaLightning: string;
    bentoSendZap: string;
    risoSectionTitle: string;
    risoIndieFriend: string;
    risoFeedTheZine: string;
    risoZapTheCreator: string;
    terminalSectionTitle: string;
    terminalAnonNode: string;
    terminalLightningEndpoint: string;
    terminalTransmitZap: string;
  };
  footer: {
    atelierPublishedOnNostr: string;
    atelierPublishedIndependently: string;
    atelierPrintedDigitally: string;
    bentoNostrIdentity: string;
    bentoPoweredByPrefix: string;
    bentoPoweredBySuffix: string;
    risoMadeWithLovePrefix: string;
    risoMadeWithLoveSuffix: string;
    risoVolumeLabel: string;
    risoUnsubscribeFromZine: string;
    risoSovereignPublishing: string;
    terminalIdentPrefix: string;
    terminalUnsubscribe: string;
    terminalPreferences: string;
    terminalColophon: string;
  };
  plainText: {
    byAuthorPrefix: string;
    featuredStoriesHeading: string;
    keyTakeawaysHeading: string;
    quickTakesHeading: string;
    highlightsHeading: string;
    inSourcePrefix: string;
    curatorNoteLabel: string;
    sourceLabel: string;
    readingListHeading: string;
    byItemAuthorPrefix: string;
    linkLabel: string;
    upcomingEventsHeading: string;
    locationLinkLabel: string;
    detailsLabel: string;
    liveStreamsHeading: string;
    watchListenLabel: string;
    communityPollsHeading: string;
    codeReleasesHeading: string;
    mediaHighlightsHeading: string;
    topSupportersHeading: string;
    closingReflectionHeading: string;
    zapTheAuthorLabel: string;
  };
}

const INTL_LOCALE_TAGS: Record<TemplateLocale, string> = {
  en: 'en-US',
  tr: 'tr-TR',
  es: 'es-ES',
  de: 'de-DE',
  fr: 'fr-FR',
  pt: 'pt-PT',
  ja: 'ja-JP',
  zh: 'zh-CN',
};

const LANGUAGE_ALIASES: Record<string, TemplateLocale> = {
  en: 'en',
  'en-us': 'en',
  'en-gb': 'en',
  english: 'en',
  tr: 'tr',
  'tr-tr': 'tr',
  turkish: 'tr',
  türkçe: 'tr',
  turkce: 'tr',
  es: 'es',
  'es-es': 'es',
  'es-mx': 'es',
  spanish: 'es',
  español: 'es',
  espanol: 'es',
  de: 'de',
  'de-de': 'de',
  german: 'de',
  deutsch: 'de',
  fr: 'fr',
  'fr-fr': 'fr',
  french: 'fr',
  français: 'fr',
  francais: 'fr',
  pt: 'pt',
  'pt-br': 'pt',
  'pt-pt': 'pt',
  portuguese: 'pt',
  português: 'pt',
  portugues: 'pt',
  ja: 'ja',
  'ja-jp': 'ja',
  japanese: 'ja',
  日本語: 'ja',
  zh: 'zh',
  'zh-cn': 'zh',
  'zh-tw': 'zh',
  chinese: 'zh',
  中文: 'zh',
};

const ENGLISH_MONTHS: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

const TURKISH_MONTHS: Record<string, number> = {
  ocak: 0,
  şubat: 1,
  subat: 1,
  mart: 2,
  nisan: 3,
  mayıs: 4,
  mayis: 4,
  haziran: 5,
  temmuz: 6,
  ağustos: 7,
  agustos: 7,
  eylül: 8,
  eylul: 8,
  ekim: 9,
  kasım: 10,
  kasim: 10,
  aralık: 11,
  aralik: 11,
};

const EN_TRANSLATIONS: TemplateTranslations = {
  langAttr: 'en',
  common: {
    defaultCreatorName: 'Nostr Creator',
    editionLabel: 'Edition',
    readArticle: 'Read Article',
    readNote: 'Read Note',
    unsubscribe: 'Unsubscribe',
    preferences: 'Preferences',
    managePreferences: 'Manage Preferences',
    settings: 'Settings',
    allRightsReserved: 'All rights reserved.',
    minReadSuffix: 'min read',
  },
  layout: {
    terminalIntroHeading: '// TRANSMISSION_OVERVIEW',
    terminalClosingHeading: '// SYSTEM_LOG_FINAL',
    bentoIntroHeading: '✦ Executive Summary',
    bentoClosingHeading: 'Closing Note',
    risoIntroHeading: '★ From the Desk ★',
    risoClosingHeading: '★ Parting Words',
  },
  header: {
    terminalDispatchPrefix: 'DISPATCH',
    terminalStatusActive: '[STATUS: ACTIVE]',
    terminalNodeLabel: 'node:',
    bentoCuratedByPrefix: 'Curated by ',
    bentoCuratedBySuffix: '',
  },
  article: {
    atelierKeyTakeaways: 'Key Takeaways',
    bentoFeaturedBadge: 'Featured',
    bentoKeyInsights: 'Key Insights',
    risoSpotlightBadge: '⚡ Spotlight',
    risoQuickPoints: '✦ Quick Points',
    terminalReadTimePrefix: '// READ_TIME:',
    terminalKeyFindings: '// KEY_FINDINGS',
    terminalReadArticle: 'READ ARTICLE',
  },
  quickTakes: {
    atelierSectionTitle: 'Notable Notes & Observations',
    bentoSectionTitle: '⚡ Quick Takes & Radar',
    bentoViaPrefix: 'via ',
    bentoViaSuffix: '',
    risoSectionTitle: '💬 Community Soundbites',
    terminalSectionTitle: '// TELEMETRY_FEED • SHORT_SIGNALS',
    terminalReadNote: 'READ NOTE',
  },
  highlights: {
    defaultSectionTitle: 'Highlights & Notable Quotes',
    terminalSectionTitle: '[SECTION: HIGHLIGHTS & QUOTES]',
    risoSectionTitle: '✦ HIGHLIGHTS & QUOTES',
    atelierSourceArticle: 'Source Article',
    bentoDefaultSource: 'Source',
    bentoReadOriginal: 'Read Original',
    risoNotePrefix: 'Note:',
    risoOpenSource: 'Open Source',
    terminalViewSource: '[VIEW_SOURCE]',
  },
  curatedFeed: {
    readingListTitle: '📖 Curated Reading & Watchlist',
    defaultReadingItemTitle: 'Curated Article',
    upcomingEventsTitle: '📅 Upcoming Meetups & Calendar',
    defaultEventItemTitle: 'Upcoming Event',
    eventDetailsCta: 'Event Details',
    liveStreamsTitle: '🎙️ Live Streams & Spaces',
    defaultStreamItemTitle: 'Live Broadcast',
    streamStatusLive: 'live',
    streamStatusEnded: 'ended',
    streamStatusPlanned: 'planned',
    watchReplayCta: 'Watch / Replay',
    communityPollsTitle: '🗳️ Community Polls',
    defaultPollQuestion: 'Community Poll',
    voteOnNostrCta: 'Vote on Nostr',
    codeReleasesTitle: '🛠️ Open Source & Code Releases',
    defaultProjectName: 'Project',
    repositoryCta: 'Repository',
  },
  media: {
    atelierSectionTitle: 'Audio & Visual Works',
    atelierAudioEssay: 'AUDIO ESSAY',
    atelierRecordedLecture: 'RECORDED LECTURE / STREAM',
    bentoSectionTitle: 'Featured Media & Streams',
    bentoAudioBadge: '🎙️ Audio',
    bentoImageBadge: '📸 Image',
    bentoVideoBadge: '🎬 Video',
    risoSectionTitle: '📺 Audio & Video Streams',
    risoAudioBadge: '🎙️ AUDIO',
    risoImageBadge: '📸 IMAGE',
    risoVideoBadge: '🎬 VIDEO',
    terminalSectionTitle: '// MEDIA_STREAMS',
    terminalAudioBadge: '[AUDIO]',
    terminalImageBadge: '[IMAGE]',
    terminalVideoBadge: '[VIDEO]',
    terminalReadNote: 'READ NOTE',
  },
  supporters: {
    atelierSectionTitle: 'Patrons & Lightning Supporters',
    atelierAnonymousReader: 'Anonymous Reader',
    atelierValueForValueHeading: 'Value-for-Value: Support via Bitcoin Lightning',
    atelierSendDirectZap: 'Send Direct Zap ⚡',
    bentoSectionTitle: '⚡ Top Supporters This Issue',
    bentoAnonymous: 'Anonymous',
    bentoSupportViaLightning: '⚡ Support this publication via Lightning',
    bentoSendZap: 'Send Zap ⚡',
    risoSectionTitle: '⚡ Zine Supporters & Micro-Zaps',
    risoIndieFriend: 'Indie Friend',
    risoFeedTheZine: '⚡ Feed the Zine with Lightning Micro-Zaps',
    risoZapTheCreator: 'Zap the Creator ⚡',
    terminalSectionTitle: '// ZAP_TELEMETRY_FEED',
    terminalAnonNode: 'anon_node',
    terminalLightningEndpoint: '⚡ LIGHTNING_NODE_ENDPOINT',
    terminalTransmitZap: '[TRANSMIT ZAP ⚡]',
  },
  footer: {
    atelierPublishedOnNostr: 'Published on Nostr:',
    atelierPublishedIndependently: 'Published independently.',
    atelierPrintedDigitally: 'Printed digitally on the open Nostr protocol.',
    bentoNostrIdentity: 'Nostr Identity:',
    bentoPoweredByPrefix: 'Powered by ',
    bentoPoweredBySuffix: '',
    risoMadeWithLovePrefix: 'Made with love by ',
    risoMadeWithLoveSuffix: '',
    risoVolumeLabel: 'Vol.',
    risoUnsubscribeFromZine: 'Unsubscribe from Zine',
    risoSovereignPublishing: '⚡ Sovereign Creator Publishing on Open Protocols',
    terminalIdentPrefix: 'IDENT:',
    terminalUnsubscribe: '[UNSUBSCRIBE]',
    terminalPreferences: '[PREFERENCES]',
    terminalColophon: 'CRYPTOGRAPHICALLY VERIFIED • SOVEREIGN DISPATCH',
  },
  plainText: {
    byAuthorPrefix: 'By ',
    featuredStoriesHeading: 'FEATURED STORIES',
    keyTakeawaysHeading: 'Key Takeaways:',
    quickTakesHeading: 'QUICK TAKES & DISCUSSIONS',
    highlightsHeading: 'HIGHLIGHTS & NOTABLE QUOTES',
    inSourcePrefix: 'in ',
    curatorNoteLabel: 'Curator Note:',
    sourceLabel: 'Source:',
    readingListHeading: 'CURATED READING & WATCH LIST',
    byItemAuthorPrefix: ' by ',
    linkLabel: 'Link:',
    upcomingEventsHeading: 'UPCOMING EVENTS & MEETUPS 📅',
    locationLinkLabel: 'Location / Link:',
    detailsLabel: 'Details:',
    liveStreamsHeading: 'LIVE STREAMS & SPACES 🎙️',
    watchListenLabel: 'Watch/Listen:',
    communityPollsHeading: 'COMMUNITY POLLS 🗳️',
    codeReleasesHeading: 'OPEN SOURCE & CODE RELEASES 🛠️',
    mediaHighlightsHeading: 'MEDIA & HIGHLIGHTS',
    topSupportersHeading: 'TOP ZAP SUPPORTERS ⚡',
    closingReflectionHeading: 'CLOSING REFLECTION',
    zapTheAuthorLabel: '⚡ Zap the author:',
  },
};

const TR_TRANSLATIONS: TemplateTranslations = {
  langAttr: 'tr',
  common: {
    defaultCreatorName: 'Nostr İçerik Üreticisi',
    editionLabel: 'Sayı',
    readArticle: 'Makaleyi Oku',
    readNote: 'Notu Oku',
    unsubscribe: 'Abonelikten Çık',
    preferences: 'Tercihler',
    managePreferences: 'Tercihleri Yönet',
    settings: 'Ayarlar',
    allRightsReserved: 'Tüm hakları saklıdır.',
    minReadSuffix: 'dk okuma',
  },
  layout: {
    terminalIntroHeading: '// YAYIN_ÖZETİ',
    terminalClosingHeading: '// SİSTEM_GÜNLÜĞÜ_SONU',
    bentoIntroHeading: '✦ Yönetici Özeti',
    bentoClosingHeading: 'Kapanış Notu',
    risoIntroHeading: '★ Editörün Masasından ★',
    risoClosingHeading: '★ Son Sözler',
  },
  header: {
    terminalDispatchPrefix: 'YAYIN',
    terminalStatusActive: '[DURUM: AKTİF]',
    terminalNodeLabel: 'düğüm:',
    bentoCuratedByPrefix: '',
    bentoCuratedBySuffix: ' tarafından derlendi',
  },
  article: {
    atelierKeyTakeaways: 'Öne Çıkan Noktalar',
    bentoFeaturedBadge: 'Öne Çıkan',
    bentoKeyInsights: 'Önemli Çıkarımlar',
    risoSpotlightBadge: '⚡ Vitrin',
    risoQuickPoints: '✦ Önemli Noktalar',
    terminalReadTimePrefix: '// OKUMA_SÜRESİ:',
    terminalKeyFindings: '// TEMEL_BULGULAR',
    terminalReadArticle: 'MAKALEYİ OKU',
  },
  quickTakes: {
    atelierSectionTitle: 'Dikkat Çeken Notlar ve Gözlemler',
    bentoSectionTitle: '⚡ Kısa Notlar ve Radar',
    bentoViaPrefix: '',
    bentoViaSuffix: ' aracılığıyla',
    risoSectionTitle: '💬 Topluluktan Kısa Notlar',
    terminalSectionTitle: '// TELEMETRİ_AKIŞI • KISA_SİNYALLER',
    terminalReadNote: 'NOTU OKU',
  },
  highlights: {
    defaultSectionTitle: 'Öne Çıkanlar ve Seçme Alıntılar',
    terminalSectionTitle: '[BÖLÜM: ÖNE ÇIKANLAR VE ALINTILAR]',
    risoSectionTitle: '✦ ÖNE ÇIKANLAR VE ALINTILAR',
    atelierSourceArticle: 'Kaynak Makale',
    bentoDefaultSource: 'Kaynak',
    bentoReadOriginal: 'Orijinalini Oku',
    risoNotePrefix: 'Not:',
    risoOpenSource: 'Kaynağı Aç',
    terminalViewSource: '[KAYNAĞI_GÖR]',
  },
  curatedFeed: {
    readingListTitle: '📖 Seçilmiş Okuma ve İzleme Listesi',
    defaultReadingItemTitle: 'Seçilmiş Makale',
    upcomingEventsTitle: '📅 Yaklaşan Buluşmalar ve Takvim',
    defaultEventItemTitle: 'Yaklaşan Etkinlik',
    eventDetailsCta: 'Etkinlik Detayları',
    liveStreamsTitle: '🎙️ Canlı Yayınlar ve Sohbet Odaları',
    defaultStreamItemTitle: 'Canlı Yayın',
    streamStatusLive: 'canlı',
    streamStatusEnded: 'sona erdi',
    streamStatusPlanned: 'planlandı',
    watchReplayCta: 'İzle / Tekrar',
    communityPollsTitle: '🗳️ Topluluk Anketleri',
    defaultPollQuestion: 'Topluluk Anketi',
    voteOnNostrCta: "Nostr'da Oy Ver",
    codeReleasesTitle: '🛠️ Açık Kaynak ve Kod Sürümleri',
    defaultProjectName: 'Proje',
    repositoryCta: 'Kaynak Kodu',
  },
  media: {
    atelierSectionTitle: 'İşitsel ve Görsel Seçkiler',
    atelierAudioEssay: 'SESLİ DENEME',
    atelierRecordedLecture: 'KAYITLI SUNUM / YAYIN',
    bentoSectionTitle: 'Öne Çıkan Medya ve Yayınlar',
    bentoAudioBadge: '🎙️ Ses',
    bentoImageBadge: '📸 Görsel',
    bentoVideoBadge: '🎬 Video',
    risoSectionTitle: '📺 Ses ve Video Yayınları',
    risoAudioBadge: '🎙️ SES',
    risoImageBadge: '📸 GÖRSEL',
    risoVideoBadge: '🎬 VİDEO',
    terminalSectionTitle: '// MEDYA_AKIŞLARI',
    terminalAudioBadge: '[SES]',
    terminalImageBadge: '[GÖRSEL]',
    terminalVideoBadge: '[VİDEO]',
    terminalReadNote: 'NOTU OKU',
  },
  supporters: {
    atelierSectionTitle: 'Hamiler ve Lightning Destekçileri',
    atelierAnonymousReader: 'Anonim Okur',
    atelierValueForValueHeading: 'Değere Değer: Bitcoin Lightning ile Destekleyin',
    atelierSendDirectZap: 'Doğrudan Zap Gönder ⚡',
    bentoSectionTitle: '⚡ Bu Sayının En Çok Destekleyenleri',
    bentoAnonymous: 'Anonim',
    bentoSupportViaLightning: '⚡ Bu yayını Lightning ile destekleyin',
    bentoSendZap: 'Zap Gönder ⚡',
    risoSectionTitle: "⚡ Dergi Destekçileri ve Mikro-Zap'ler",
    risoIndieFriend: 'Bağımsız Dost',
    risoFeedTheZine: "⚡ Dergiyi Lightning Mikro-Zap'lerle Besleyin",
    risoZapTheCreator: 'Üreticiye Zap Gönder ⚡',
    terminalSectionTitle: '// ZAP_TELEMETRİ_AKIŞI',
    terminalAnonNode: 'anonim_dugum',
    terminalLightningEndpoint: '⚡ LIGHTNING_DÜĞÜM_ADRESİ',
    terminalTransmitZap: '[ZAP GÖNDER ⚡]',
  },
  footer: {
    atelierPublishedOnNostr: "Nostr'da Yayınlandı:",
    atelierPublishedIndependently: 'Bağımsız olarak yayınlanmıştır.',
    atelierPrintedDigitally: 'Açık Nostr protokolü üzerinde dijital olarak basılmıştır.',
    bentoNostrIdentity: 'Nostr Kimliği:',
    bentoPoweredByPrefix: '',
    bentoPoweredBySuffix: ' altyapısıyla',
    risoMadeWithLovePrefix: '',
    risoMadeWithLoveSuffix: ' tarafından sevgiyle hazırlandı',
    risoVolumeLabel: 'Cilt',
    risoUnsubscribeFromZine: 'Dergi Aboneliğinden Çık',
    risoSovereignPublishing: '⚡ Açık Protokoller Üzerinde Bağımsız Yayıncılık',
    terminalIdentPrefix: 'KİMLİK:',
    terminalUnsubscribe: '[ABONELİKTEN ÇIK]',
    terminalPreferences: '[TERCİHLER]',
    terminalColophon: 'KRİPTOGRAFİK OLARAK DOĞRULANMIŞ • BAĞIMSIZ YAYIN',
  },
  plainText: {
    byAuthorPrefix: 'Yazar: ',
    featuredStoriesHeading: 'ÖNE ÇIKAN YAZILAR',
    keyTakeawaysHeading: 'Öne Çıkan Noktalar:',
    quickTakesHeading: 'KISA NOTLAR VE TARTIŞMALAR',
    highlightsHeading: 'ÖNE ÇIKANLAR VE SEÇME ALINTILAR',
    inSourcePrefix: 'Kaynak: ',
    curatorNoteLabel: 'Editör Notu:',
    sourceLabel: 'Kaynak:',
    readingListHeading: 'SEÇİLMİŞ OKUMA VE İZLEME LİSTESİ',
    byItemAuthorPrefix: ' — ',
    linkLabel: 'Bağlantı:',
    upcomingEventsHeading: 'YAKLAŞAN ETKİNLİKLER VE BULUŞMALAR 📅',
    locationLinkLabel: 'Konum / Bağlantı:',
    detailsLabel: 'Detaylar:',
    liveStreamsHeading: 'CANLI YAYINLAR VE SOHBET ODALARI 🎙️',
    watchListenLabel: 'İzle/Dinle:',
    communityPollsHeading: 'TOPLULUK ANKETLERİ 🗳️',
    codeReleasesHeading: 'AÇIK KAYNAK VE KOD SÜRÜMLERİ 🛠️',
    mediaHighlightsHeading: 'MEDYA VE ÖNE ÇIKANLAR',
    topSupportersHeading: 'EN ÇOK DESTEKLEYENLER ⚡',
    closingReflectionHeading: 'KAPANIŞ DÜŞÜNCESİ',
    zapTheAuthorLabel: '⚡ Yazara Zap gönder:',
  },
};

const ES_TRANSLATIONS: TemplateTranslations = {
  ...EN_TRANSLATIONS,
  langAttr: 'es',
  common: {
    ...EN_TRANSLATIONS.common,
    editionLabel: 'Edición',
    readArticle: 'Leer artículo',
    readNote: 'Leer nota',
    unsubscribe: 'Cancelar suscripción',
    preferences: 'Preferencias',
    managePreferences: 'Gestionar preferencias',
    settings: 'Ajustes',
    allRightsReserved: 'Todos los derechos reservados.',
    minReadSuffix: 'min de lectura',
  },
  layout: {
    ...EN_TRANSLATIONS.layout,
    bentoIntroHeading: '✦ Resumen Ejecutivo',
    bentoClosingHeading: 'Nota de Cierre',
    risoIntroHeading: '★ Desde el Escritorio ★',
    risoClosingHeading: '★ Palabras Finales',
  },
  header: {
    ...EN_TRANSLATIONS.header,
    bentoCuratedByPrefix: 'Curado por ',
    bentoCuratedBySuffix: '',
  },
  article: {
    ...EN_TRANSLATIONS.article,
    atelierKeyTakeaways: 'Puntos Clave',
    bentoFeaturedBadge: 'Destacado',
    bentoKeyInsights: 'Ideas Clave',
    risoSpotlightBadge: '⚡ Destacado',
    risoQuickPoints: '✦ Puntos Clave',
    terminalReadArticle: 'LEER ARTÍCULO',
  },
  quickTakes: {
    ...EN_TRANSLATIONS.quickTakes,
    atelierSectionTitle: 'Notas y Observaciones Destacadas',
    bentoSectionTitle: '⚡ Notas Rápidas y Radar',
    bentoViaPrefix: 'vía ',
    risoSectionTitle: '💬 Ecos de la Comunidad',
    terminalReadNote: 'LEER NOTA',
  },
  highlights: {
    ...EN_TRANSLATIONS.highlights,
    defaultSectionTitle: 'Destacados y Citas Notables',
    atelierSourceArticle: 'Artículo Fuente',
    bentoDefaultSource: 'Fuente',
    bentoReadOriginal: 'Leer Original',
    risoNotePrefix: 'Nota:',
    risoOpenSource: 'Abrir Fuente',
  },
  curatedFeed: {
    ...EN_TRANSLATIONS.curatedFeed,
    readingListTitle: '📖 Lecturas y Videos Recomendados',
    upcomingEventsTitle: '📅 Próximos Eventos y Calendario',
    eventDetailsCta: 'Detalles del Evento',
    liveStreamsTitle: '🎙️ Transmisiones en Vivo',
    watchReplayCta: 'Ver / Repetición',
    communityPollsTitle: '🗳️ Encuestas de la Comunidad',
    voteOnNostrCta: 'Votar en Nostr',
    codeReleasesTitle: '🛠️ Código Abierto y Lanzamientos',
    repositoryCta: 'Repositorio',
  },
  supporters: {
    ...EN_TRANSLATIONS.supporters,
    atelierSectionTitle: 'Patrocinadores y Mecenas Lightning',
    atelierValueForValueHeading: 'Valor por Valor: Apoya vía Bitcoin Lightning',
    atelierSendDirectZap: 'Enviar Zap Directo ⚡',
    bentoSectionTitle: '⚡ Principales Mecenas de Esta Edición',
    bentoSupportViaLightning: '⚡ Apoya esta publicación vía Lightning',
    bentoSendZap: 'Enviar Zap ⚡',
  },
  footer: {
    ...EN_TRANSLATIONS.footer,
    atelierPublishedOnNostr: 'Publicado en Nostr:',
    atelierPublishedIndependently: 'Publicado de forma independiente.',
    atelierPrintedDigitally: 'Impreso digitalmente en el protocolo abierto Nostr.',
    bentoNostrIdentity: 'Identidad Nostr:',
  },
};

const DE_TRANSLATIONS: TemplateTranslations = {
  ...EN_TRANSLATIONS,
  langAttr: 'de',
  common: {
    ...EN_TRANSLATIONS.common,
    editionLabel: 'Ausgabe',
    readArticle: 'Artikel lesen',
    readNote: 'Notiz lesen',
    unsubscribe: 'Abmelden',
    preferences: 'Einstellungen',
    managePreferences: 'Einstellungen verwalten',
    settings: 'Einstellungen',
    allRightsReserved: 'Alle Rechte vorbehalten.',
    minReadSuffix: 'Min. Lesezeit',
  },
  layout: {
    ...EN_TRANSLATIONS.layout,
    bentoIntroHeading: '✦ Zusammenfassung',
    bentoClosingHeading: 'Schlusswort',
  },
  header: {
    ...EN_TRANSLATIONS.header,
    bentoCuratedByPrefix: 'Kuratiert von ',
    bentoCuratedBySuffix: '',
  },
  article: {
    ...EN_TRANSLATIONS.article,
    atelierKeyTakeaways: 'Wichtigste Erkenntnisse',
    bentoFeaturedBadge: 'Empfohlen',
    bentoKeyInsights: 'Kernpunkte',
  },
  quickTakes: {
    ...EN_TRANSLATIONS.quickTakes,
    atelierSectionTitle: 'Bemerkenswerte Notizen & Beobachtungen',
    bentoSectionTitle: '⚡ Kurzmeldungen & Radar',
  },
  highlights: {
    ...EN_TRANSLATIONS.highlights,
    defaultSectionTitle: 'Highlights & Bemerkenswerte Zitate',
    atelierSourceArticle: 'Quellartikel',
    bentoReadOriginal: 'Original lesen',
  },
  curatedFeed: {
    ...EN_TRANSLATIONS.curatedFeed,
    readingListTitle: '📖 Lese- & Watchlist',
    codeReleasesTitle: '🛠️ Open Source & Code-Releases',
  },
  supporters: {
    ...EN_TRANSLATIONS.supporters,
    atelierSectionTitle: 'Förderer & Lightning-Unterstützer',
    atelierValueForValueHeading: 'Wert für Wert: Unterstützen via Bitcoin Lightning',
    atelierSendDirectZap: 'Direkten Zap senden ⚡',
    bentoSectionTitle: '⚡ Top-Unterstützer dieser Ausgabe',
  },
  footer: {
    ...EN_TRANSLATIONS.footer,
    atelierPublishedOnNostr: 'Veröffentlicht auf Nostr:',
    atelierPrintedDigitally: 'Digital gedruckt auf dem offenen Nostr-Protokoll.',
    bentoNostrIdentity: 'Nostr-Identität:',
  },
};

const FR_TRANSLATIONS: TemplateTranslations = {
  ...EN_TRANSLATIONS,
  langAttr: 'fr',
  common: {
    ...EN_TRANSLATIONS.common,
    editionLabel: 'Édition',
    readArticle: "Lire l'article",
    readNote: 'Lire la note',
    unsubscribe: 'Se désabonner',
    preferences: 'Préférences',
    managePreferences: 'Gérer les préférences',
    settings: 'Paramètres',
    allRightsReserved: 'Tous droits réservés.',
    minReadSuffix: 'min de lecture',
  },
  layout: {
    ...EN_TRANSLATIONS.layout,
    bentoIntroHeading: '✦ Résumé Exécutif',
    bentoClosingHeading: 'Mot de la Fin',
  },
  header: {
    ...EN_TRANSLATIONS.header,
    bentoCuratedByPrefix: 'Sélectionné par ',
    bentoCuratedBySuffix: '',
  },
  article: {
    ...EN_TRANSLATIONS.article,
    atelierKeyTakeaways: 'Points Clés',
    bentoFeaturedBadge: 'À la Une',
    bentoKeyInsights: 'Idées Clés',
  },
  quickTakes: {
    ...EN_TRANSLATIONS.quickTakes,
    atelierSectionTitle: 'Notes & Observations Marquantes',
    bentoSectionTitle: '⚡ Notes Rapides & Radar',
  },
  highlights: {
    ...EN_TRANSLATIONS.highlights,
    defaultSectionTitle: 'Moments Forts & Citations',
    atelierSourceArticle: 'Article Source',
    bentoReadOriginal: "Lire l'original",
  },
  curatedFeed: {
    ...EN_TRANSLATIONS.curatedFeed,
    readingListTitle: '📖 Lectures & Vidéos Recommandées',
    codeReleasesTitle: '🛠️ Open Source & Versions de Code',
  },
  supporters: {
    ...EN_TRANSLATIONS.supporters,
    atelierSectionTitle: 'Mécènes & Soutiens Lightning',
    atelierValueForValueHeading: 'Valeur pour Valeur : Soutenir via Bitcoin Lightning',
    atelierSendDirectZap: 'Envoyer un Zap Direct ⚡',
    bentoSectionTitle: '⚡ Principaux Soutiens de ce Numéro',
  },
  footer: {
    ...EN_TRANSLATIONS.footer,
    atelierPublishedOnNostr: 'Publié sur Nostr :',
    atelierPrintedDigitally: 'Imprimé numériquement sur le protocole ouvert Nostr.',
    bentoNostrIdentity: 'Identité Nostr :',
  },
};

const PT_TRANSLATIONS: TemplateTranslations = {
  ...EN_TRANSLATIONS,
  langAttr: 'pt',
  common: {
    ...EN_TRANSLATIONS.common,
    editionLabel: 'Edição',
    readArticle: 'Ler artigo',
    readNote: 'Ler nota',
    unsubscribe: 'Cancelar inscrição',
    preferences: 'Preferências',
    managePreferences: 'Gerenciar preferências',
    settings: 'Configurações',
    allRightsReserved: 'Todos os direitos reservados.',
    minReadSuffix: 'min de leitura',
  },
  layout: {
    ...EN_TRANSLATIONS.layout,
    bentoIntroHeading: '✦ Resumo Executivo',
    bentoClosingHeading: 'Nota Final',
  },
  header: {
    ...EN_TRANSLATIONS.header,
    bentoCuratedByPrefix: 'Curadoria de ',
    bentoCuratedBySuffix: '',
  },
  article: {
    ...EN_TRANSLATIONS.article,
    atelierKeyTakeaways: 'Principais Destaques',
    bentoFeaturedBadge: 'Destaque',
    bentoKeyInsights: 'Principais Insights',
  },
  quickTakes: {
    ...EN_TRANSLATIONS.quickTakes,
    atelierSectionTitle: 'Notas e Observações Notáveis',
    bentoSectionTitle: '⚡ Notas Rápidas & Radar',
  },
  highlights: {
    ...EN_TRANSLATIONS.highlights,
    defaultSectionTitle: 'Destaques e Citações Notáveis',
    atelierSourceArticle: 'Artigo Fonte',
    bentoReadOriginal: 'Ler Original',
  },
  curatedFeed: {
    ...EN_TRANSLATIONS.curatedFeed,
    readingListTitle: '📖 Leituras e Vídeos Recomendados',
    codeReleasesTitle: '🛠️ Código Aberto e Lançamentos',
  },
  supporters: {
    ...EN_TRANSLATIONS.supporters,
    atelierSectionTitle: 'Apoiadores & Mecenas Lightning',
    atelierValueForValueHeading: 'Valor por Valor: Apoie via Bitcoin Lightning',
    atelierSendDirectZap: 'Enviar Zap Direto ⚡',
    bentoSectionTitle: '⚡ Principais Apoiadores Desta Edição',
  },
  footer: {
    ...EN_TRANSLATIONS.footer,
    atelierPublishedOnNostr: 'Publicado no Nostr:',
    atelierPrintedDigitally: 'Impresso digitalmente no protocolo aberto Nostr.',
    bentoNostrIdentity: 'Identidade Nostr:',
  },
};

const JA_TRANSLATIONS: TemplateTranslations = {
  ...EN_TRANSLATIONS,
  langAttr: 'ja',
  common: {
    ...EN_TRANSLATIONS.common,
    editionLabel: '号',
    readArticle: '記事を読む',
    readNote: 'ノートを読む',
    unsubscribe: '配信停止',
    preferences: '設定',
    managePreferences: '配信設定を管理',
    settings: '設定',
    allRightsReserved: 'All rights reserved.',
    minReadSuffix: '分で読了',
  },
};

const ZH_TRANSLATIONS: TemplateTranslations = {
  ...EN_TRANSLATIONS,
  langAttr: 'zh',
  common: {
    ...EN_TRANSLATIONS.common,
    editionLabel: '期',
    readArticle: '阅读全文',
    readNote: '查看笔记',
    unsubscribe: '退订',
    preferences: '偏好设置',
    managePreferences: '管理订阅偏好',
    settings: '设置',
    allRightsReserved: '保留所有权利。',
    minReadSuffix: '分钟阅读',
  },
};

const TRANSLATION_REGISTRY: Record<TemplateLocale, TemplateTranslations> = {
  en: EN_TRANSLATIONS,
  tr: TR_TRANSLATIONS,
  es: ES_TRANSLATIONS,
  de: DE_TRANSLATIONS,
  fr: FR_TRANSLATIONS,
  pt: PT_TRANSLATIONS,
  ja: JA_TRANSLATIONS,
  zh: ZH_TRANSLATIONS,
};

/**
 * Resolves an arbitrary language code or name (e.g. "tr", "tr-TR", "Turkish", "Türkçe")
 * to a canonical `TemplateLocale`, defaulting to `"en"`.
 */
export function resolveTemplateLocale(language?: string | null): TemplateLocale {
  if (!language || typeof language !== 'string') return 'en';
  const normalized = language.trim().toLowerCase();
  if (!normalized) return 'en';

  const direct = LANGUAGE_ALIASES[normalized];
  if (direct) return direct;

  const primarySubtag = normalized.split(/[-_]/)[0];
  if (primarySubtag && LANGUAGE_ALIASES[primarySubtag]) {
    return LANGUAGE_ALIASES[primarySubtag];
  }

  return 'en';
}

/**
 * Returns the complete translation dictionary for the requested language.
 */
export function getTemplateTranslations(language?: string | null): TemplateTranslations {
  const locale = resolveTemplateLocale(language);
  return TRANSLATION_REGISTRY[locale] || EN_TRANSLATIONS;
}

/**
 * Attempts to parse a `Date`, epoch number, ISO date string, English date string
 * (e.g. "October 19, 2026"), or Turkish date string (e.g. "19 Ekim 2026") into a valid `Date`.
 */
export function parseNewsletterDate(dateInput?: Date | string | number | null): Date | null {
  if (dateInput === undefined || dateInput === null || dateInput === '') {
    return null;
  }

  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime()) ? null : dateInput;
  }

  if (typeof dateInput === 'number') {
    const ms = dateInput < 1e11 ? dateInput * 1000 : dateInput;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? null : d;
  }

  const trimmed = dateInput.trim();
  if (!trimmed) return null;

  // Match English "Month DD, YYYY" explicitly in UTC to avoid local timezone day-drift
  const englishMatch = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(trimmed);
  if (englishMatch && englishMatch[1] && englishMatch[2] && englishMatch[3]) {
    const monthIndex = ENGLISH_MONTHS[englishMatch[1].toLowerCase()];
    const day = Number(englishMatch[2]);
    const year = Number(englishMatch[3]);
    if (monthIndex !== undefined && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
    }
  }

  // Match Turkish "DD Month YYYY" (e.g. "19 Ekim 2026")
  const turkishMatch = /^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$/.exec(trimmed);
  if (turkishMatch && turkishMatch[1] && turkishMatch[2] && turkishMatch[3]) {
    const day = Number(turkishMatch[1]);
    const monthIndex = TURKISH_MONTHS[turkishMatch[2].toLocaleLowerCase('tr-TR')];
    const year = Number(turkishMatch[3]);
    if (monthIndex !== undefined && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
    }
  }

  // Match ISO YYYY-MM-DD
  const isoDayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDayMatch && isoDayMatch[1] && isoDayMatch[2] && isoDayMatch[3]) {
    const year = Number(isoDayMatch[1]);
    const monthIndex = Number(isoDayMatch[2]) - 1;
    const day = Number(isoDayMatch[3]);
    return new Date(Date.UTC(year, monthIndex, day, 12, 0, 0));
  }

  const fallback = new Date(trimmed);
  return isNaN(fallback.getTime()) ? null : fallback;
}

/**
 * Formats a date input (Date, timestamp, or date string) into the target language's long date format
 * (e.g. "19 Ekim 2026" for `tr`, "October 19, 2026" for `en`).
 * If a custom non-parseable string is passed, it is returned unchanged.
 */
export function formatLocalizedDate(
  dateInput?: Date | string | number | null,
  language?: string | null,
  fallbackFormatted?: string | null
): string {
  const locale = resolveTemplateLocale(language);

  if (typeof dateInput === 'string' && dateInput.trim().length > 0) {
    const trimmed = dateInput.trim();
    // If target locale is English and the caller already supplied a formatted string, preserve it
    if (locale === 'en' && !/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed;
    }
    const parsed = parseNewsletterDate(trimmed);
    if (!parsed) {
      return trimmed;
    }
    return new Intl.DateTimeFormat(INTL_LOCALE_TAGS[locale], {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
  }

  if (dateInput === undefined || dateInput === null || dateInput === '') {
    return fallbackFormatted ? formatLocalizedDate(fallbackFormatted, language) : '';
  }

  const parsed = parseNewsletterDate(dateInput);
  if (!parsed) {
    return fallbackFormatted ? formatLocalizedDate(fallbackFormatted, language) : '';
  }

  // If locale is English and caller passed a custom non-ISO fallbackFormatted string, preserve it
  if (
    locale === 'en' &&
    typeof fallbackFormatted === 'string' &&
    fallbackFormatted.trim().length > 0 &&
    !/^\d{4}-\d{2}-\d{2}/.test(fallbackFormatted.trim())
  ) {
    return fallbackFormatted.trim();
  }

  return new Intl.DateTimeFormat(INTL_LOCALE_TAGS[locale], {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

/**
 * Formats reading time in minutes into a localized human-friendly string
 * (e.g. "2 min read" in English, "2 dk okuma" in Turkish).
 */
export function formatLocalizedReadingTime(minutes: number, language?: string | null): string {
  const rounded = Math.max(1, Math.round(minutes));
  const t = getTemplateTranslations(language);
  return `${rounded} ${t.common.minReadSuffix}`;
}
