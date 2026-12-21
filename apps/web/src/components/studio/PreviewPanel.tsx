import { Code, Eye, FileText, Monitor, Send, Smartphone, Sparkles } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { CrossPublishPanel } from '../CrossPublishPanel';
import { DmBroadcastPanel } from '../DmBroadcastPanel';
import type { NewsletterActions } from './useNewsletterActions';
import type { StudioEditor } from './useStudioEditor';
import { TEMPLATES } from './studioConstants';

interface PreviewPanelProps {
  editor: StudioEditor;
  actions: NewsletterActions;
}

/** Right column of the Studio: layout/HTML/text preview, publishing panels and the test-send form. */
export function PreviewPanel({ editor, actions }: PreviewPanelProps) {
  const {
    newsletter,
    setNewsletter,
    templateSlug,
    htmlContent,
    setHtmlContent,
    textContent,
    activeTab,
    setActiveTab,
    previewDevice,
    setPreviewDevice,
  } = editor;
  const {
    testRecipient,
    setTestRecipient,
    isTestSending,
    testSendStatusMessage,
    handleTestSend,
  } = actions;

  return (
    <div className="space-y-4 lg:col-span-7">
      {/* Sample preview notification banner when exploring templates before first draft */}
      {!newsletter && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs text-purple-300">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 shrink-0 text-purple-400" />
            <span>
              <strong>Layout Preview:</strong> {TEMPLATES.find((t) => t.slug === templateSlug)?.name} (Sample Data)
            </span>
          </div>
          <span className="text-[11px] text-purple-400 font-medium hidden sm:inline">
            Fetch Nostr notes &amp; click &quot;Synthesize Edition&quot;
          </span>
        </div>
      )}

      {/* Preview Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        {/* View Mode */}
        <div className="flex items-center gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
          <button
            onClick={() => setActiveTab('preview')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'preview'
                ? 'bg-purple-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Eye className="size-3.5" />
            <span>Preview</span>
          </button>
          <button
            onClick={() => setActiveTab('html')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'html'
                ? 'bg-purple-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Code className="size-3.5" />
            <span>HTML</span>
          </button>
          <button
            onClick={() => setActiveTab('text')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'text'
                ? 'bg-purple-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileText className="size-3.5" />
            <span>Plain Text</span>
          </button>
        </div>

        {/* Device Switcher */}
        {activeTab === 'preview' && (
          <div className="flex items-center gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              onClick={() => setPreviewDevice('desktop')}
              className={`p-1.5 rounded-lg text-xs ${
                previewDevice === 'desktop' ? 'bg-slate-800 text-white' : 'text-slate-400'
              }`}
              title="Desktop (600px)"
            >
              <Monitor className="size-4" />
            </button>
            <button
              onClick={() => setPreviewDevice('mobile')}
              className={`p-1.5 rounded-lg text-xs ${
                previewDevice === 'mobile' ? 'bg-slate-800 text-white' : 'text-slate-400'
              }`}
              title="Mobile (375px)"
            >
              <Smartphone className="size-4" />
            </button>
          </div>
        )}
      </div>

      {/* Preview Container */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 min-h-[500px] flex flex-col justify-center">
        {htmlContent ? (
          activeTab === 'preview' ? (
            <div
              className={`mx-auto bg-white rounded-xl shadow-xl overflow-hidden transition-all duration-300 ${
                previewDevice === 'mobile' ? 'w-[375px]' : 'w-full max-w-[620px]'
              }`}
            >
              <iframe
                title="Newsletter Preview"
                srcDoc={htmlContent}
                className="w-full h-[600px] border-none"
                sandbox="allow-same-origin"
              />
            </div>
          ) : activeTab === 'html' ? (
            <textarea
              value={htmlContent}
              onChange={(e) => setHtmlContent(e.target.value)}
              className="w-full h-[600px] rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200 focus:outline-none"
            />
          ) : (
            <pre className="w-full h-[600px] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300 whitespace-pre-wrap">
              {textContent || 'No plain text version available.'}
            </pre>
          )
        ) : (
          <div className="text-center py-16">
            <Sparkles className="mx-auto size-12 text-slate-700 mb-3" />
            <h4 className="font-semibold text-white">No Edition Generated Yet</h4>
            <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
              Fetch your Nostr activity on the left and click &quot;Synthesize Edition&quot; to generate your AI-curated newsletter.
            </p>
          </div>
        )}
      </div>

      {newsletter && newsletter.id && (
        <CrossPublishPanel
          newsletter={newsletter}
          onPublished={(update) => setNewsletter((current) => (current ? { ...current, ...update } : current))}
        />
      )}

      {newsletter && newsletter.id && <DmBroadcastPanel newsletter={newsletter} />}

      {/* Test Email Dispatcher */}
      {newsletter && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2.5">
          <form onSubmit={handleTestSend} className="flex gap-2">
            <input
              type="email"
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder="your-test-email@domain.com"
              className="flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
              required
            />
            <button
              type="submit"
              disabled={isTestSending || !testRecipient.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
            >
              <Send className="size-3.5" />
              <span>{isTestSending ? 'Sending...' : 'Send Test'}</span>
            </button>
          </form>

          <p className="text-[11px] text-slate-400">
            Uses your verified Resend or Mailchimp key (or built-in platform delivery if no custom key is connected). Changing a provider&apos;s From Email resets verification until re-verified in Settings.
          </p>

          {testSendStatusMessage && (
            <Alert tone={testSendStatusMessage.type}>{testSendStatusMessage.text}</Alert>
          )}
        </div>
      )}
    </div>
  );
}
