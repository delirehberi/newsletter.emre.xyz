import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { NewsletterItem } from '../../lib/api';
import { resetWorkspace, showDraft } from './studioWorkspaceActions';
import type { StudioEditorCore } from './useStudioEditor';

const DRAFT_LOAD_ERROR_MESSAGE = 'Draft could not be loaded. Please try again.';
const DRAFT_LIST_PAGE = 1;
const DRAFT_LIST_PAGE_SIZE = 10;

type StudioClient = ReturnType<typeof useAuth>['client'];

export interface DraftList {
  recentDrafts: NewsletterItem[];
  setRecentDrafts: Dispatch<SetStateAction<NewsletterItem[]>>;
  isDraftPickerOpen: boolean;
  setIsDraftPickerOpen: Dispatch<SetStateAction<boolean>>;
  draftPickerRef: RefObject<HTMLDivElement | null>;
}

/** Recent drafts for the header picker, with the picker's open state and outside-click close. */
function useDraftList(): DraftList {
  const [recentDrafts, setRecentDrafts] = useState<NewsletterItem[]>([]);
  const [isDraftPickerOpen, setIsDraftPickerOpen] = useState<boolean>(false);
  const draftPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (draftPickerRef.current && !draftPickerRef.current.contains(e.target as Node)) {
        setIsDraftPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return { recentDrafts, setRecentDrafts, isDraftPickerOpen, setIsDraftPickerOpen, draftPickerRef };
}

/** Finds the requested draft in the listed drafts, or fetches it directly when it is not listed. */
async function findRequestedDraft(
  client: StudioClient,
  drafts: NewsletterItem[],
  requestedId: string
): Promise<NewsletterItem | null> {
  const listed = drafts.find((draft) => draft.id === requestedId);
  if (listed) return listed;
  const single = await client.getNewsletter(requestedId);
  return single.success && single.data ? single.data : null;
}

export interface DraftHydration {
  isLoadingDrafts: boolean;
  draftLoadError: string | null;
}

/** A failed load may refresh the preview, but must retain the active draft's identity and title. */
export function showHydrationFailure(
  editor: Pick<StudioEditorCore, 'templateSlug' | 'compileForSlug' | 'setHtmlContent' | 'setTextContent'>,
  requestedId: string | null | undefined,
  setDraftLoadError: Dispatch<SetStateAction<string | null>>
): void {
  if (requestedId) {
    setDraftLoadError(DRAFT_LOAD_ERROR_MESSAGE);
    return;
  }
  const compiled = editor.compileForSlug({ slug: editor.templateSlug });
  editor.setHtmlContent(compiled.html);
  editor.setTextContent(compiled.text);
}

/** Without a requested draft the blank workspace is shown; a requested draft that failed is reported instead. */
function showFallbackWorkspace(
  editor: StudioEditorCore,
  requestedId: string | null | undefined,
  setDraftLoadError: Dispatch<SetStateAction<string | null>>
): void {
  if (requestedId) {
    setDraftLoadError(DRAFT_LOAD_ERROR_MESSAGE);
    return;
  }
  resetWorkspace(editor);
}

/**
 * Loads the recent drafts on mount and whenever the requested newsletter id changes.
 * A requested draft that cannot be loaded shows an error instead of a blank workspace.
 */
function useDraftHydration(
  initialNewsletterId: string | null | undefined,
  editor: StudioEditorCore,
  setRecentDrafts: DraftList['setRecentDrafts']
): DraftHydration {
  const { client } = useAuth();
  const [isLoadingDrafts, setIsLoadingDrafts] = useState<boolean>(false);
  const [draftLoadError, setDraftLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const hydrateDrafts = async () => {
      setIsLoadingDrafts(true);
      setDraftLoadError(null);
      try {
        const res = await client.listNewsletters(DRAFT_LIST_PAGE, DRAFT_LIST_PAGE_SIZE);
        if (cancelled) return;
        const drafts = res.success && res.data ? res.data.items : [];
        if (drafts.length > 0) {
          setRecentDrafts(drafts);
          if (initialNewsletterId) {
            const targetDraft = await findRequestedDraft(client, drafts, initialNewsletterId);
            if (cancelled) return;
            if (targetDraft) {
              showDraft(editor, targetDraft);
              return;
            }
          }
        }
        showFallbackWorkspace(editor, initialNewsletterId, setDraftLoadError);
      } catch (err) {
        if (cancelled) return;
        console.error('[StudioView] hydrateDrafts error:', err);
        showHydrationFailure(editor, initialNewsletterId, setDraftLoadError);
      } finally {
        if (!cancelled) setIsLoadingDrafts(false);
      }
    };

    hydrateDrafts();
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNewsletterId]);

  return { isLoadingDrafts, draftLoadError };
}

/** Opens a draft from the picker or after deletion: workspace, picker close, URL and status. */
function openDraft(editor: StudioEditorCore, list: DraftList, draft: NewsletterItem): void {
  showDraft(editor, draft);
  list.setIsDraftPickerOpen(false);
  editor.setQueryParams({ id: draft.id });
  editor.setStatusMessage({ type: 'success', text: `Loaded draft: "${draft.title}"` });
}

/** Starts a blank digest workspace in the current language, keeping the URL free of a draft id. */
function startNewDigest(editor: StudioEditorCore, list: DraftList): void {
  resetWorkspace(editor, editor.targetLanguage);
  list.setIsDraftPickerOpen(false);
  editor.setQueryParams({ id: null });
  editor.setStatusMessage({ type: 'success', text: 'Started a new AI Digest session.' });
}

/** Removes the deleted draft from the list and moves the workspace off it when it was open. */
function afterDraftDeleted(editor: StudioEditorCore, list: DraftList, deleted: NewsletterItem): void {
  const updatedDrafts = list.recentDrafts.filter((draft) => draft.id !== deleted.id);
  list.setRecentDrafts(updatedDrafts);

  if (editor.newsletter?.id === deleted.id) {
    const [nextDraft] = updatedDrafts;
    if (nextDraft) {
      openDraft(editor, list, nextDraft);
    } else {
      resetWorkspace(editor);
      editor.setQueryParams({ id: null });
    }
  }

  editor.setStatusMessage({
    type: 'success',
    text: `Draft "${deleted.title}" was successfully deleted.`,
  });
}

export interface DraftDeletion {
  deleteDraftTarget: NewsletterItem | null;
  setDeleteDraftTarget: Dispatch<SetStateAction<NewsletterItem | null>>;
  isDeletingDraft: boolean;
  triggerDeleteDraft: (draft: NewsletterItem, e?: React.MouseEvent) => void;
  handleConfirmDeleteDraft: () => Promise<void>;
}

/** Delete confirmation state. `isDeletingDraft` keeps the modal from closing while the request runs. */
function useDraftDeletion(editor: StudioEditorCore, list: DraftList): DraftDeletion {
  const { client } = useAuth();
  const [deleteDraftTarget, setDeleteDraftTarget] = useState<NewsletterItem | null>(null);
  const [isDeletingDraft, setIsDeletingDraft] = useState<boolean>(false);

  const triggerDeleteDraft = (draft: NewsletterItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setDeleteDraftTarget(draft);
  };

  const handleConfirmDeleteDraft = async () => {
    if (!deleteDraftTarget) return;
    setIsDeletingDraft(true);
    try {
      const res = await client.deleteNewsletter(deleteDraftTarget.id);
      if (!res.success) {
        throw new Error(res.error || 'Failed to delete draft');
      }
      afterDraftDeleted(editor, list, deleteDraftTarget);
      setDeleteDraftTarget(null);
      list.setIsDraftPickerOpen(false);
    } catch (err) {
      editor.setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsDeletingDraft(false);
    }
  };

  return { deleteDraftTarget, setDeleteDraftTarget, isDeletingDraft, triggerDeleteDraft, handleConfirmDeleteDraft };
}

/**
 * Draft list, picker, hydration and deletion for the Studio. `loadDraft` and
 * `startNewDigest` are the picker-facing entry points that also update the URL and status.
 */
export function useStudioDrafts(initialNewsletterId: string | null | undefined, editor: StudioEditorCore) {
  const list = useDraftList();
  const hydration = useDraftHydration(initialNewsletterId, editor, list.setRecentDrafts);
  const deletion = useDraftDeletion(editor, list);

  return {
    ...list,
    ...hydration,
    ...deletion,
    loadDraft: (draft: NewsletterItem) => openDraft(editor, list, draft),
    startNewDigest: () => startNewDigest(editor, list),
  };
}

export type StudioDrafts = ReturnType<typeof useStudioDrafts>;

/** Everything the Studio panels read: the working copy plus the draft list and deletion flow. */
export type StudioEditor = StudioEditorCore & StudioDrafts;
