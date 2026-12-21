import { useState, type Dispatch, type SetStateAction } from 'react';
import type { TemplateSlug } from '@nostr-newsletter/templates';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import type { StatusMessage } from './useNostrActivity';
import { changeLanguage, changeTemplate } from './studioWorkspaceActions';
import { useStudioWorkspace, type StudioWorkspace } from './useStudioWorkspace';

export interface StudioEditorCore extends StudioWorkspace {
  isSaving: boolean;
  statusMessage: StatusMessage | null;
  setStatusMessage: Dispatch<SetStateAction<StatusMessage | null>>;
  setQueryParams: ReturnType<typeof useRouter>['setQueryParams'];
  handleSave: () => Promise<void>;
  handleTemplateChange: (slug: TemplateSlug) => void;
  handleLanguageChange: (language: string) => void;
}

/**
 * Editor state for the Studio: the working copy and its preview (via
 * `useStudioWorkspace`), saving the open draft, and the layout/language switches.
 */
export function useStudioEditor(): StudioEditorCore {
  const { client } = useAuth();
  const { setQueryParams } = useRouter();
  const workspace = useStudioWorkspace();
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);

  const handleSave = async () => {
    const { newsletter, title, htmlContent, setNewsletter, setHtmlContent } = workspace;
    if (!newsletter) return;
    setIsSaving(true);
    try {
      const res = await client.updateNewsletter(newsletter.id, { title, htmlContent });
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

  return {
    ...workspace,
    isSaving,
    statusMessage,
    setStatusMessage,
    setQueryParams,
    handleSave,
    handleTemplateChange: (slug) => changeTemplate(workspace, slug),
    handleLanguageChange: (language) => changeLanguage(workspace, language),
  };
}
