import { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Search,
  Trash2,
  Eye,
  Send,
  Edit3,
  Calendar,
  Layers,
  Globe,
  Loader2,
  X,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Smartphone,
  Code,
  FileText,
  Newspaper,
  Cpu,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { DashboardTab } from '../layout/AppShell';
import type { NewsletterItem } from '../../lib/api';
import { Alert } from '../ui/Alert';
import { Modal } from '../ui/Modal';
import { DATE_TIME_OPTIONS, formatDate } from '../ui/formatDate';
import { compileNewsletter, formatLocalizedDate, type TemplateSlug } from '@nostr-newsletter/templates';
import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

interface NewslettersViewProps {
  onNavigate: (tab: DashboardTab, newsletterId?: string) => void;
}

type StatusFilter = 'all' | 'ready' | 'draft' | 'synthesizing' | 'archived';

export function NewslettersView({ onNavigate }: NewslettersViewProps) {
  const { client, profile, npub } = useAuth();

  const [newsletters, setNewsletters] = useState<NewsletterItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize] = useState<number>(10);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [appliedSearch, setAppliedSearch] = useState(debouncedSearchQuery);
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Status counts
  const [statusCounts, setStatusCounts] = useState<{
    all: number;
    ready: number;
    draft: number;
    archived: number;
  }>({ all: 0, ready: 0, draft: 0, archived: 0 });

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<NewsletterItem | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Preview modal state
  const [previewTarget, setPreviewTarget] = useState<NewsletterItem | null>(null);
  const [previewTab, setPreviewTab] = useState<'preview' | 'html' | 'text'>('preview');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [previewText, setPreviewText] = useState<string>('');

  // Load newsletters from API
  const loadNewsletters = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setStatusMessage(null);
      try {
        const filterParam = statusFilter === 'all' ? undefined : statusFilter;
        const res = await client.listNewsletters({
          page: currentPage,
          limit: pageSize,
          status: filterParam,
          search: debouncedSearchQuery.trim() || undefined,
          signal,
        });
        if (signal?.aborted) return;

        if (res.success && res.data) {
          setNewsletters(res.data.items || []);
          const total = res.data.total ?? res.data.items?.length ?? 0;
          setTotalCount(total);
          setCurrentPage((current) => Math.min(current, Math.max(1, Math.ceil(total / pageSize))));
        } else {
          throw new Error(res.error || 'Failed to load newsletters');
        }
      } catch (err) {
        if (signal?.aborted) return;
        setStatusMessage({ type: 'error', text: (err as Error).message });
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [client, currentPage, pageSize, statusFilter, debouncedSearchQuery]
  );

  // Load quick aggregate counts for badges
  const loadCounts = useCallback(async () => {
    try {
      const [allRes, readyRes, draftRes, archRes] = await Promise.all([
        client.listNewsletters(1, 1),
        client.listNewsletters(1, 1, 'ready'),
        client.listNewsletters(1, 1, 'draft'),
        client.listNewsletters(1, 1, 'archived'),
      ]);

      setStatusCounts({
        all: allRes.data?.total ?? 0,
        ready: readyRes.data?.total ?? 0,
        draft: draftRes.data?.total ?? 0,
        archived: archRes.data?.total ?? 0,
      });
    } catch (err) {
      console.warn('Failed to load newsletter counts:', err);
    }
  }, [client]);

  useEffect(() => {
    if (appliedSearch !== debouncedSearchQuery) {
      setAppliedSearch(debouncedSearchQuery);
      setCurrentPage(1);
      return;
    }
    const controller = new AbortController();
    loadNewsletters(controller.signal);
    return () => controller.abort();
  }, [loadNewsletters, appliedSearch, debouncedSearchQuery, reloadKey]);

  const refreshNewsletters = () => setReloadKey((key) => key + 1);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  // Handle Delete Confirmation
  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setStatusMessage(null);

    try {
      const res = await client.deleteNewsletter(deleteTarget.id);
      if (res.success) {
        setStatusMessage({
          type: 'success',
          text: `Newsletter "${deleteTarget.title}" was successfully deleted.`,
        });
        setDeleteTarget(null);
        // Refresh data
        refreshNewsletters();
        await loadCounts();
      } else {
        throw new Error(res.error || 'Failed to delete newsletter');
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: (err as Error).message || 'Failed to delete newsletter',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Open Preview Modal and render HTML/Text
  const handleOpenPreview = (item: NewsletterItem) => {
    setPreviewTarget(item);
    setPreviewTab('preview');

    let structuredContent = null;
    if (item.structuredContent) {
      try {
        structuredContent = JSON.parse(item.structuredContent);
      } catch {
        structuredContent = null;
      }
    }

    const templateSlug: TemplateSlug =
      (item.templateSlug as TemplateSlug) || 'atelier-magazine';
    const issueTimestamp = item.createdAt * 1000;
    const itemLanguage = item.targetLanguage || 'en';

    const compiled = compileNewsletter(templateSlug, {
      creatorName: profile?.displayName || profile?.name || profile?.nip05 || 'Nostr Creator',
      creatorAvatar: profile?.picture || undefined,
      creatorNpub: npub || 'npub1nostr...',
      creatorNip05: profile?.nip05 || undefined,
      lightningAddress: profile?.lud16 || undefined,
      editionNumber: item.editionNumber,
      issueDate: issueTimestamp,
      dateFormatted: formatLocalizedDate(issueTimestamp, itemLanguage),
      language: itemLanguage,
      issueTitle: item.title,
      issueSubtitle: item.subtitle || undefined,
      content: structuredContent || undefined,
      rawHtmlContent: !structuredContent ? item.htmlContent || undefined : undefined,
      unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
      currentYear: new Date().getFullYear(),
    });

    setPreviewHtml(compiled.html);
    setPreviewText(compiled.text);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-white">Newsletters</h1>
            <span className="rounded-full bg-brand/20 px-2.5 py-0.5 text-xs font-semibold text-brand-soft border border-brand/30">
              {totalCount} total
            </span>
          </div>
          <p className="text-xs text-fg-muted mt-1">
            Browse all AI-synthesized newsletter editions, manage drafts, inspect previews, and launch campaigns.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('studio')}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-strong to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-brand-strong/30 transition-all hover:opacity-95 active:translate-y-px"
          >
            <Sparkles className="size-4" />
            <span>New AI Newsletter</span>
          </button>
        </div>
      </div>

      {/* Status Feedback Alert */}
      {statusMessage && (
        <Alert tone={statusMessage.type} onDismiss={() => setStatusMessage(null)}>
          {statusMessage.text}
        </Alert>
      )}

      {/* Filters & Search Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as StatusFilter, label: 'All Editions', count: statusCounts.all },
            { id: 'ready' as StatusFilter, label: 'Ready', count: statusCounts.ready },
            { id: 'draft' as StatusFilter, label: 'Drafts', count: statusCounts.draft },
            { id: 'archived' as StatusFilter, label: 'Archived', count: statusCounts.archived },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setStatusFilter(tab.id);
                setCurrentPage(1);
              }}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                statusFilter === tab.id
                  ? 'border border-brand bg-brand/20 text-brand-soft'
                  : 'border border-line bg-app text-fg-muted hover:border-line-strong hover:text-fg-soft'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                  statusFilter === tab.id
                    ? 'bg-brand/40 text-brand-faint'
                    : 'bg-raised text-fg-muted'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative min-w-[240px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-fg-subtle" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title or topic..."
            className="w-full rounded-xl border border-line bg-app pl-9 pr-3 py-1.5 text-xs text-white placeholder-fg-subtle focus:border-brand focus:outline-none"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Newsletters List / Cards */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 rounded-2xl border border-line bg-surface/40 text-fg-muted space-y-3">
          <Loader2 className="size-6 animate-spin text-brand-text" />
          <p className="text-xs">Loading newsletter editions...</p>
        </div>
      ) : newsletters.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 rounded-2xl border border-line bg-surface/40 text-center p-6 space-y-4">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand-text border border-brand/20">
            <Newspaper className="size-7" />
          </div>
          <div className="max-w-md space-y-1">
            <h3 className="font-bold text-white text-base">
              {searchQuery ? 'No matching newsletters found' : 'No newsletters created yet'}
            </h3>
            <p className="text-xs text-fg-muted">
              {searchQuery
                ? `No editions matched "${searchQuery}". Try clearing search filters.`
                : 'Synthesize Nostr notes and NIP-23 longform articles into AI curated email publications.'}
            </p>
          </div>
          <button
            onClick={() => onNavigate('studio')}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-strong px-4 py-2 text-xs font-semibold text-white hover:bg-brand transition-colors"
          >
            <Sparkles className="size-3.5" />
            <span>Launch Studio &amp; Synthesize</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {newsletters.map((item) => (
            <div
              key={item.id}
              className="group rounded-2xl border border-line bg-surface/60 p-4 transition-all hover:border-line-strong hover:bg-surface/90 shadow-sm"
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                {/* Left metadata info */}
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border ${
                        item.status === 'ready'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                          : item.status === 'draft'
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                          : item.status === 'synthesizing'
                          ? 'border-sky-500/30 bg-sky-500/10 text-sky-400'
                          : 'border-line-strong bg-raised text-fg-muted'
                      }`}
                    >
                      {item.status.toUpperCase()}
                    </span>

                    <span className="rounded-md bg-brand/10 px-2 py-0.5 text-[10px] font-mono font-semibold text-brand-soft border border-brand/20">
                      Edition #{item.editionNumber}
                    </span>

                    {item.modelTier && (
                      <span className="flex items-center gap-1 rounded-md bg-raised/80 px-2 py-0.5 text-[10px] font-mono text-fg-body border border-line-strong">
                        <Cpu className="size-3 text-brand-text" />
                        <span>{item.modelTier}</span>
                      </span>
                    )}

                    <span className="flex items-center gap-1 rounded-md bg-raised/80 px-2 py-0.5 text-[10px] font-mono text-fg-body border border-line-strong">
                      <Globe className="size-3 text-sky-400" />
                      <span>{item.targetLanguage.toUpperCase()}</span>
                    </span>
                  </div>

                  {/* Title & Subtitle */}
                  <div>
                    <h3 className="text-base font-bold text-white group-hover:text-brand-soft transition-colors">
                      {item.title}
                    </h3>
                    {item.subtitle && (
                      <p className="text-xs text-fg-muted mt-0.5 line-clamp-1">
                        {item.subtitle}
                      </p>
                    )}
                  </div>

                  {/* Date & Extracted Count Info */}
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-fg-subtle font-mono">
                    <span className="flex items-center gap-1">
                      <Calendar className="size-3 text-fg-muted" />
                      <span>
                        {formatDate(item.createdAt)}
                      </span>
                    </span>

                    {item.extractedItemsCount !== undefined && item.extractedItemsCount !== null && (
                      <span className="flex items-center gap-1">
                        <Layers className="size-3 text-fg-muted" />
                        <span>{item.extractedItemsCount} Nostr items synthesized</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Right action buttons */}
                <div className="flex items-center gap-2 shrink-0 border-t border-line pt-3 md:border-t-0 md:pt-0">
                  {/* Preview Button */}
                  <button
                    onClick={() => handleOpenPreview(item)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-app px-3 py-2 text-xs font-semibold text-fg-body hover:border-line-strong hover:text-white transition-colors"
                    title="Quick Preview"
                  >
                    <Eye className="size-3.5 text-fg-muted" />
                    <span>Preview</span>
                  </button>

                  {/* Edit in Studio */}
                  <button
                    onClick={() => onNavigate('studio', item.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-brand/30 bg-brand/10 px-3 py-2 text-xs font-semibold text-brand-soft hover:bg-brand/20 transition-colors"
                    title="Open in Newsletter Studio"
                  >
                    <Edit3 className="size-3.5" />
                    <span>Edit Studio</span>
                  </button>

                  {/* Launch Campaign */}
                  <button
                    onClick={() => onNavigate('campaigns', item.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                    title="Create Timezone Campaign"
                  >
                    <Send className="size-3.5" />
                    <span>Campaign</span>
                  </button>

                  {/* Delete Draft Button */}
                  <button
                    onClick={() => setDeleteTarget(item)}
                    className="inline-flex items-center justify-center size-8 rounded-xl border border-line bg-app text-fg-muted hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 transition-colors"
                    title="Delete Draft"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {/* Pagination Bar */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-2xl border border-line bg-surface/60 px-4 py-3 text-xs text-fg-muted">
              <div>
                Showing page <strong className="text-white">{currentPage}</strong> of{' '}
                <strong className="text-white">{totalPages}</strong> ({totalCount} items)
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-fg-body hover:bg-raised disabled:opacity-40 disabled:hover:bg-app"
                >
                  <ChevronLeft className="size-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-fg-body hover:bg-raised disabled:opacity-40 disabled:hover:bg-app"
                >
                  <span>Next</span>
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <Modal
          title="Delete Newsletter Draft"
          leading={
            <div className="flex size-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20 shrink-0">
              <Trash2 className="size-5" />
            </div>
          }
          onClose={() => setDeleteTarget(null)}
          closeDisabled={isDeleting}
        >
          <p className="mt-4 text-xs text-fg-muted">
            Are you sure you want to delete <strong className="text-white">"{deleteTarget.title}"</strong>?
            This action cannot be undone and will permanently remove this edition.
          </p>

          <div className="rounded-xl border border-line bg-app p-3 text-xs space-y-1 text-fg-muted">
            <div className="flex justify-between">
              <span>Edition:</span>
              <span className="text-white font-mono">#{deleteTarget.editionNumber}</span>
            </div>
            <div className="flex justify-between">
              <span>Status:</span>
              <span className="text-white font-mono uppercase">{deleteTarget.status}</span>
            </div>
            <div className="flex justify-between">
              <span>Created:</span>
              <span className="text-white font-mono">
                {formatDate(deleteTarget.createdAt)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
              className="rounded-xl border border-line bg-app px-4 py-2 text-xs font-semibold text-fg-body hover:bg-raised transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 transition-colors shadow-lg shadow-rose-600/30 disabled:opacity-50"
            >
              {isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              <span>{isDeleting ? 'Deleting...' : 'Delete Draft'}</span>
            </button>
          </div>
        </Modal>
      )}

      {/* Preview Modal */}
      {previewTarget && (
        <Modal
          title={previewTarget.title}
          description={`Edition #${previewTarget.editionNumber} • ${previewTarget.targetLanguage.toUpperCase()} • ${previewTarget.modelTier || 'Gemini'}`}
          leading={
            <div className="flex size-9 items-center justify-center rounded-xl bg-brand/10 text-brand-text border border-brand/20">
              <Newspaper className="size-4.5" />
            </div>
          }
          sizeClass="flex flex-col w-full max-w-5xl h-[85vh]"
          onClose={() => setPreviewTarget(null)}
        >
          {/* Controls */}
          <div className="flex items-center gap-3">
            {/* Tabs */}
            <div className="flex items-center gap-1 rounded-xl bg-surface p-1 border border-line text-xs">
              <button
                onClick={() => setPreviewTab('preview')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-all ${
                  previewTab === 'preview' ? 'bg-brand-strong text-white' : 'text-fg-muted hover:text-white'
                }`}
              >
                <Eye className="size-3.5" />
                <span>Preview</span>
              </button>
              <button
                onClick={() => setPreviewTab('html')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-all ${
                  previewTab === 'html' ? 'bg-brand-strong text-white' : 'text-fg-muted hover:text-white'
                }`}
              >
                <Code className="size-3.5" />
                <span>HTML</span>
              </button>
              <button
                onClick={() => setPreviewTab('text')}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-all ${
                  previewTab === 'text' ? 'bg-brand-strong text-white' : 'text-fg-muted hover:text-white'
                }`}
              >
                <FileText className="size-3.5" />
                <span>Text</span>
              </button>
            </div>

            {/* Device Switcher */}
            {previewTab === 'preview' && (
              <div className="flex items-center gap-1 rounded-xl bg-surface p-1 border border-line">
                <button
                  onClick={() => setPreviewDevice('desktop')}
                  className={`p-1.5 rounded-lg ${
                    previewDevice === 'desktop' ? 'bg-raised text-white' : 'text-fg-muted'
                  }`}
                  title="Desktop"
                >
                  <Monitor className="size-3.5" />
                </button>
                <button
                  onClick={() => setPreviewDevice('mobile')}
                  className={`p-1.5 rounded-lg ${
                    previewDevice === 'mobile' ? 'bg-raised text-white' : 'text-fg-muted'
                  }`}
                  title="Mobile"
                >
                  <Smartphone className="size-3.5" />
                </button>
              </div>
            )}

          </div>

          {/* Modal Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-app/40 flex items-center justify-center">
            {previewTab === 'preview' ? (
              <div
                className={`bg-white rounded-xl shadow-2xl overflow-hidden transition-all duration-300 ${
                  previewDevice === 'mobile' ? 'w-[375px]' : 'w-full max-w-[640px]'
                }`}
              >
                <iframe
                  title="Newsletter Preview Frame"
                  srcDoc={previewHtml}
                  className="w-full h-[650px] border-none"
                  sandbox="allow-same-origin"
                />
              </div>
            ) : previewTab === 'html' ? (
              <textarea
                readOnly
                value={previewHtml}
                className="w-full h-full min-h-[500px] rounded-xl border border-line bg-app p-4 font-mono text-xs text-fg-soft focus:outline-none"
              />
            ) : (
              <pre className="w-full h-full min-h-[500px] overflow-auto rounded-xl border border-line bg-app p-4 font-mono text-xs text-fg-body whitespace-pre-wrap">
                {previewText}
              </pre>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex items-center justify-between border-t border-line px-6 py-3 bg-app/80">
            <div className="text-xs text-fg-subtle">
              Created on {formatDate(previewTarget.createdAt, DATE_TIME_OPTIONS)}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const id = previewTarget.id;
                  setPreviewTarget(null);
                  onNavigate('studio', id);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-brand/30 bg-brand/10 px-3.5 py-1.5 text-xs font-semibold text-brand-soft hover:bg-brand/20"
              >
                <Edit3 className="size-3.5" />
                <span>Open in Studio</span>
              </button>
              <button
                onClick={() => {
                  const id = previewTarget.id;
                  setPreviewTarget(null);
                  onNavigate('campaigns', id);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-strong px-3.5 py-1.5 text-xs font-bold text-white hover:bg-brand"
              >
                <Send className="size-3.5" />
                <span>Launch Campaign</span>
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
