import type { ReactNode } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import {
  GEMINI_MODELS,
  NOSTR_LINK_PROVIDERS,
  type GeminiModelName,
  type NostrWebClientProvider,
} from '@nostr-newsletter/core';
import { LANGUAGES } from '../../lib/languages';
import { StatusNotice } from './StatusNotice';
import { TEMPLATES } from './studioConstants';
import type { NewsletterActions } from './useNewsletterActions';
import type { StudioEditor } from './useStudioDrafts';

const SELECT_CLASS = 'w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none';

interface FieldSelectProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}

function FieldSelect({ label, value, onValueChange, children }: FieldSelectProps) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-300 mb-1">{label}</label>
      <select value={value} onChange={(e) => onValueChange(e.target.value)} className={SELECT_CLASS}>
        {children}
      </select>
    </div>
  );
}

interface PanelFieldsProps {
  editor: StudioEditor;
  actions: NewsletterActions;
}

function ModelSettingsFields({ editor, actions }: PanelFieldsProps) {
  return (
    <>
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
      <label className="block text-xs font-semibold text-slate-300 mb-1.5">Email Template Layout</label>
      <div className="space-y-2">
        {TEMPLATES.map((tmpl) => (
          <div
            key={tmpl.slug}
            onClick={() => editor.handleTemplateChange(tmpl.slug)}
            className={`cursor-pointer rounded-xl border p-2.5 transition-all flex items-center gap-3 ${
              editor.templateSlug === tmpl.slug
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
                {editor.templateSlug === tmpl.slug && (
                  <span className="text-[10px] text-purple-400 font-semibold uppercase tracking-wider shrink-0 ml-1">Active</span>
                )}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2 leading-tight">{tmpl.desc}</div>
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
  return (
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

      <ModelSettingsFields editor={editor} actions={actions} />

      <TemplateLayoutPicker editor={editor} />

      <div>
        <label className="block text-xs font-semibold text-slate-300 mb-1">Custom Instructions (Optional)</label>
        <textarea
          value={actions.customInstructions}
          onChange={(e) => actions.setCustomInstructions(e.target.value)}
          placeholder="e.g. Focus on Bitcoin development updates and keep editorial tone enthusiastic."
          rows={2}
          className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
        />
      </div>

      <button
        onClick={actions.handleSynthesize}
        disabled={actions.isSynthesizing}
        className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 py-3 text-xs font-bold text-white shadow-lg shadow-purple-600/30 transition-all hover:opacity-95 disabled:opacity-50"
      >
        {actions.isSynthesizing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        <span>{actions.isSynthesizing ? 'Synthesizing with Gemini...' : 'Synthesize Edition'}</span>
      </button>

      {actions.synthesisStatusMessage && <StatusNotice message={actions.synthesisStatusMessage} />}
    </div>
  );
}
