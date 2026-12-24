import { useEffect, useState, type ReactNode } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import {
  GEMINI_MODELS,
  NOSTR_LINK_PROVIDERS,
  type GeminiModelName,
  type NostrWebClientProvider,
} from '@nostr-newsletter/core';
import { useAuth } from '../../context/AuthContext';
import type { AiProviderSettings } from '../../lib/api';
import { LANGUAGES } from '../../lib/languages';
import { StatusNotice } from './StatusNotice';
import { TEMPLATES } from './studioConstants';
import type { NewsletterActions } from './useNewsletterActions';
import type { StudioEditor } from './useStudioDrafts';

const SELECT_CLASS = 'w-full rounded-xl border border-line bg-app px-3 py-2 text-xs text-white focus:border-brand focus:outline-none';

interface FieldSelectProps {
  label: string;
  value: string;
  onValueChange?: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
}

function FieldSelect({ label, value, onValueChange, children, disabled = false }: FieldSelectProps) {
  return (
    <div>
      <label className="block text-xs font-semibold text-fg-body mb-1">{label}</label>
      <select
        value={value}
        onChange={(e) => onValueChange?.(e.target.value)}
        disabled={disabled}
        className={`${SELECT_CLASS} disabled:opacity-50`}
      >
        {children}
      </select>
    </div>
  );
}

export interface PanelFieldsProps {
  editor: StudioEditor;
  actions: NewsletterActions;
  /** The creator's own AI endpoint, when one is configured; it replaces the Gemini tier for this edition. */
  aiProvider: AiProviderSettings | null;
}

export function ModelSettingsFields({ editor, actions, aiProvider }: PanelFieldsProps) {
  return (
    <>
      {aiProvider ? (
        <>
          <p className="text-[11px] text-fg-muted">
            Synthesis runs on your own endpoint, so no credits are charged. Remove your AI provider in Settings to use
            Gemini tiers again.
          </p>
          <FieldSelect label="AI Model" value={aiProvider.model} disabled>
            <option value={aiProvider.model}>{`${aiProvider.model} — ${aiProvider.baseUrl}`}</option>
          </FieldSelect>
        </>
      ) : (
        <FieldSelect
          label="Gemini Model Tier"
          value={actions.modelTier}
          onValueChange={(value) => actions.setModelTier(value as GeminiModelName)}
        >
          {Object.values(GEMINI_MODELS).map((model) => (
            <option key={model.id} value={model.id}>
              {`${model.name} — ${model.tier === 'premium' ? 'Premium' : 'Free'} (${model.creditCost} ${model.creditCost === 1 ? 'credit' : 'credits'})`}
            </option>
          ))}
        </FieldSelect>
      )}


      <FieldSelect
        label="Nostr Web Client for Links"
        value={actions.linkProvider}
        onValueChange={(value) => actions.setLinkProvider(value as NostrWebClientProvider)}
      >
        {NOSTR_LINK_PROVIDERS.map((prov) => (
          <option key={prov.id} value={prov.id}>
            {prov.name} ({prov.domain})
          </option>
        ))}
      </FieldSelect>

      <FieldSelect label="Target Language" value={editor.targetLanguage} onValueChange={editor.handleLanguageChange}>
        {LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.name}
          </option>
        ))}
      </FieldSelect>
    </>
  );
}

function TemplateLayoutPicker({ editor }: { editor: StudioEditor }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-fg-body mb-1.5">Email Template Layout</label>
      <div className="space-y-2">
        {TEMPLATES.map((tmpl) => (
          <div
            key={tmpl.slug}
            onClick={() => editor.handleTemplateChange(tmpl.slug)}
            className={`cursor-pointer rounded-xl border p-2.5 transition-all flex items-center gap-3 ${
              editor.templateSlug === tmpl.slug
                ? 'border-brand bg-brand/10 shadow-sm shadow-brand/10'
                : 'border-line bg-app hover:border-line-strong'
            }`}
          >
            <img
              src={tmpl.thumbnail}
              alt={tmpl.name}
              className="size-12 rounded-lg object-cover border border-line shrink-0"
              loading="lazy"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-white truncate">{tmpl.name}</span>
                  {tmpl.badge && (
                    <span className="rounded-full bg-raised px-2 py-0.5 text-[9px] font-semibold text-fg-muted">
                      {tmpl.badge}
                    </span>
                  )}
                </div>
                {editor.templateSlug === tmpl.slug && (
                  <span className="text-[10px] text-brand-text font-semibold uppercase tracking-wider shrink-0 ml-1">Active</span>
                )}
              </div>
              <div className="text-[10px] text-fg-muted mt-0.5 line-clamp-2 leading-tight">{tmpl.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface SynthesisSettingsPanelProps {
  editor: StudioEditor;
  actions: NewsletterActions;
}

/** Step 2 of the Studio: Gemini model, link client, language, layout and custom instructions, then synthesize. */
export function SynthesisSettingsPanel({ editor, actions }: SynthesisSettingsPanelProps) {
  const { client } = useAuth();
  const [aiProviderState, setAiProviderState] = useState<
    | { status: 'loading' }
    | { status: 'ready'; config: AiProviderSettings | null }
    | { status: 'error'; message: string }
  >({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    client
      .getAiProvider()
      .then((res) => {
        if (cancelled) return;
        setAiProviderState(
          res.success
            ? { status: 'ready', config: res.data ?? null }
            : { status: 'error', message: res.error || 'Failed to load AI provider settings' }
        );
      })
      .catch((err: unknown) => {
        if (!cancelled) setAiProviderState({ status: 'error', message: (err as Error).message });
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const aiProvider = aiProviderState.status === 'ready' ? aiProviderState.config : null;

  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-full bg-brand-strong text-xs font-bold text-white">
            2
          </span>
          <h3 className="font-bold text-white text-sm">{aiProvider ? 'AI Synthesis' : 'Gemini AI Synthesis'}</h3>
        </div>
        <span className="text-[11px] font-semibold text-brand-text">
          {aiProvider ? 'Your AI provider' : 'Google GenAI'}
        </span>
      </div>
      {aiProviderState.status === 'error' && (
        <p className="text-[11px] text-warning-400">
          Could not load your AI provider settings ({aiProviderState.message}). Synthesis will use the platform default.
        </p>
      )}

      <ModelSettingsFields editor={editor} actions={actions} aiProvider={aiProvider} />

      <TemplateLayoutPicker editor={editor} />

      <div>
        <label className="block text-xs font-semibold text-fg-body mb-1">Custom Instructions (Optional)</label>
        <textarea
          value={actions.customInstructions}
          onChange={(e) => actions.setCustomInstructions(e.target.value)}
          placeholder="e.g. Focus on Bitcoin development updates and keep editorial tone enthusiastic."
          rows={2}
          className="w-full rounded-xl border border-line bg-app p-2.5 text-xs text-white placeholder-fg-faint focus:border-brand focus:outline-none"
        />
      </div>

      <button
        onClick={actions.handleSynthesize}
        disabled={actions.isSynthesizing}
        className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-strong to-info-600 py-3 text-xs font-bold text-white shadow-lg shadow-brand-strong/30 transition-all hover:opacity-95 disabled:opacity-50"
      >
        {actions.isSynthesizing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        <span>{actions.isSynthesizing ? 'Synthesizing...' : 'Synthesize Edition'}</span>
      </button>

      {actions.synthesisStatusMessage && <StatusNotice message={actions.synthesisStatusMessage} />}
    </div>
  );
}
