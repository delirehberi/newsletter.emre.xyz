import { AlertCircle, Check, Loader2, Sparkles } from 'lucide-react';
import {
  GEMINI_MODELS,
  NOSTR_LINK_PROVIDERS,
  type GeminiModelName,
  type NostrWebClientProvider,
} from '@nostr-newsletter/core';
import { LANGUAGES } from '../../lib/languages';
import type { NewsletterActions } from './useNewsletterActions';
import type { StudioEditor } from './useStudioEditor';
import { TEMPLATES } from './studioConstants';

interface SynthesisSettingsPanelProps {
  editor: StudioEditor;
  actions: NewsletterActions;
}

/** Step 2 of the Studio: Gemini model, link client, language, layout and custom instructions, then synthesize. */
export function SynthesisSettingsPanel({ editor, actions }: SynthesisSettingsPanelProps) {
  const {
    targetLanguage,
    handleLanguageChange,
    templateSlug,
    handleTemplateChange,
  } = editor;
  const {
    modelTier,
    setModelTier,
    linkProvider,
    setLinkProvider,
    customInstructions,
    setCustomInstructions,
    isSynthesizing,
    synthesisStatusMessage,
    handleSynthesize,
  } = actions;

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
          {Object.values(GEMINI_MODELS).map((model) => (
            <option key={model.id} value={model.id}>
              {`${model.name} — ${model.tier === 'premium' ? 'Premium' : 'Free'} (${model.creditCost} ${model.creditCost === 1 ? 'credit' : 'credits'})`}
            </option>
          ))}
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
  );
}
