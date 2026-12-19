import { useState, useMemo, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  Code2,
  FileCode,
  Terminal,
  Globe,
  Palette,
  Sparkles,
  Save,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  isSendableProviderKey,
  isUserEmailProvider,
  type ProviderItem,
} from '../../lib/api';

interface SubscriptionEmbedModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function getSubscribeProviderReadiness(providers: ProviderItem[]): {
  blocked: boolean;
  message: string;
} {
  const activeKey = providers.find((p) => p.isDefault) || providers[0] || null;
  if (!activeKey) {
    return {
      blocked: false,
      message:
        'Double opt-in confirmation emails use built-in platform delivery unless you connect and verify a Resend or Mailchimp key in Settings.',
    };
  }
  if (!isUserEmailProvider(activeKey.provider)) {
    return {
      blocked: true,
      message:
        'Your connected email provider is no longer supported. Connect and verify a Resend or Mailchimp key in Settings so subscribe confirmation emails can be sent.',
    };
  }
  if (!isSendableProviderKey(activeKey)) {
    return {
      blocked: true,
      message:
        'Your email provider key is unverified — new subscriber confirmations will fail until you verify it in Settings. Changing a key’s From Email address also requires re-verification.',
    };
  }
  return {
    blocked: false,
    message: `Double opt-in confirmations send via your verified ${activeKey.provider.toUpperCase()} key${activeKey.fromEmail ? ` (${activeKey.fromEmail})` : ''}. Changing its From Email in Settings un-verifies the key until re-verified.`,
  };
}

type TabType = 'web-component' | 'html-form' | 'rest-api';

export function escapeAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

/**
 * Plain HTML form snippet. When Turnstile is enabled the widget is rendered inside the form,
 * which adds the `cf-turnstile-response` field the subscribe endpoint verifies.
 */
export function buildHtmlFormSnippet(options: {
  apiHost: string;
  creatorIdentifier: string;
  placeholder: string;
  buttonText: string;
  turnstileSiteKey?: string | null;
}): string {
  const turnstileScript = options.turnstileSiteKey
    ? `<script src="${TURNSTILE_SCRIPT_URL}" async defer></script>\n`
    : '';
  const turnstileWidget = options.turnstileSiteKey
    ? `  <div class="cf-turnstile" data-sitekey="${escapeAttr(options.turnstileSiteKey)}"></div>\n`
    : '';
  return `<!-- Plain HTML Form (Works on static sites) -->
${turnstileScript}<form action="${options.apiHost}/api/public/subscribe" method="POST">
  <input type="hidden" name="userId" value="${options.creatorIdentifier}" />
  <input 
    type="email" 
    name="email" 
    placeholder="${escapeAttr(options.placeholder)}" 
    required 
  />
${turnstileWidget}  <button type="submit">${escapeAttr(options.buttonText)}</button>
</form>`;
}

/**
 * REST API snippet. With Turnstile enabled, the request must include a token from a rendered widget.
 */
export function buildRestApiSnippet(options: {
  apiHost: string;
  creatorIdentifier: string;
  turnstileSiteKey?: string | null;
}): string {
  const tokenNote = options.turnstileSiteKey
    ? `# Turnstile bot protection is enabled: render the widget (site key ${options.turnstileSiteKey})\n# and send its token as "turnstileToken".\n`
    : '';
  const tokenField = options.turnstileSiteKey ? `,\n    "turnstileToken": "<token from the Turnstile widget>"` : '';
  return `# Direct REST API Subscription Call
${tokenNote}curl -X POST ${options.apiHost}/api/public/subscribe \\
  -H "Content-Type: application/json" \\
  -d '{
    "userId": "${options.creatorIdentifier}",
    "email": "reader@example.com",
    "source": "custom_form"${tokenField}
  }'`;
}

export function SubscriptionEmbedModal({ isOpen, onClose }: SubscriptionEmbedModalProps) {
  const { user, npub, profile, client } = useAuth();

  const apiHost = typeof window !== 'undefined' ? window.location.origin : '';
  const creatorIdentifier = npub || user?.pubkey || user?.id || '';
  const defaultTitle =
    profile?.displayName || (profile?.name ? `${profile.name}'s Newsletter` : 'Subscribe to Newsletter');

  // Allowed Origins state
  const [allowedOriginsInput, setAllowedOriginsInput] = useState<string>('');
  const [isSavingOrigins, setIsSavingOrigins] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [providers, setProviders] = useState<ProviderItem[]>([]);

  // Form customizer states
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [title, setTitle] = useState<string>(defaultTitle);
  const [description, setDescription] = useState<string>(
    'Get weekly curated Nostr insights delivered directly to your inbox.'
  );
  const [buttonText, setButtonText] = useState<string>('Subscribe');
  const [placeholder, setPlaceholder] = useState<string>('Enter your email address');
  const [activeTab, setActiveTab] = useState<TabType>('web-component');
  const [copied, setCopied] = useState<boolean>(false);

  // Turnstile site key (null when bot protection is not configured on the worker)
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    client
      .getPublicConfig()
      .then((res) => {
        if (isMounted && res.success && res.data) setTurnstileSiteKey(res.data.turnstileSiteKey);
      })
      .catch((err) => console.warn('Failed to load public config:', err));
    client
      .listProviders()
      .then((res) => {
        if (isMounted && res.success && res.data) setProviders(res.data);
      })
      .catch((err) => console.warn('Failed to load providers:', err));
    return () => {
      isMounted = false;
    };
  }, [isOpen, client]);

  // Load existing allowed origins from backend on open
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    const loadOrigins = async () => {
      try {
        const res = await client.getAllowedOrigins();
        if (isMounted && res.success && res.data?.allowedOrigins) {
          setAllowedOriginsInput(res.data.allowedOrigins.join(', '));
        }
      } catch (err) {
        console.warn('Failed to load allowed origins:', err);
      }
    };

    loadOrigins();
    return () => {
      isMounted = false;
    };
  }, [isOpen, client]);

  const handleSaveOrigins = async () => {
    setIsSavingOrigins(true);
    setSaveMessage(null);
    try {
      const res = await client.updateAllowedOrigins(allowedOriginsInput);
      if (res.success) {
        setSaveMessage({ type: 'success', text: 'Allowed domain(s) saved and protected.' });
        setTimeout(() => setSaveMessage(null), 3000);
      } else {
        throw new Error(res.error || 'Failed to save allowed origins');
      }
    } catch (err) {
      setSaveMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSavingOrigins(false);
    }
  };

  const cleanApiHost = useMemo(() => {
    return apiHost.trim().replace(/\/+$/, '');
  }, [apiHost]);

  const webComponentSnippet = useMemo(() => {
    return `<!-- Nostr Newsletter Subscription Web Component -->
<script src="${cleanApiHost}/api/public/embed.js" async></script>

<nostr-newsletter-signup
  user-id="${creatorIdentifier}"
  theme="${theme}"
  title="${escapeAttr(title)}"
  description="${escapeAttr(description)}"
  button-text="${escapeAttr(buttonText)}"
  placeholder="${escapeAttr(placeholder)}">
</nostr-newsletter-signup>`;
  }, [cleanApiHost, creatorIdentifier, theme, title, description, buttonText, placeholder]);

  const htmlFormSnippet = useMemo(
    () => buildHtmlFormSnippet({ apiHost: cleanApiHost, creatorIdentifier, placeholder, buttonText, turnstileSiteKey }),
    [cleanApiHost, creatorIdentifier, buttonText, placeholder, turnstileSiteKey]
  );

  const restApiSnippet = useMemo(
    () => buildRestApiSnippet({ apiHost: cleanApiHost, creatorIdentifier, turnstileSiteKey }),
    [cleanApiHost, creatorIdentifier, turnstileSiteKey]
  );

  const activeSnippet = useMemo(() => {
    switch (activeTab) {
      case 'web-component':
        return webComponentSnippet;
      case 'html-form':
        return htmlFormSnippet;
      case 'rest-api':
        return restApiSnippet;
    }
  }, [activeTab, webComponentSnippet, htmlFormSnippet, restApiSnippet]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.warn('Failed to copy to clipboard:', err);
    }
  };

  if (!isOpen) return null;

  const providerReadiness = getSubscribeProviderReadiness(providers);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
              <Code2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
                Subscription Form & Embed Widget
              </h2>
              <p className="text-xs text-slate-400">
                Authorize your website domain and generate responsive embed forms with double opt-in protection.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Confirmation Delivery Readiness Notice */}
        <div className="px-6 pt-4">
          <div
            role={providerReadiness.blocked ? 'alert' : 'status'}
            className={`flex items-start gap-2.5 rounded-xl p-3 text-xs leading-relaxed ${
              providerReadiness.blocked
                ? 'border border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border border-slate-800 bg-slate-950/70 text-slate-300'
            }`}
          >
            <AlertCircle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                providerReadiness.blocked ? 'text-amber-400' : 'text-indigo-400'
              }`}
            />
            <span>{providerReadiness.message}</span>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Settings Column */}
          <div className="lg:col-span-5 space-y-4">
            {/* Origin Protection Box */}
            <div className="p-4 rounded-xl border border-indigo-500/30 bg-indigo-950/20 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300 uppercase tracking-wider">
                <Globe className="w-4 h-4 text-indigo-400" />
                Authorized Website Domains
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                What website will you embed this form on? Only authorized domains can submit subscriptions to your list.
              </p>
              <div className="space-y-2">
                <input
                  type="text"
                  value={allowedOriginsInput}
                  onChange={(e) => setAllowedOriginsInput(e.target.value)}
                  placeholder="e.g. https://delirehberi.com, https://workouse.com"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500 transition-colors font-mono"
                />
                <button
                  type="button"
                  onClick={handleSaveOrigins}
                  disabled={isSavingOrigins}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium text-xs rounded-lg transition-colors shadow-sm"
                >
                  {isSavingOrigins ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving Domains...
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" /> Save Authorized Domains
                    </>
                  )}
                </button>
              </div>

              {saveMessage && (
                <div
                  className={`flex items-center gap-1.5 text-[11px] font-medium p-2 rounded-lg ${
                    saveMessage.type === 'success'
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  }`}
                >
                  {saveMessage.type === 'success' ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{saveMessage.text}</span>
                </div>
              )}
            </div>

            {/* Theme Selector */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-slate-400" /> Form Theme
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-all flex items-center justify-center gap-2 ${
                    theme === 'dark'
                      ? 'bg-slate-800 border-indigo-500 text-indigo-300 shadow-sm'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-indigo-400"></span> Dark Mode
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-all flex items-center justify-center gap-2 ${
                    theme === 'light'
                      ? 'bg-slate-800 border-indigo-500 text-indigo-300 shadow-sm'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-amber-300"></span> Light Mode
                </button>
              </div>
            </div>

            {/* Form Labels & Text */}
            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Heading Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Description / Subtitle
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500 transition-colors resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Button Label
                  </label>
                  <input
                    type="text"
                    value={buttonText}
                    onChange={(e) => setButtonText(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Placeholder
                  </label>
                  <input
                    type="text"
                    value={placeholder}
                    onChange={(e) => setPlaceholder(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Preview & Code Column */}
          <div className="lg:col-span-7 flex flex-col space-y-4">
            {/* Live Interactive Preview */}
            <div>
              <div className="flex items-center justify-between pb-1 mb-2 border-b border-slate-800">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Live Interactive Preview
                </span>
                <span className="text-[11px] text-slate-500">
                  {theme === 'dark' ? 'Dark Theme' : 'Light Theme'}
                </span>
              </div>

              <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 flex items-center justify-center min-h-[160px]">
                <div
                  className={`w-full max-w-md p-5 rounded-xl border shadow-lg transition-colors ${
                    theme === 'dark'
                      ? 'bg-slate-900 border-slate-800 text-slate-100'
                      : 'bg-white border-slate-200 text-slate-900'
                  }`}
                >
                  {title && <div className="font-bold text-base mb-1">{title}</div>}
                  {description && (
                    <p
                      className={`text-xs mb-4 leading-relaxed ${
                        theme === 'dark' ? 'text-slate-400' : 'text-slate-600'
                      }`}
                    >
                      {description}
                    </p>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      disabled
                      placeholder={placeholder}
                      className={`flex-1 px-3 py-2 text-xs rounded-lg border ${
                        theme === 'dark'
                          ? 'bg-slate-950 border-slate-700 text-slate-200'
                          : 'bg-slate-50 border-slate-300 text-slate-800'
                      }`}
                    />
                    <button
                      type="button"
                      disabled
                      className="px-4 py-2 bg-indigo-600 text-white font-semibold text-xs rounded-lg shadow-sm whitespace-nowrap cursor-default opacity-90"
                    >
                      {buttonText}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Code Snippets Box */}
            <div className="flex-1 flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                {/* Tabs */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setActiveTab('web-component')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                      activeTab === 'web-component'
                        ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" /> Web Component
                  </button>
                  <button
                    onClick={() => setActiveTab('html-form')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                      activeTab === 'html-form'
                        ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <FileCode className="w-3.5 h-3.5" /> HTML Form
                  </button>
                  <button
                    onClick={() => setActiveTab('rest-api')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                      activeTab === 'rest-api'
                        ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" /> REST API / cURL
                  </button>
                </div>

                {/* Copy Button */}
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Code
                    </>
                  )}
                </button>
              </div>

              {/* Code Pre Box */}
              <div className="mt-2 flex-1 relative bg-slate-950 border border-slate-800 rounded-xl p-3.5 font-mono text-xs text-slate-300 overflow-x-auto select-all">
                <pre className="whitespace-pre">{activeSnippet}</pre>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-between bg-slate-900/60 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span>Origin checking & double opt-in protection active.</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
