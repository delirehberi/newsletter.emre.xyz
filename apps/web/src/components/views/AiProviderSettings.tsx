import { useEffect, useState } from 'react';
import { Sparkles, Trash2, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { AiProviderSettings as AiProviderConfig } from '../../lib/api';
import { Alert, type AlertTone } from '../ui/Alert';

const BASE_URL_PLACEHOLDER = 'https://api.openai.com/v1';
const MODEL_PLACEHOLDER = 'gpt-4o-mini';

interface StatusMessage {
  tone: AlertTone;
  text: string;
}

export function AiProviderSettings() {
  const { client } = useAuth();

  const [config, setConfig] = useState<AiProviderConfig | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [baseUrl, setBaseUrl] = useState<string>('');
  const [model, setModel] = useState<string>('');
  const [apiKey, setApiKey] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRemoving, setIsRemoving] = useState<boolean>(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);

  const applyConfig = (next: AiProviderConfig | null) => {
    setConfig(next);
    setBaseUrl(next?.baseUrl ?? '');
    setModel(next?.model ?? '');
    setApiKey('');
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await client.getAiProvider();
        if (cancelled) return;
        if (!res.success) {
          throw new Error(res.error || 'Failed to load AI provider settings');
        }
        applyConfig(res.data ?? null);
      } catch (err) {
        if (!cancelled) setStatus({ tone: 'error', text: (err as Error).message });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [client]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setStatus(null);
    try {
      const trimmedKey = apiKey.trim();
      const res = await client.saveAiProvider({
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        apiKey: trimmedKey || undefined,
      });
      if (!res.success) {
        throw new Error(res.error || 'Failed to save AI provider');
      }
      applyConfig(res.data ?? null);
      setStatus({
        tone: 'success',
        text: 'AI provider saved. Newsletter synthesis now uses your endpoint and key, and is not charged credits.',
      });
    } catch (err) {
      setStatus({ tone: 'error', text: (err as Error).message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    setIsRemoving(true);
    setStatus(null);
    try {
      const res = await client.deleteAiProvider();
      if (!res.success) {
        throw new Error(res.error || 'Failed to remove AI provider');
      }
      applyConfig(null);
      setStatus({ tone: 'success', text: 'Your AI provider was removed. Synthesis uses the platform model again.' });
    } catch (err) {
      setStatus({ tone: 'error', text: (err as Error).message });
    } finally {
      setIsRemoving(false);
    }
  };

  const canSave = !isSaving && baseUrl.trim() !== '' && model.trim() !== '' && (config !== null || apiKey.trim() !== '');

  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-6 space-y-5">
      <div className="flex items-center gap-2.5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-brand/10 text-brand-text border border-brand/20">
          <Sparkles className="size-4.5" />
        </div>
        <div>
          <h3 className="font-bold text-white text-base">AI Provider (Bring Your Own Key)</h3>
          <p className="text-xs text-fg-body mt-0.5">
            Use any OpenAI-compatible chat completions endpoint for newsletter synthesis. The key is encrypted at rest
            with AES-256-GCM and is never shown again.
          </p>
        </div>
      </div>

      {status && <Alert tone={status.tone}>{status.text}</Alert>}

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-fg-body">
          <Loader2 className="size-3.5 animate-spin" />
          <span>Loading AI provider settings...</span>
        </div>
      ) : (
        <form onSubmit={handleSave} className="rounded-xl border border-line bg-app p-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-fg-body mb-1">Base URL *</label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={BASE_URL_PLACEHOLDER}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs font-mono text-white placeholder-fg-faint focus:border-brand focus:outline-none"
              required
            />
            <p className="text-[11px] text-fg-faint mt-1">
              Must be a public HTTPS endpoint. Requests are sent to {'{base URL}'}/chat/completions.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-fg-body mb-1">Model *</label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={MODEL_PLACEHOLDER}
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs font-mono text-white placeholder-fg-faint focus:border-brand focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-fg-body mb-1">
              API Key {config ? '(leave blank to keep the stored key)' : '*'}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={config?.hasApiKey ? '••••••••' : 'sk-...'}
              autoComplete="off"
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs font-mono text-white placeholder-fg-faint focus:border-brand focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            {config ? (
              <button
                type="button"
                onClick={handleRemove}
                disabled={isRemoving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-error/40 px-3 py-2 text-xs font-semibold text-error-200 transition-colors hover:bg-error/20 disabled:opacity-50"
              >
                {isRemoving ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                <span>Remove provider</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={!canSave}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-brand-strong disabled:opacity-50"
            >
              {isSaving ? 'Saving & Encrypting...' : 'Save AI Provider'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
