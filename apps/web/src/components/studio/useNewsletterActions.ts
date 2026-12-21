import { useState } from 'react';
import type { GeminiModelName, NostrWebClientProvider } from '@nostr-newsletter/core';
import { useAuth } from '../../context/AuthContext';
import type { NostrActivity, StatusMessage } from './useNostrActivity';
import { parseStructuredContent } from './structuredContent';
import type { StudioEditor } from './useStudioEditor';

const DEFAULT_MODEL_TIER: GeminiModelName = 'gemini-3.8-flash';
const DEFAULT_LINK_PROVIDER: NostrWebClientProvider = 'primal';
const MAX_RECENT_DRAFTS = 5;

export interface NewsletterActions {
  modelTier: GeminiModelName;
  setModelTier: (tier: GeminiModelName) => void;
  linkProvider: NostrWebClientProvider;
  setLinkProvider: (provider: NostrWebClientProvider) => void;
  customInstructions: string;
  setCustomInstructions: (value: string) => void;
  isSynthesizing: boolean;
  synthesisStatusMessage: StatusMessage | null;
  handleSynthesize: () => Promise<void>;
  testRecipient: string;
  setTestRecipient: (value: string) => void;
  isTestSending: boolean;
  testSendStatusMessage: StatusMessage | null;
  handleTestSend: (e: React.FormEvent) => Promise<void>;
  resetSynthesisSettings: () => void;
}

/**
 * Synthesis settings (model, link client, custom instructions), the Gemini
 * synthesis call and the test-send dispatch for the current newsletter.
 */
export function useNewsletterActions(editor: StudioEditor, activity: NostrActivity): NewsletterActions {
  const { client, refreshBalance } = useAuth();

  const [modelTier, setModelTier] = useState<GeminiModelName>(DEFAULT_MODEL_TIER);
  const [linkProvider, setLinkProvider] = useState<NostrWebClientProvider>(DEFAULT_LINK_PROVIDER);
  const [customInstructions, setCustomInstructions] = useState<string>('');
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [synthesisStatusMessage, setSynthesisStatusMessage] = useState<StatusMessage | null>(null);
  const [testRecipient, setTestRecipient] = useState<string>('');
  const [isTestSending, setIsTestSending] = useState<boolean>(false);
  const [testSendStatusMessage, setTestSendStatusMessage] = useState<StatusMessage | null>(null);

  // Run AI Synthesis
  const handleSynthesize = async () => {
    setIsSynthesizing(true);
    setSynthesisStatusMessage(null);
    try {
      const res = await client.synthesizeNewsletter({
        modelTier,
        targetLanguage: editor.targetLanguage,
        linkProvider,
        templateSlug: editor.templateSlug,
        rawEvents: activity.fetchedEvents,
        contentTypes: activity.selectedContentTypes,
        customInstructions,
      });

      if (res.success && res.data) {
        const saved = res.data.newsletter;
        editor.setNewsletter(saved);
        editor.setTitle(saved.title);
        const parsedContent = parseStructuredContent(saved.structuredContent);
        if (parsedContent) {
          const compiled = editor.compileForSlug(
            editor.templateSlug,
            parsedContent,
            saved.title,
            saved.subtitle || undefined,
            undefined,
            saved.targetLanguage || editor.targetLanguage
          );
          editor.setHtmlContent(compiled.html);
          editor.setTextContent(compiled.text);
        } else {
          editor.setHtmlContent(saved.htmlContent || '');
          editor.setTextContent('');
        }
        // Prepend to draft picker so the user can switch back to it later.
        editor.setRecentDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)].slice(0, MAX_RECENT_DRAFTS));
        editor.setQueryParams({ id: saved.id }, true);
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

  // Send Test Email
  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const newsletter = editor.newsletter;
    if (!newsletter || !testRecipient.trim()) return;
    setIsTestSending(true);
    setTestSendStatusMessage(null);
    editor.setStatusMessage(null);
    try {
      const res = await client.testSendNewsletter(newsletter.id, testRecipient.trim());
      if (res.success) {
        const msg = { type: 'success' as const, text: `Test email sent to ${testRecipient.trim()}!` };
        setTestSendStatusMessage(msg);
        editor.setStatusMessage(msg);
      } else {
        throw new Error(res.error || 'Test send failed');
      }
    } catch (err) {
      const msg = { type: 'error' as const, text: (err as Error).message };
      setTestSendStatusMessage(msg);
      editor.setStatusMessage(msg);
    } finally {
      setIsTestSending(false);
    }
  };

  const resetSynthesisSettings = () => {
    setCustomInstructions('');
    setSynthesisStatusMessage(null);
  };

  return {
    modelTier,
    setModelTier,
    linkProvider,
    setLinkProvider,
    customInstructions,
    setCustomInstructions,
    isSynthesizing,
    synthesisStatusMessage,
    handleSynthesize,
    testRecipient,
    setTestRecipient,
    isTestSending,
    testSendStatusMessage,
    handleTestSend,
    resetSynthesisSettings,
  };
}
