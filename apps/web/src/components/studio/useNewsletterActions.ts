import { useState, type Dispatch, type SetStateAction } from 'react';
import type { GeminiModelName, NostrWebClientProvider } from '@nostr-newsletter/core';
import { useAuth } from '../../context/AuthContext';
import type { NewsletterItem } from '../../lib/api';
import type { NostrActivity, StatusMessage } from './useNostrActivity';
import { parseStructuredContent } from './structuredContent';
import type { StudioEditor } from './useStudioDrafts';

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

interface SynthesisSettings {
  modelTier: GeminiModelName;
  setModelTier: Dispatch<SetStateAction<GeminiModelName>>;
  linkProvider: NostrWebClientProvider;
  setLinkProvider: Dispatch<SetStateAction<NostrWebClientProvider>>;
  customInstructions: string;
  setCustomInstructions: Dispatch<SetStateAction<string>>;
}

/** Gemini model, link client and custom instructions chosen for the next synthesis. */
function useSynthesisSettings(): SynthesisSettings {
  const [modelTier, setModelTier] = useState<GeminiModelName>(DEFAULT_MODEL_TIER);
  const [linkProvider, setLinkProvider] = useState<NostrWebClientProvider>(DEFAULT_LINK_PROVIDER);
  const [customInstructions, setCustomInstructions] = useState<string>('');
  return { modelTier, setModelTier, linkProvider, setLinkProvider, customInstructions, setCustomInstructions };
}

/**
 * Puts a synthesized edition into the editor: compiled preview, draft list
 * entry (most recent first) and the `id` query parameter.
 */
function applySynthesizedEdition(editor: StudioEditor, saved: NewsletterItem): void {
  editor.setNewsletter(saved);
  editor.setTitle(saved.title);
  const parsedContent = parseStructuredContent(saved.structuredContent);
  if (parsedContent) {
    const compiled = editor.compileForSlug({
      slug: editor.templateSlug,
      contentData: parsedContent,
      issueTitle: saved.title,
      issueSubtitle: saved.subtitle || undefined,
      languageOverride: saved.targetLanguage || editor.targetLanguage,
    });
    editor.setHtmlContent(compiled.html);
    editor.setTextContent(compiled.text);
  } else {
    editor.setHtmlContent(saved.htmlContent || '');
    editor.setTextContent('');
  }
  // Prepend to draft picker so the user can switch back to it later.
  editor.setRecentDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)].slice(0, MAX_RECENT_DRAFTS));
  editor.setQueryParams({ id: saved.id }, true);
}

interface Synthesis {
  isSynthesizing: boolean;
  synthesisStatusMessage: StatusMessage | null;
  setSynthesisStatusMessage: Dispatch<SetStateAction<StatusMessage | null>>;
  handleSynthesize: () => Promise<void>;
}

/** Runs the Gemini synthesis over the fetched activity and applies the resulting edition. */
function useSynthesis(editor: StudioEditor, activity: NostrActivity, settings: SynthesisSettings): Synthesis {
  const { client, refreshBalance } = useAuth();
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [synthesisStatusMessage, setSynthesisStatusMessage] = useState<StatusMessage | null>(null);

  const handleSynthesize = async () => {
    setIsSynthesizing(true);
    setSynthesisStatusMessage(null);
    try {
      const res = await client.synthesizeNewsletter({
        modelTier: settings.modelTier,
        targetLanguage: editor.targetLanguage,
        linkProvider: settings.linkProvider,
        templateSlug: editor.templateSlug,
        rawEvents: activity.fetchedEvents,
        contentTypes: activity.selectedContentTypes,
        customInstructions: settings.customInstructions,
      });
      if (!res.success || !res.data) {
        throw new Error(res.error || 'AI Synthesis failed');
      }
      applySynthesizedEdition(editor, res.data.newsletter);
      await refreshBalance();
      const { creditCost, remainingCredits } = res.data;
      setSynthesisStatusMessage({
        type: 'success',
        text: `Edition synthesized successfully with Gemini (${creditCost} credit${creditCost !== 1 ? 's' : ''} consumed, ${remainingCredits} remaining).`,
      });
    } catch (err) {
      setSynthesisStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSynthesizing(false);
    }
  };

  return { isSynthesizing, synthesisStatusMessage, setSynthesisStatusMessage, handleSynthesize };
}

interface TestSend {
  testRecipient: string;
  setTestRecipient: Dispatch<SetStateAction<string>>;
  isTestSending: boolean;
  testSendStatusMessage: StatusMessage | null;
  handleTestSend: (e: React.FormEvent) => Promise<void>;
}

/** Test-email form for the current draft; the result is shown both inline and in the Studio status bar. */
function useTestSend(editor: StudioEditor): TestSend {
  const { client } = useAuth();
  const [testRecipient, setTestRecipient] = useState<string>('');
  const [isTestSending, setIsTestSending] = useState<boolean>(false);
  const [testSendStatusMessage, setTestSendStatusMessage] = useState<StatusMessage | null>(null);

  const handleTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const newsletter = editor.newsletter;
    if (!newsletter || !testRecipient.trim()) return;
    setIsTestSending(true);
    setTestSendStatusMessage(null);
    editor.setStatusMessage(null);
    try {
      const res = await client.testSendNewsletter(newsletter.id, testRecipient.trim());
      if (!res.success) {
        throw new Error(res.error || 'Test send failed');
      }
      const msg = { type: 'success' as const, text: `Test email sent to ${testRecipient.trim()}!` };
      setTestSendStatusMessage(msg);
      editor.setStatusMessage(msg);
    } catch (err) {
      const msg = { type: 'error' as const, text: (err as Error).message };
      setTestSendStatusMessage(msg);
      editor.setStatusMessage(msg);
    } finally {
      setIsTestSending(false);
    }
  };

  return { testRecipient, setTestRecipient, isTestSending, testSendStatusMessage, handleTestSend };
}

/**
 * Synthesis settings (model, link client, custom instructions), the Gemini
 * synthesis call and the test-send dispatch for the current newsletter.
 */
export function useNewsletterActions(editor: StudioEditor, activity: NostrActivity): NewsletterActions {
  const settings = useSynthesisSettings();
  const synthesis = useSynthesis(editor, activity, settings);
  const testSend = useTestSend(editor);

  const resetSynthesisSettings = () => {
    settings.setCustomInstructions('');
    synthesis.setSynthesisStatusMessage(null);
  };

  return {
    modelTier: settings.modelTier,
    setModelTier: settings.setModelTier,
    linkProvider: settings.linkProvider,
    setLinkProvider: settings.setLinkProvider,
    customInstructions: settings.customInstructions,
    setCustomInstructions: settings.setCustomInstructions,
    isSynthesizing: synthesis.isSynthesizing,
    synthesisStatusMessage: synthesis.synthesisStatusMessage,
    handleSynthesize: synthesis.handleSynthesize,
    testRecipient: testSend.testRecipient,
    setTestRecipient: testSend.setTestRecipient,
    isTestSending: testSend.isTestSending,
    testSendStatusMessage: testSend.testSendStatusMessage,
    handleTestSend: testSend.handleTestSend,
    resetSynthesisSettings,
  };
}
