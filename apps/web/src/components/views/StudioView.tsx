import { useState, useEffect, useRef, useCallback } from 'react';
import { CrossPublishPanel } from '../CrossPublishPanel';
import { DmBroadcastPanel } from '../DmBroadcastPanel';
import {
  Sparkles,
  RefreshCw,
  Eye,
  Code,
  Send,
  Save,
  Trash2,
  Check,
  AlertCircle,
  Smartphone,
  Monitor,
  FileText,
  MessageSquare,
  Video,
  Zap,
  Filter,
  Loader2,
  ChevronDown,
  FolderOpen,
  Plus,
  Quote,
  BookOpen,
  Bookmark,
  Calendar,
  Radio,
  Headphones,
  BarChart2,
  GitBranch,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import {
  fetchAuthorEventsInBrowser,
  NOSTR_LINK_PROVIDERS,
  UNSUBSCRIBE_URL_PLACEHOLDER,
  type GeminiModelName,
  type NostrWebClientProvider,
  type NostrContentType,
  type SignedNostrEvent,
} from '@nostr-newsletter/core';
import {
  compileNewsletter,
  formatLocalizedDate,
  type TemplateSlug,
  type NewsletterRenderContext,
  type NewsletterContent,
} from '@nostr-newsletter/templates';
import type { NewsletterItem } from '../../lib/api';

/** Relay permissions reported by a NIP-07 extension's `getRelays()` (NIP-07 spec). */
interface Nip07RelayPermissions {
  read: boolean;
  write: boolean;
}

/** Optional NIP-07 surface a browser signer extension may inject into `window.nostr`. */
interface Nip07Extension {
  getRelays?: () => Promise<Record<string, Nip07RelayPermissions>>;
}

declare global {
  interface Window {
    nostr?: Nip07Extension;
  }
}

const CONTENT_TYPE_CONFIG: {
  id: NostrContentType;
  label: string;
  kindLabel: string;
  icon: typeof FileText;
  description: string;
}[] = [
  {
    id: 'articles',
    label: 'Articles',
    kindLabel: 'NIP-23',
    icon: FileText,
    description: 'Long-form markdown articles',
  },
  {
    id: 'notes',
    label: 'Notes',
    kindLabel: 'Kind 1',
    icon: MessageSquare,
    description: 'Short posts & commentary',
  },
  {
    id: 'highlights',
    label: 'Highlights',
    kindLabel: 'NIP-84',
    icon: Quote,
    description: 'Quotes & excerpt passages',
  },
  {
    id: 'reading',
    label: 'Reading Lists',
    kindLabel: 'NIP-51',
    icon: BookOpen,
    description: 'Curated articles & reading sets',
  },
  {
    id: 'watching',
    label: 'Watch Lists',
    kindLabel: 'NIP-51',
    icon: Video,
    description: 'Media sets & watch lists',
  },
  {
    id: 'bookmarks',
    label: 'Bookmarks',
    kindLabel: 'NIP-51',
    icon: Bookmark,
    description: 'Saved bookmarks & links',
  },
  {
    id: 'events',
    label: 'Events',
    kindLabel: 'NIP-52',
    icon: Calendar,
    description: 'Calendar events & meetups',
  },
  {
    id: 'livestreams',
    label: 'Live Streams',
    kindLabel: 'NIP-53',
    icon: Radio,
    description: 'Live spaces & broadcast replays',
  },
  {
    id: 'audio',
    label: 'Audio/Podcasts',
    kindLabel: 'NIP-32',
    icon: Headphones,
    description: 'Podcasts & audio sets',
  },
  {
    id: 'polls',
    label: 'Polls',
    kindLabel: 'NIP-69',
    icon: BarChart2,
    description: 'Community voting & polls',
  },
  {
    id: 'git',
    label: 'Git Releases',
    kindLabel: 'NIP-34',
    icon: GitBranch,
    description: 'Open source repos & patches',
  },
  {
    id: 'videos',
    label: 'Videos',
    kindLabel: 'NIP-71',
    icon: Video,
    description: 'Video highlights & reels',
  },
  {
    id: 'zaps',
    label: 'Zaps',
    kindLabel: 'NIP-57',
    icon: Zap,
    description: 'Supporters & micro-tips',
  },
];

const CONTENT_PRESETS: { label: string; types: NostrContentType[] }[] = [
  {
    label: 'All Content',
    types: [
      'articles',
      'notes',
      'videos',
      'zaps',
      'highlights',
      'reading',
      'watching',
      'bookmarks',
      'events',
      'livestreams',
      'audio',
      'polls',
      'git',
    ],
  },
  { label: 'Long-Form Writer', types: ['articles', 'highlights', 'reading'] },
  { label: 'Curator & Digest', types: ['notes', 'highlights', 'reading', 'bookmarks'] },
  { label: 'Media & Community', types: ['videos', 'watching', 'livestreams', 'audio', 'zaps'] },
  { label: 'Events & Meetups', types: ['events', 'livestreams', 'notes'] },
  { label: 'Developer & FOSS', types: ['git', 'articles', 'notes'] },
];

const TEMPLATES: { slug: TemplateSlug; name: string; desc: string; badge?: string; thumbnail: string }[] = [
  { slug: 'atelier-magazine', name: 'Atelier Magazine', desc: 'Editorial luxury layout with warm ivory paper, literary serif typography, and terracotta accents', badge: 'Editorial', thumbnail: '/images/templates/atelier-magazine.png' },
  { slug: 'terminal-signal', name: 'Terminal Signal', desc: 'Atmospheric dark mode terminal aesthetic with monospace typography and phosphor green telemetry', badge: 'Cyber', thumbnail: '/images/templates/terminal-signal.png' },
  { slug: 'bento-workbench', name: 'Bento Workbench', desc: 'Modern-minimal modular bento card layout with crisp typography and structured radar', badge: 'Product', thumbnail: '/images/templates/bento-workbench.png' },
  { slug: 'riso-indie', name: 'Riso Indie Zine', desc: 'Playful tactile print zine layout with warm cream canvas, dashed borders, and cobalt & coral tones', badge: 'Tactile', thumbnail: '/images/templates/riso-indie.png' },
];

const SAMPLE_NEWSLETTER_CONTENT: NewsletterContent = {
  issueTitle: 'Nostr Creator Weekly #42',
  issueSubtitle: 'Decentralized media, lightning micro-zaps, and open protocols',
  editorialIntro:
    'Welcome to this week’s curation across the Nostr ecosystem! From breakthroughs in decentralized media to instant lightning micropayments and sovereign identity, open protocols are accelerating.\n\nIn this edition, we explore new relay architectures, censorship-resistant publishing tools, and top highlights from the community.',
  featuredArticles: [
    {
      id: 'sample-art-1',
      title: 'Building Sovereign Publishing on Open Relays',
      summary:
        'A comprehensive guide to leveraging NIP-23 long-form content, NIP-07 web signers, and encrypted relays for censorship-resistant publishing without centralized gatekeepers.',
      keyTakeaways: [
        'NIP-23 long-form markdown articles are natively distributed across decentralized relay networks.',
        'Cryptographic signatures guarantee author authenticity with zero third-party platform control.',
      ],
      readTimeMinutes: 4,
      url: 'https://primal.net/e/naddr1sample1',
      imageUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
    },
    {
      id: 'sample-art-2',
      title: 'Lightning Micro-Zaps and the Creator Economy',
      summary:
        'Exploring how direct value-for-value micropayments through Nostr Wallet Connect (NWC) and WebLN transform creator monetization with zero platform fees.',
      keyTakeaways: [
        'Sub-second settlement directly to creator lightning addresses.',
        'Audience support without intermediary payment processors or platform cuts.',
      ],
      readTimeMinutes: 3,
      url: 'https://primal.net/e/naddr1sample2',
    },
  ],
  quickTakes: [
    {
      id: 'sample-qt-1',
      category: 'Sovereignty',
      summary: 'NIP-46 remote signing paired with hardware enclaves brings seamless UX without compromising private key custody.',
      authorName: 'Alice @ Sovereign',
      originalNoteId: 'nevent1sample1',
      url: 'https://primal.net/e/nevent1sample1',
    },
    {
      id: 'sample-qt-2',
      category: 'Lightning',
      summary: 'Over 10,000 zap receipts settled in under 400ms today across distributed relays. Value-for-value is scaling.',
      authorName: 'Bob @ Relays',
      originalNoteId: 'nevent1sample2',
      url: 'https://primal.net/e/nevent1sample2',
    },
  ],
  mediaHighlights: [
    {
      id: 'sample-med-1',
      title: 'Deep Dive into Open Protocols & Zero Trust Edge',
      description: 'A 15-minute walkthrough demonstrating how open relays and Cloudflare Workers coordinate global content delivery.',
      mediaUrl: 'https://youtube.com',
      noteUrl: 'https://primal.net/e/nevent1samplemedialink',
      thumbnailUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
      type: 'video',
      duration: '14:20',
    },
  ],
  topSupporters: [
    {
      pubkey: 'samplepubkey1',
      npub: 'npub1satoshi_fan...',
      name: 'satoshi@bitcoin.org',
      nip05: 'satoshi@bitcoin.org',
      totalSats: 21000,
      comment: 'Keep building sovereign tools for creators!',
    },
    {
      pubkey: 'samplepubkey2',
      npub: 'npub1lightning_node...',
      name: 'Lightning Pioneer',
      nip05: 'pioneer@getalby.com',
      totalSats: 10000,
      comment: '⚡⚡ Great digest as always.',
    },
  ],
  highlights: [
    {
      id: 'sample-hl-1',
      quote: 'Cryptography is the ultimate form of non-violent direct action.',
      comment: 'Essential reminder of why open standards and decentralized relays matter.',
      sourceTitle: 'The Sovereign Engineer Manifesto',
      sourceUrl: 'https://primal.net/e/naddr1sample1',
      author: 'Cypherpunk Thinker',
    },
  ],
  readingList: [
    {
      id: 'sample-read-1',
      title: 'Decentralized Micro-Newsletters Architecture Guide',
      summary: 'Deep dive into NIP-23 markdown distribution across censorship-resistant relay topologies.',
      url: 'https://primal.net/e/naddr1sample1',
    },
  ],
  upcomingEvents: [
    {
      id: 'sample-event-1',
      title: 'Global Nostr Dev Roundtable',
      date: '2026-10-15T18:00:00Z',
      location: 'Virtual Voice Relay',
      description: 'Monthly round table discussing open protocol standards and AI agent tooling.',
    },
  ],
  liveStreams: [],
  communityPolls: [],
  codeReleases: [],
  closingThought:
    'The future of the web belongs to open protocols where creators own their identity, data, and direct relationship with their audience. See you in the next edition!',
};

const LANGUAGES = [
  { code: 'en', name: 'English (US)' },
  { code: 'tr', name: 'Turkish (Türkçe)' },
  { code: 'es', name: 'Spanish (Español)' },
  { code: 'de', name: 'German (Deutsch)' },
  { code: 'fr', name: 'French (Français)' },
  { code: 'pt', name: 'Portuguese (Português)' },
  { code: 'ja', name: 'Japanese (日本語)' },
  { code: 'zh', name: 'Chinese (中文)' },
];

interface StudioViewProps {
  initialNewsletterId?: string | null;
}

export function StudioView({ initialNewsletterId }: StudioViewProps = {}) {
  const { client, refreshBalance, pubkey, profile, npub } = useAuth();
  const { setQueryParams } = useRouter();

  const [modelTier, setModelTier] = useState<GeminiModelName>('gemini-3.8-flash');
  const [targetLanguage, setTargetLanguage] = useState<string>('en');
  const [linkProvider, setLinkProvider] = useState<NostrWebClientProvider>('primal');
  const [templateSlug, setTemplateSlug] = useState<TemplateSlug>('atelier-magazine');
  const [sinceDays, setSinceDays] = useState<number>(7);
  const [selectedContentTypes, setSelectedContentTypes] = useState<NostrContentType[]>([
    'articles',
    'notes',
    'videos',
    'zaps',
    'highlights',
    'reading',
    'watching',
    'bookmarks',
    'events',
    'livestreams',
    'audio',
    'polls',
    'git',
  ]);
  const [customInstructions, setCustomInstructions] = useState<string>('');

  const toggleContentType = (type: NostrContentType) => {
    setSelectedContentTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length === 1) return prev; // Keep at least one selected
        return prev.filter((t) => t !== type);
      } else {
        return [...prev, type];
      }
    });
  };

  const isPresetActive = (types: NostrContentType[]) => {
    if (types.length !== selectedContentTypes.length) return false;
    return types.every((t) => selectedContentTypes.includes(t));
  };

  const getFetchButtonLabel = () => {
    for (const preset of CONTENT_PRESETS) {
      if (preset.label !== 'All Content' && isPresetActive(preset.types)) {
        return `Fetch ${preset.label}`;
      }
    }
    if (selectedContentTypes.length === CONTENT_TYPE_CONFIG.length) {
      return 'Fetch All Nostr Activity';
    }
    return `Fetch ${selectedContentTypes.length} Content Types`;
  };

  // Nostr activity state
  const [isFetchingActivity, setIsFetchingActivity] = useState<boolean>(false);
  const [activityStats, setActivityStats] = useState<{
    totalNotes: number;
    totalArticles: number;
    totalVideos: number;
    totalZapsReceived: number;
    totalSatsReceived: number;
    totalHighlights?: number;
    totalCalendarEvents?: number;
    totalLiveStreams?: number;
    totalCuratedSets?: number;
    totalPolls?: number;
    totalGitRepos?: number;
  } | null>(null);
  const [fetchedEvents, setFetchedEvents] = useState<SignedNostrEvent[]>([]);
  const [fetchProgress, setFetchProgress] = useState<{ collected: number; relay: string } | null>(null);

  // Current newsletter working copy
  const [newsletter, setNewsletter] = useState<NewsletterItem | null>(null);
  const [htmlContent, setHtmlContent] = useState<string>('');
  const [textContent, setTextContent] = useState<string>('');
  const [title, setTitle] = useState<string>('Nostr Weekly Digest');

  // UI state
  const [activeTab, setActiveTab] = useState<'preview' | 'html' | 'text'>('preview');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isTestSending, setIsTestSending] = useState<boolean>(false);
  const [testRecipient, setTestRecipient] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [fetchStatusMessage, setFetchStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [synthesisStatusMessage, setSynthesisStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [testSendStatusMessage, setTestSendStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Draft picker & deletion state
  const [recentDrafts, setRecentDrafts] = useState<NewsletterItem[]>([]);
  const [isDraftPickerOpen, setIsDraftPickerOpen] = useState<boolean>(false);
  const [isLoadingDrafts, setIsLoadingDrafts] = useState<boolean>(false);
  const [draftLoadError, setDraftLoadError] = useState<string | null>(null);
  const [deleteDraftTarget, setDeleteDraftTarget] = useState<NewsletterItem | null>(null);
  const [isDeletingDraft, setIsDeletingDraft] = useState<boolean>(false);
  const draftPickerRef = useRef<HTMLDivElement>(null);

  // Helper to compile newsletter given a template slug and content
  const compileForSlug = useCallback(
    (
      slug: TemplateSlug,
      contentData?: NewsletterContent | null,
      issueTitle?: string,
      issueSubtitle?: string,
      rawFallbackHtml?: string,
      languageOverride?: string
    ) => {
      const isSample = !contentData && !rawFallbackHtml;
      const content = contentData || (isSample ? SAMPLE_NEWSLETTER_CONTENT : undefined);
      const effectiveLanguage = languageOverride || newsletter?.targetLanguage || targetLanguage || 'en';
      const issueTimestamp = newsletter?.createdAt ? newsletter.createdAt * 1000 : Date.now();

      const context: NewsletterRenderContext = {
        creatorName: profile?.displayName || profile?.name || profile?.nip05 || 'Nostr Creator',
        creatorAvatar: profile?.picture || undefined,
        creatorNpub: npub || 'npub1nostr...',
        creatorNip05: profile?.nip05 || undefined,
        lightningAddress: profile?.lud16 || undefined,
        editionNumber: newsletter?.editionNumber || 1,
        issueDate: issueTimestamp,
        dateFormatted: formatLocalizedDate(issueTimestamp, effectiveLanguage),
        language: effectiveLanguage,
        issueTitle: issueTitle || (isSample ? SAMPLE_NEWSLETTER_CONTENT.issueTitle : title),
        issueSubtitle: issueSubtitle || (isSample ? SAMPLE_NEWSLETTER_CONTENT.issueSubtitle : newsletter?.subtitle || undefined),
        content,
        rawHtmlContent: !content && rawFallbackHtml ? rawFallbackHtml : undefined,
        unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
        currentYear: new Date().getFullYear(),
      };

      return {
        ...compileNewsletter(slug, context),
        isSample,
      };
    },
    [profile, npub, newsletter, title, targetLanguage]
  );

  // Load drafts on mount or when initialNewsletterId changes
  useEffect(() => {
    let cancelled = false;
    const draftLoadErrorMessage = 'Draft could not be loaded. Please try again.';

    const hydrateDrafts = async () => {
      setIsLoadingDrafts(true);
      setDraftLoadError(null);
      try {
        const res = await client.listNewsletters(1, 10);
        if (cancelled) return;
        if (res.success && res.data && res.data.items.length > 0) {
          const drafts = res.data.items;
          setRecentDrafts(drafts);

          // ONLY load a draft if a specific initialNewsletterId is requested
          if (initialNewsletterId) {
            let targetDraft = drafts.find((d) => d.id === initialNewsletterId);
            if (!targetDraft) {
              const singleRes = await client.getNewsletter(initialNewsletterId);
              if (cancelled) return;
              if (singleRes.success && singleRes.data) {
                targetDraft = singleRes.data;
              }
            }

            if (targetDraft) {
              setNewsletter(targetDraft);
              setTitle(targetDraft.title);
              if (targetDraft.targetLanguage) {
                setTargetLanguage(targetDraft.targetLanguage);
              }
              let targetSlug: TemplateSlug = 'atelier-magazine';
              if (targetDraft.templateSlug && TEMPLATES.some((t) => t.slug === targetDraft.templateSlug)) {
                targetSlug = targetDraft.templateSlug as TemplateSlug;
              }
              setTemplateSlug(targetSlug);

              let parsedContent: NewsletterContent | null = null;
              if (targetDraft.structuredContent) {
                try {
                  parsedContent = JSON.parse(targetDraft.structuredContent);
                } catch {
                  parsedContent = null;
                }
              }

              if (parsedContent) {
                const compiled = compileForSlug(
                  targetSlug,
                  parsedContent,
                  targetDraft.title,
                  targetDraft.subtitle || undefined,
                  undefined,
                  targetDraft.targetLanguage
                );
                setHtmlContent(compiled.html);
                setTextContent(compiled.text);
              } else {
                setHtmlContent(targetDraft.htmlContent || '');
                setTextContent('');
              }
              return;
            }
          }
        }

        // A requested draft that was not loaded must not fall back to a blank workspace.
        if (initialNewsletterId) {
          setDraftLoadError(draftLoadErrorMessage);
          return;
        }

        // When no initialNewsletterId is provided, initialize a fresh blank digest workspace
        setNewsletter(null);
        setTitle('Nostr Weekly Digest');
        const initialCompiled = compileForSlug(templateSlug);
        setHtmlContent(initialCompiled.html);
        setTextContent(initialCompiled.text);
      } catch (err) {
        if (cancelled) return;
        console.error('[StudioView] hydrateDrafts error:', err);
        if (initialNewsletterId) {
          setDraftLoadError(draftLoadErrorMessage);
          return;
        }
        const initialCompiled = compileForSlug(templateSlug);
        setHtmlContent(initialCompiled.html);
        setTextContent(initialCompiled.text);
      } finally {
        if (!cancelled) setIsLoadingDrafts(false);
      }
    };

    hydrateDrafts();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNewsletterId]);

  // Close draft picker on outside click.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (draftPickerRef.current && !draftPickerRef.current.contains(e.target as Node)) {
        setIsDraftPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Handle template layout change with dynamic preview compilation
  const handleTemplateChange = (slug: TemplateSlug) => {
    setTemplateSlug(slug);

    if (newsletter) {
      let parsedContent: NewsletterContent | null = null;
      if (newsletter.structuredContent) {
        try {
          parsedContent = JSON.parse(newsletter.structuredContent);
        } catch {
          parsedContent = null;
        }
      }

      const compiled = compileForSlug(
        slug,
        parsedContent,
        title || newsletter.title,
        newsletter.subtitle || undefined,
        newsletter.htmlContent || undefined,
        newsletter.targetLanguage || targetLanguage
      );

      setHtmlContent(compiled.html);
      setTextContent(compiled.text);
      setNewsletter({
        ...newsletter,
        templateSlug: slug,
        htmlContent: compiled.html,
      });
    } else {
      // Re-compile sample layout preview for selected layout
      const compiled = compileForSlug(slug, undefined, undefined, undefined, undefined, targetLanguage);
      setHtmlContent(compiled.html);
      setTextContent(compiled.text);
    }
  };

  // Handle target language change with dynamic preview compilation
  const handleLanguageChange = (newLang: string) => {
    setTargetLanguage(newLang);

    if (newsletter) {
      let parsedContent: NewsletterContent | null = null;
      if (newsletter.structuredContent) {
        try {
          parsedContent = JSON.parse(newsletter.structuredContent);
        } catch {
          parsedContent = null;
        }
      }

      if (parsedContent) {
        const compiled = compileForSlug(
          templateSlug,
          parsedContent,
          title || newsletter.title,
          newsletter.subtitle || undefined,
          undefined,
          newLang
        );
        setHtmlContent(compiled.html);
        setTextContent(compiled.text);
      }
    } else {
      const compiled = compileForSlug(templateSlug, undefined, undefined, undefined, undefined, newLang);
      setHtmlContent(compiled.html);
      setTextContent(compiled.text);
    }
  };

  // Start a fresh, blank newsletter digest
  const startNewDigest = () => {
    setNewsletter(null);
    setTitle('Nostr Weekly Digest');
    setActivityStats(null);
    setFetchedEvents([]);
    setFetchProgress(null);
    setCustomInstructions('');
    setStatusMessage(null);
    setFetchStatusMessage(null);
    setSynthesisStatusMessage(null);
    const initialCompiled = compileForSlug(templateSlug, undefined, undefined, undefined, undefined, targetLanguage);
    setHtmlContent(initialCompiled.html);
    setTextContent(initialCompiled.text);
    setIsDraftPickerOpen(false);
    setQueryParams({ id: null });
    setStatusMessage({ type: 'success', text: 'Started a new AI Digest session.' });
  };

  // Load a specific draft into the editor.
  const loadDraft = (draft: NewsletterItem) => {
    setNewsletter(draft);
    setTitle(draft.title);
    if (draft.targetLanguage) {
      setTargetLanguage(draft.targetLanguage);
    }
    let targetSlug: TemplateSlug = 'atelier-magazine';
    if (draft.templateSlug && TEMPLATES.some((t) => t.slug === draft.templateSlug)) {
      targetSlug = draft.templateSlug as TemplateSlug;
    }
    setTemplateSlug(targetSlug);

    let parsedContent: NewsletterContent | null = null;
    if (draft.structuredContent) {
      try {
        parsedContent = JSON.parse(draft.structuredContent);
      } catch {
        parsedContent = null;
      }
    }

    if (parsedContent) {
      const compiled = compileForSlug(
        targetSlug,
        parsedContent,
        draft.title,
        draft.subtitle || undefined,
        undefined,
        draft.targetLanguage
      );
      setHtmlContent(compiled.html);
      setTextContent(compiled.text);
    } else {
      setHtmlContent(draft.htmlContent || '');
      setTextContent('');
    }

    setIsDraftPickerOpen(false);
    setQueryParams({ id: draft.id });
    setStatusMessage({ type: 'success', text: `Loaded draft: "${draft.title}"` });
  };

  // Fetch Nostr Activity — browser connects to relays directly via WebSocket,
  // then hands the raw events to the worker for processing and stats aggregation.
  const handleFetchActivity = async () => {
    if (!pubkey) {
      setFetchStatusMessage({ type: 'error', text: 'No pubkey available. Please log in.' });
      return;
    }
    setIsFetchingActivity(true);
    setFetchProgress(null);
    setFetchStatusMessage(null);
    console.log('[StudioView] handleFetchActivity (browser-fetch) called — pubkey:', pubkey, 'sinceDays:', sinceDays);

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const since = sinceDays > 0 ? nowSec - sinceDays * 86400 : undefined;

      // Step 1: Gather user's own relays from profile or NIP-07 extension
      const userRelays = new Set<string>();
      if (profile?.relays) {
        try {
          const parsed = typeof profile.relays === 'string' ? JSON.parse(profile.relays) : profile.relays;
          if (Array.isArray(parsed)) {
            parsed.forEach((r) => typeof r === 'string' && userRelays.add(r));
          }
        } catch {}
      }

      if (typeof window !== 'undefined' && window.nostr?.getRelays) {
        try {
          const extRelays = await window.nostr.getRelays();
          if (extRelays && typeof extRelays === 'object') {
            for (const [rUrl, info] of Object.entries(extRelays)) {
              if (!info || info.write !== false) {
                userRelays.add(rUrl);
              }
            }
          }
        } catch (err) {
          console.warn('[StudioView] Failed to read relays from extension:', err);
        }
      }

      // Step 2: fetch events directly from Nostr relays in the browser
      const { events: rawEvents, relaysQueried } = await fetchAuthorEventsInBrowser(pubkey, {
        since,
        until: nowSec,
        contentTypes: selectedContentTypes,
        relays: Array.from(userRelays),
        timeoutMs: 8000,
        onProgress: (collected, relay) => {
          setFetchProgress({ collected, relay });
        },
      });

      console.log('[StudioView] Browser relay fetch complete:', rawEvents.length, 'events from', relaysQueried.length, 'relays');

      if (rawEvents.length === 0) {
        const relayNames = relaysQueried.map((r) => r.replace('wss://', '').split('/')[0]).join(', ');
        setFetchStatusMessage({
          type: 'error',
          text: `No events found on the connected relays (${relayNames}) for this pubkey. Try a longer time window.`,
        });
        return;
      }

      // Step 2: ship the raw events to the worker — it handles dedup, parsing, and stats
      const res = await client.fetchNostrActivity({
        pubkey,
        events: rawEvents,
        contentTypes: selectedContentTypes,
      });

      console.log('[StudioView] Worker processing response:', res);

      if (res.success && res.data) {
        const stats = res.data.stats ?? {
          totalNotes: 0,
          totalArticles: 0,
          totalVideos: 0,
          totalZapsReceived: 0,
          totalSatsReceived: 0,
        };
        setActivityStats(stats);
        setFetchedEvents(res.data.events ?? rawEvents);
        setFetchStatusMessage({
          type: 'success',
          text: `Fetched ${res.data.totalEvents} Nostr events from ${relaysQueried.length} relay${relaysQueried.length !== 1 ? 's' : ''}.`,
        });
      } else {
        throw new Error(res.error || 'Worker failed to process fetched events');
      }
    } catch (err) {
      console.error('[StudioView] handleFetchActivity error:', err);
      setFetchStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsFetchingActivity(false);
      setFetchProgress(null);
    }
  };

  // Run AI Synthesis
  const handleSynthesize = async () => {
    setIsSynthesizing(true);
    setSynthesisStatusMessage(null);
    try {
      const res = await client.synthesizeNewsletter({
        modelTier,
        targetLanguage,
        linkProvider,
        templateSlug,
        rawEvents: fetchedEvents,
        contentTypes: selectedContentTypes,
        customInstructions,
      });

      if (res.success && res.data) {
        const saved = res.data.newsletter;
        setNewsletter(saved);
        setTitle(saved.title);
        let parsedContent: NewsletterContent | null = null;
        if (saved.structuredContent) {
          try {
            parsedContent = JSON.parse(saved.structuredContent);
          } catch {
            parsedContent = null;
          }
        }
        if (parsedContent) {
          const compiled = compileForSlug(
            templateSlug,
            parsedContent,
            saved.title,
            saved.subtitle || undefined,
            undefined,
            saved.targetLanguage || targetLanguage
          );
          setHtmlContent(compiled.html);
          setTextContent(compiled.text);
        } else {
          setHtmlContent(saved.htmlContent || '');
          setTextContent('');
        }
        // Prepend to draft picker so the user can switch back to it later.
        setRecentDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)].slice(0, 5));
        setQueryParams({ id: saved.id }, true);
        await refreshBalance();
        setSynthesisStatusMessage({
          type: 'success',
          text: `Edition synthesized successfully with Gemini (${res.data.creditCost} credit${res.data.creditCost !== 1 ? 's' : ''} consumed, ${res.data.remainingCredits} remaining).`,
        });
      } else {
        throw new Error(res.error || 'AI Synthesis failed');
      }
    } catch (err) {
      setSynthesisStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSynthesizing(false);
    }
  };

  // Save changes
  const handleSave = async () => {
    if (!newsletter) return;
    setIsSaving(true);
    try {
      const res = await client.updateNewsletter(newsletter.id, {
        title,
        htmlContent,
      });
      if (res.success && res.data) {
        setNewsletter(res.data);
        setHtmlContent(res.data.htmlContent || '');
        setStatusMessage({ type: 'success', text: 'Draft saved successfully.' });
      } else {
        setStatusMessage({ type: 'error', text: res.error || 'Draft could not be saved.' });
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSaving(false);
    }
  };

  // Trigger draft deletion confirmation
  const triggerDeleteDraft = (draft: NewsletterItem, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    setDeleteDraftTarget(draft);
  };

  // Confirm and execute draft deletion
  const handleConfirmDeleteDraft = async () => {
    if (!deleteDraftTarget) return;
    setIsDeletingDraft(true);
    try {
      const res = await client.deleteNewsletter(deleteDraftTarget.id);
      if (res.success) {
        const deletedId = deleteDraftTarget.id;
        const updatedDrafts = recentDrafts.filter((d) => d.id !== deletedId);
        setRecentDrafts(updatedDrafts);

        if (newsletter?.id === deletedId) {
          if (updatedDrafts.length > 0 && updatedDrafts[0]) {
            loadDraft(updatedDrafts[0]);
          } else {
            setNewsletter(null);
            setTitle('Nostr Weekly Digest');
            const initialCompiled = compileForSlug(templateSlug);
            setHtmlContent(initialCompiled.html);
            setTextContent(initialCompiled.text);
            setQueryParams({ id: null });
          }
        }

        setStatusMessage({
          type: 'success',
          text: `Draft "${deleteDraftTarget.title}" was successfully deleted.`,
        });
        setDeleteDraftTarget(null);
        setIsDraftPickerOpen(false);
      } else {
        throw new Error(res.error || 'Failed to delete draft');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsDeletingDraft(false);
    }
  };

  // Send Test Email
  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletter || !testRecipient.trim()) return;
    setIsTestSending(true);
    setTestSendStatusMessage(null);
    setStatusMessage(null);
    try {
      const res = await client.testSendNewsletter(newsletter.id, testRecipient.trim());
      if (res.success) {
        const msg = { type: 'success' as const, text: `Test email sent to ${testRecipient.trim()}!` };
        setTestSendStatusMessage(msg);
        setStatusMessage(msg);
      } else {
        throw new Error(res.error || 'Test send failed');
      }
    } catch (err) {
      const msg = { type: 'error' as const, text: (err as Error).message };
      setTestSendStatusMessage(msg);
      setStatusMessage(msg);
    } finally {
      setIsTestSending(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Newsletter Studio</h1>
          <p className="text-xs text-slate-400">
            Curate Nostr activity, synthesize with Gemini AI, and craft responsive emails.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* "New Digest" action button */}
          <button
            type="button"
            onClick={startNewDigest}
            className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3.5 py-2 text-xs font-semibold text-purple-300 hover:bg-purple-500/20 transition-all"
            title="Start a fresh, new AI digest edition"
          >
            <Plus className="size-3.5" />
            <span>New Digest</span>
          </button>

          {/* "Load different draft" picker */}
          {recentDrafts.length > 0 && (
            <div className="relative" ref={draftPickerRef}>
              <button
                onClick={() => setIsDraftPickerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                <FolderOpen className="size-3.5" />
                <span>Drafts</span>
                <ChevronDown className="size-3 ml-0.5" />
              </button>

              {isDraftPickerOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-50 w-80 rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Recent Newsletters</p>
                    <span className="text-[10px] text-slate-500 font-mono">{recentDrafts.length} drafts</span>
                  </div>
                  <div className="p-2 border-b border-slate-800 bg-slate-950/40">
                    <button
                      type="button"
                      onClick={startNewDigest}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-purple-500/20 bg-purple-500/10 px-3 py-1.5 text-xs font-semibold text-purple-300 hover:bg-purple-500/20 transition-colors"
                    >
                      <Plus className="size-3.5" />
                      <span>Start New Digest</span>
                    </button>
                  </div>
                  <ul className="max-h-72 overflow-y-auto divide-y divide-slate-800/50">
                    {recentDrafts.map((draft) => (
                      <li key={draft.id} className="flex items-center justify-between hover:bg-slate-800/60 transition-colors">
                        <button
                          onClick={() => loadDraft(draft)}
                          className={`flex-1 text-left px-3.5 py-2.5 ${
                            newsletter?.id === draft.id ? 'bg-purple-950/20' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white truncate">{draft.title}</span>
                            {newsletter?.id === draft.id && (
                              <span className="shrink-0 text-[10px] text-purple-400 font-semibold">Active</span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                            {new Date(draft.createdAt * 1000).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                            {draft.targetLanguage !== 'en' && ` · ${draft.targetLanguage.toUpperCase()}`}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => triggerDeleteDraft(draft, e)}
                          title="Delete draft"
                          className="px-3 py-2 text-slate-500 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Loading indicator while hydrating on mount */}
          {isLoadingDrafts && !newsletter && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Loader2 className="size-3.5 animate-spin" />
              Loading drafts…
            </span>
          )}

          {draftLoadError && (
            <span role="alert" className="text-xs text-rose-300">
              {draftLoadError}
            </span>
          )}

          {newsletter && (
            <>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Save className="size-3.5" />
                <span>{isSaving ? 'Saving...' : 'Save Draft'}</span>
              </button>

              <button
                onClick={() => triggerDeleteDraft(newsletter)}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                title="Delete current draft"
              >
                <Trash2 className="size-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Status Alert */}
      {statusMessage && (
        <div
          className={`flex items-center gap-2 rounded-xl p-3 text-xs ${
            statusMessage.type === 'success'
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <Check className="size-4 shrink-0" />
          ) : (
            <AlertCircle className="size-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Nostr Curation & AI Synthesizer Controls */}
        <div className="space-y-6 lg:col-span-5">
          {/* Step 1: Ingest Nostr Activity */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
                  1
                </span>
                <h3 className="font-bold text-white text-sm">Ingest Nostr Activity</h3>
              </div>
              <span className="text-[11px] text-slate-500">NIP-65 Relays</span>
            </div>

            {/* Time Window Selector */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1.5 uppercase tracking-wider">
                Time Window
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { days: 7, label: '7 Days' },
                  { days: 14, label: '14 Days' },
                  { days: 30, label: '30 Days' },
                  { days: 0, label: 'All Time' },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    onClick={() => setSinceDays(opt.days)}
                    className={`rounded-xl py-1.5 text-xs font-semibold transition-all ${
                      sinceDays === opt.days
                        ? 'border border-purple-500 bg-purple-500/20 text-purple-300'
                        : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Content Filters */}
            <div className="space-y-2 pt-1 border-t border-slate-800/60">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  <Filter className="size-3 text-purple-400" />
                  Content Types
                </label>
                <span className="text-[10px] text-slate-400 font-mono">
                  {selectedContentTypes.length}/{CONTENT_TYPE_CONFIG.length} active
                </span>
              </div>

              {/* Quick Preset Pills */}
              <div className="flex flex-wrap gap-1.5">
                {CONTENT_PRESETS.map((preset) => {
                  const active = isPresetActive(preset.types);
                  return (
                    <button
                      key={preset.label}
                      onClick={() => setSelectedContentTypes(preset.types)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-all ${
                        active
                          ? 'border border-purple-500/80 bg-purple-500/20 text-purple-200'
                          : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Toggle Cards Grid */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 max-h-56 overflow-y-auto pr-1">
                {CONTENT_TYPE_CONFIG.map((ct) => {
                  const Icon = ct.icon;
                  const isSelected = selectedContentTypes.includes(ct.id);
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => toggleContentType(ct.id)}
                      className={`flex items-start gap-2 p-1.5 rounded-xl text-left border transition-all ${
                        isSelected
                          ? 'border-purple-500/50 bg-purple-950/20 text-white shadow-sm shadow-purple-950/50'
                          : 'border-slate-800/80 bg-slate-950/40 text-slate-500 hover:border-slate-700 hover:text-slate-400 opacity-60'
                      }`}
                    >
                      <div
                        className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                          isSelected
                            ? 'bg-purple-600/30 text-purple-300'
                            : 'bg-slate-800/50 text-slate-500'
                        }`}
                      >
                        <Icon className="size-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-xs font-semibold ${isSelected ? 'text-white' : 'text-slate-400'}`}>
                            {ct.label}
                          </span>
                          <span
                            className={`text-[9px] px-1 py-0.2 rounded font-mono ${
                              isSelected
                                ? 'bg-purple-500/20 text-purple-300'
                                : 'bg-slate-800 text-slate-500'
                            }`}
                          >
                            {ct.kindLabel}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 truncate">{ct.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              onClick={handleFetchActivity}
              disabled={isFetchingActivity}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 transition-colors disabled:opacity-50"
            >
              {isFetchingActivity ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              <span>
                {isFetchingActivity
                  ? fetchProgress
                    ? `${fetchProgress.collected} events — ${fetchProgress.relay.replace('wss://', '').split('/')[0]}`
                    : 'Connecting to relays...'
                  : getFetchButtonLabel()}
              </span>
            </button>

            {fetchStatusMessage && (
              <div
                className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
                  fetchStatusMessage.type === 'success'
                    ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
                }`}
              >
                {fetchStatusMessage.type === 'success' ? (
                  <Check className="size-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                )}
                <span className="leading-relaxed">{fetchStatusMessage.text}</span>
              </div>
            )}

            {activityStats && (
              <div className="space-y-2">
                <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-2 text-center text-[11px]">
                  <div className={selectedContentTypes.includes('notes') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalNotes}</div>
                    <div className="text-slate-500 text-[10px]">Notes</div>
                  </div>
                  <div className={selectedContentTypes.includes('articles') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalArticles}</div>
                    <div className="text-slate-500 text-[10px]">Articles</div>
                  </div>
                  <div className={selectedContentTypes.includes('highlights') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalHighlights ?? 0}</div>
                    <div className="text-slate-500 text-[10px]">Quotes</div>
                  </div>
                  <div className={selectedContentTypes.includes('events') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalCalendarEvents ?? 0}</div>
                    <div className="text-slate-500 text-[10px]">Events</div>
                  </div>
                  <div className={selectedContentTypes.includes('videos') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalVideos}</div>
                    <div className="text-slate-500 text-[10px]">Videos</div>
                  </div>
                  <div className={selectedContentTypes.includes('livestreams') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalLiveStreams ?? 0}</div>
                    <div className="text-slate-500 text-[10px]">Streams</div>
                  </div>
                  <div className={selectedContentTypes.includes('bookmarks') || selectedContentTypes.includes('reading') || selectedContentTypes.includes('watching') || selectedContentTypes.includes('audio') ? '' : 'opacity-35'}>
                    <div className="font-bold text-white">{activityStats.totalCuratedSets ?? 0}</div>
                    <div className="text-slate-500 text-[10px]">Sets/Lists</div>
                  </div>
                  <div className={selectedContentTypes.includes('zaps') ? '' : 'opacity-35'}>
                    <div className="font-bold text-amber-400">{activityStats.totalZapsReceived}</div>
                    <div className="text-slate-500 text-[10px]">Zaps</div>
                  </div>
                </div>
                {activityStats.totalSatsReceived > 0 && selectedContentTypes.includes('zaps') && (
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-center text-xs text-amber-300">
                    ⚡ <strong>{activityStats.totalSatsReceived.toLocaleString()}</strong> Sats Received
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Gemini AI Synthesizer Settings */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
                  2
                </span>
                <h3 className="font-bold text-white text-sm">Gemini AI Synthesis</h3>
              </div>
              <span className="text-[11px] font-semibold text-purple-400">Google GenAI</span>
            </div>

            {/* Model Tier */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Gemini Model Tier
              </label>
              <select
                value={modelTier}
                onChange={(e) => setModelTier(e.target.value as GeminiModelName)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              >
                <option value="gemini-3.8-flash">Gemini 3.8 Flash — Fastest &amp; Most Capable (1 credit)</option>
                <option value="gemini-3.7-flash">Gemini 3.7 Flash — Previous Gen Flash (1 credit)</option>
                <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite — Ultra Lightweight (1 credit)</option>
                <option value="gemini-3.1-pro-preview">Gemini 3.1 Pro — Deep Reasoning &amp; Multilingual (5 credits)</option>
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash-Lite — Frontier Quality, Lower Cost (5 credits)</option>
              </select>
            </div>

            {/* Nostr Link Client Provider */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Nostr Web Client for Links
              </label>
              <select
                value={linkProvider}
                onChange={(e) => setLinkProvider(e.target.value as NostrWebClientProvider)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              >
                {NOSTR_LINK_PROVIDERS.map((prov) => (
                  <option key={prov.id} value={prov.id}>
                    {prov.name} ({prov.domain})
                  </option>
                ))}
              </select>
            </div>

            {/* Language */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Target Language
              </label>
              <select
                value={targetLanguage}
                onChange={(e) => handleLanguageChange(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Template Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Email Template Layout
              </label>
              <div className="space-y-2">
                {TEMPLATES.map((tmpl) => (
                  <div
                    key={tmpl.slug}
                    onClick={() => handleTemplateChange(tmpl.slug)}
                    className={`cursor-pointer rounded-xl border p-2.5 transition-all flex items-center gap-3 ${
                      templateSlug === tmpl.slug
                        ? 'border-purple-500 bg-purple-500/10 shadow-sm shadow-purple-500/10'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                    }`}
                  >
                    <img
                      src={tmpl.thumbnail}
                      alt={tmpl.name}
                      className="size-12 rounded-lg object-cover border border-slate-800 shrink-0"
                      loading="lazy"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-white truncate">{tmpl.name}</span>
                          {tmpl.badge && (
                            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[9px] font-semibold text-slate-400">
                              {tmpl.badge}
                            </span>
                          )}
                        </div>
                        {templateSlug === tmpl.slug && (
                          <span className="text-[10px] text-purple-400 font-semibold uppercase tracking-wider shrink-0 ml-1">Active</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2 leading-tight">{tmpl.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Custom Editorial Tone Instructions */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Custom Instructions (Optional)
              </label>
              <textarea
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="e.g. Focus on Bitcoin development updates and keep editorial tone enthusiastic."
                rows={2}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
              />
            </div>

            <button
              onClick={handleSynthesize}
              disabled={isSynthesizing}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 py-3 text-xs font-bold text-white shadow-lg shadow-purple-600/30 transition-all hover:opacity-95 disabled:opacity-50"
            >
              {isSynthesizing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              <span>{isSynthesizing ? 'Synthesizing with Gemini...' : 'Synthesize Edition'}</span>
            </button>

            {synthesisStatusMessage && (
              <div
                className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
                  synthesisStatusMessage.type === 'success'
                    ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
                }`}
              >
                {synthesisStatusMessage.type === 'success' ? (
                  <Check className="size-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                )}
                <span className="leading-relaxed">{synthesisStatusMessage.text}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Dual-Mode Preview & Test Send */}
        <div className="space-y-4 lg:col-span-7">
          {/* Sample preview notification banner when exploring templates before first draft */}
          {!newsletter && (
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs text-purple-300">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 shrink-0 text-purple-400" />
                <span>
                  <strong>Layout Preview:</strong> {TEMPLATES.find((t) => t.slug === templateSlug)?.name} (Sample Data)
                </span>
              </div>
              <span className="text-[11px] text-purple-400 font-medium hidden sm:inline">
                Fetch Nostr notes &amp; click &quot;Synthesize Edition&quot;
              </span>
            </div>
          )}

          {/* Preview Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
            {/* View Mode */}
            <div className="flex items-center gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
              <button
                onClick={() => setActiveTab('preview')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === 'preview'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Eye className="size-3.5" />
                <span>Preview</span>
              </button>
              <button
                onClick={() => setActiveTab('html')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === 'html'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Code className="size-3.5" />
                <span>HTML</span>
              </button>
              <button
                onClick={() => setActiveTab('text')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === 'text'
                    ? 'bg-purple-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileText className="size-3.5" />
                <span>Plain Text</span>
              </button>
            </div>

            {/* Device Switcher */}
            {activeTab === 'preview' && (
              <div className="flex items-center gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
                <button
                  onClick={() => setPreviewDevice('desktop')}
                  className={`p-1.5 rounded-lg text-xs ${
                    previewDevice === 'desktop' ? 'bg-slate-800 text-white' : 'text-slate-400'
                  }`}
                  title="Desktop (600px)"
                >
                  <Monitor className="size-4" />
                </button>
                <button
                  onClick={() => setPreviewDevice('mobile')}
                  className={`p-1.5 rounded-lg text-xs ${
                    previewDevice === 'mobile' ? 'bg-slate-800 text-white' : 'text-slate-400'
                  }`}
                  title="Mobile (375px)"
                >
                  <Smartphone className="size-4" />
                </button>
              </div>
            )}
          </div>

          {/* Preview Container */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 min-h-[500px] flex flex-col justify-center">
            {htmlContent ? (
              activeTab === 'preview' ? (
                <div
                  className={`mx-auto bg-white rounded-xl shadow-xl overflow-hidden transition-all duration-300 ${
                    previewDevice === 'mobile' ? 'w-[375px]' : 'w-full max-w-[620px]'
                  }`}
                >
                  <iframe
                    title="Newsletter Preview"
                    srcDoc={htmlContent}
                    className="w-full h-[600px] border-none"
                    sandbox="allow-same-origin"
                  />
                </div>
              ) : activeTab === 'html' ? (
                <textarea
                  value={htmlContent}
                  onChange={(e) => setHtmlContent(e.target.value)}
                  className="w-full h-[600px] rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200 focus:outline-none"
                />
              ) : (
                <pre className="w-full h-[600px] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300 whitespace-pre-wrap">
                  {textContent || 'No plain text version available.'}
                </pre>
              )
            ) : (
              <div className="text-center py-16">
                <Sparkles className="mx-auto size-12 text-slate-700 mb-3" />
                <h4 className="font-semibold text-white">No Edition Generated Yet</h4>
                <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                  Fetch your Nostr activity on the left and click &quot;Synthesize Edition&quot; to generate your AI-curated newsletter.
                </p>
              </div>
            )}
          </div>

          {newsletter && newsletter.id && (
            <CrossPublishPanel
              newsletter={newsletter}
              onPublished={(update) => setNewsletter((current) => (current ? { ...current, ...update } : current))}
            />
          )}

          {newsletter && newsletter.id && <DmBroadcastPanel newsletter={newsletter} />}

          {/* Test Email Dispatcher */}
          {newsletter && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2.5">
              <form onSubmit={handleTestSend} className="flex gap-2">
                <input
                  type="email"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="your-test-email@domain.com"
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                  required
                />
                <button
                  type="submit"
                  disabled={isTestSending || !testRecipient.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
                >
                  <Send className="size-3.5" />
                  <span>{isTestSending ? 'Sending...' : 'Send Test'}</span>
                </button>
              </form>

              <p className="text-[11px] text-slate-400">
                Uses your verified Resend or Mailchimp key (or built-in platform delivery if no custom key is connected). Changing a provider&apos;s From Email resets verification until re-verified in Settings.
              </p>

              {testSendStatusMessage && (
                <div
                  role="alert"
                  className={`flex items-center gap-2 rounded-xl p-2.5 text-xs ${
                    testSendStatusMessage.type === 'success'
                      ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {testSendStatusMessage.type === 'success' ? (
                    <Check className="size-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="size-3.5 shrink-0" />
                  )}
                  <span>{testSendStatusMessage.text}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Delete Draft Modal */}
      {deleteDraftTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20 shrink-0">
                <Trash2 className="size-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-white text-base">Delete Draft</h3>
                <p className="text-xs text-slate-400">
                  Are you sure you want to delete <strong className="text-white">"{deleteDraftTarget.title}"</strong>?
                  This action will permanently delete this draft.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteDraftTarget(null)}
                disabled={isDeletingDraft}
                className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDraft}
                disabled={isDeletingDraft}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 transition-colors shadow-lg shadow-rose-600/30 disabled:opacity-50"
              >
                {isDeletingDraft ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                <span>{isDeletingDraft ? 'Deleting...' : 'Delete Draft'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
