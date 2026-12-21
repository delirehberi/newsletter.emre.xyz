import { useState, useEffect, useRef, useCallback } from 'react';
import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import {
  compileNewsletter,
  formatLocalizedDate,
  type NewsletterContent,
  type NewsletterRenderContext,
  type TemplateSlug,
} from '@nostr-newsletter/templates';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import type { NewsletterItem } from '../../lib/api';
import { SAMPLE_NEWSLETTER_CONTENT } from './sampleNewsletterContent';
import { parseStructuredContent } from './structuredContent';
import { TEMPLATES } from './studioConstants';
import type { StatusMessage } from './useNostrActivity';

const DEFAULT_DIGEST_TITLE = 'Nostr Weekly Digest';
const DEFAULT_TEMPLATE_SLUG: TemplateSlug = 'atelier-magazine';
const DEFAULT_TARGET_LANGUAGE = 'en';
const DRAFT_LOAD_ERROR_MESSAGE = 'Draft could not be loaded. Please try again.';
const SECONDS_TO_MILLISECONDS = 1000;

export type PreviewTab = 'preview' | 'html' | 'text';
export type PreviewDevice = 'desktop' | 'mobile';

function resolveTemplateSlug(slug: string | null | undefined): TemplateSlug {
  if (slug && TEMPLATES.some((t) => t.slug === slug)) {
    return slug as TemplateSlug;
  }
  return DEFAULT_TEMPLATE_SLUG;
}

/**
 * Editor state for the Studio: the working newsletter copy, its compiled
 * HTML/text, the draft list and picker, and the draft load/save/delete flows.
 */
export function useStudioEditor(initialNewsletterId: string | null | undefined) {
  const { client, profile, npub } = useAuth();
  const { setQueryParams } = useRouter();

  const [targetLanguage, setTargetLanguage] = useState<string>(DEFAULT_TARGET_LANGUAGE);
  const [templateSlug, setTemplateSlug] = useState<TemplateSlug>(DEFAULT_TEMPLATE_SLUG);

  // Current newsletter working copy
  const [newsletter, setNewsletter] = useState<NewsletterItem | null>(null);
  const [htmlContent, setHtmlContent] = useState<string>('');
  const [textContent, setTextContent] = useState<string>('');
  const [title, setTitle] = useState<string>(DEFAULT_DIGEST_TITLE);

  // UI state
  const [activeTab, setActiveTab] = useState<PreviewTab>('preview');
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);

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
      const effectiveLanguage = languageOverride || newsletter?.targetLanguage || targetLanguage || DEFAULT_TARGET_LANGUAGE;
      const issueTimestamp = newsletter?.createdAt ? newsletter.createdAt * SECONDS_TO_MILLISECONDS : Date.now();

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
              const targetSlug = resolveTemplateSlug(targetDraft.templateSlug);
              setTemplateSlug(targetSlug);

              const parsedContent = parseStructuredContent(targetDraft.structuredContent);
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
          setDraftLoadError(DRAFT_LOAD_ERROR_MESSAGE);
          return;
        }

        // When no initialNewsletterId is provided, initialize a fresh blank digest workspace
        setNewsletter(null);
        setTitle(DEFAULT_DIGEST_TITLE);
        const initialCompiled = compileForSlug(templateSlug);
        setHtmlContent(initialCompiled.html);
        setTextContent(initialCompiled.text);
      } catch (err) {
        if (cancelled) return;
        console.error('[StudioView] hydrateDrafts error:', err);
        if (initialNewsletterId) {
          setDraftLoadError(DRAFT_LOAD_ERROR_MESSAGE);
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
      const parsedContent = parseStructuredContent(newsletter.structuredContent);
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
      const parsedContent = parseStructuredContent(newsletter.structuredContent);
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

  // Start a fresh, blank newsletter digest (editor part; callers reset their own panels)
  const startNewDigest = () => {
    setNewsletter(null);
    setTitle(DEFAULT_DIGEST_TITLE);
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
    const targetSlug = resolveTemplateSlug(draft.templateSlug);
    setTemplateSlug(targetSlug);

    const parsedContent = parseStructuredContent(draft.structuredContent);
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

  // Confirm and execute draft deletion. The modal stays open (closeDisabled) while this runs.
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
            setTitle(DEFAULT_DIGEST_TITLE);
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

  return {
    targetLanguage,
    templateSlug,
    newsletter,
    setNewsletter,
    htmlContent,
    setHtmlContent,
    setTitle,
    textContent,
    setTextContent,
    activeTab,
    setActiveTab,
    previewDevice,
    setPreviewDevice,
    isSaving,
    statusMessage,
    setStatusMessage,
    recentDrafts,
    setRecentDrafts,
    isDraftPickerOpen,
    setIsDraftPickerOpen,
    isLoadingDrafts,
    draftLoadError,
    deleteDraftTarget,
    setDeleteDraftTarget,
    isDeletingDraft,
    draftPickerRef,
    compileForSlug,
    handleTemplateChange,
    handleLanguageChange,
    startNewDigest,
    loadDraft,
    handleSave,
    triggerDeleteDraft,
    handleConfirmDeleteDraft,
    setQueryParams,
  };
}

export type StudioEditor = ReturnType<typeof useStudioEditor>;
