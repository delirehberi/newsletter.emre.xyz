import type { LucideIcon } from 'lucide-react';
import { Code, Eye, FileText, Monitor, Send, Smartphone, Sparkles } from 'lucide-react';
import type { TemplateSlug } from '@nostr-newsletter/templates';
import { Alert } from '../ui/Alert';
import { CrossPublishPanel } from '../CrossPublishPanel';
import { DmBroadcastPanel } from '../DmBroadcastPanel';
import type { PreviewDevice, PreviewTab } from './useStudioWorkspace';
import type { NewsletterActions } from './useNewsletterActions';
import type { StudioEditor } from './useStudioDrafts';
import { TEMPLATES } from './studioConstants';

const TAB_ACTIVE_CLASS = 'bg-purple-600 text-white';
const TAB_INACTIVE_CLASS = 'text-slate-400 hover:text-white';

interface ViewTabButtonProps {
  tab: PreviewTab;
  active: boolean;
  icon: LucideIcon;
  label: string;
  onSelect: (tab: PreviewTab) => void;
}

function ViewTabButton({ tab, active, icon: Icon, label, onSelect }: ViewTabButtonProps) {
  return (
    <button
      onClick={() => onSelect(tab)}
      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
        active ? TAB_ACTIVE_CLASS : TAB_INACTIVE_CLASS
      }`}
    >
      <Icon className="size-3.5" />
      <span>{label}</span>
    </button>
  );
}

function ViewModeTabs({ editor }: { editor: StudioEditor }) {
  const { activeTab, setActiveTab } = editor;
  return (
    <div className="flex items-center gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
      <ViewTabButton tab="preview" active={activeTab === 'preview'} icon={Eye} label="Preview" onSelect={setActiveTab} />
      <ViewTabButton tab="html" active={activeTab === 'html'} icon={Code} label="HTML" onSelect={setActiveTab} />
      <ViewTabButton tab="text" active={activeTab === 'text'} icon={FileText} label="Plain Text" onSelect={setActiveTab} />
    </div>
  );
}

function DeviceButton({ device, active, icon: Icon, title, onSelect }: { device: PreviewDevice; active: boolean; icon: LucideIcon; title: string; onSelect: (device: PreviewDevice) => void }) {
  return (
    <button
      onClick={() => onSelect(device)}
      className={`p-1.5 rounded-lg text-xs ${active ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
      title={title}
    >
      <Icon className="size-4" />
    </button>
  );
}

function DeviceSwitcher({ editor }: { editor: StudioEditor }) {
  const { previewDevice, setPreviewDevice } = editor;
  return (
    <div className="flex items-center gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
      <DeviceButton device="desktop" active={previewDevice === 'desktop'} icon={Monitor} title="Desktop (600px)" onSelect={setPreviewDevice} />
      <DeviceButton device="mobile" active={previewDevice === 'mobile'} icon={Smartphone} title="Mobile (375px)" onSelect={setPreviewDevice} />
    </div>
  );
}

function PreviewBody({ editor }: { editor: StudioEditor }) {
  const { htmlContent, setHtmlContent, textContent, activeTab, previewDevice } = editor;

  if (activeTab === 'html') {
    return (
      <textarea
        value={htmlContent}
        onChange={(e) => setHtmlContent(e.target.value)}
        className="w-full h-[600px] rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200 focus:outline-none"
      />
    );
  }

  if (activeTab === 'text') {
    return (
      <pre className="w-full h-[600px] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300 whitespace-pre-wrap">
        {textContent || 'No plain text version available.'}
      </pre>
    );
  }

  return (
    <div
      className={`mx-auto bg-white rounded-xl shadow-xl overflow-hidden transition-all duration-300 ${
        previewDevice === 'mobile' ? 'w-[375px]' : 'w-full max-w-[620px]'
      }`}
    >
      <iframe title="Newsletter Preview" srcDoc={htmlContent} className="w-full h-[600px] border-none" sandbox="allow-same-origin" />
    </div>
  );
}

function PreviewContent({ editor }: { editor: StudioEditor }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 min-h-[500px] flex flex-col justify-center">
      {editor.htmlContent ? (
        <PreviewBody editor={editor} />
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
  );
}

function LayoutPreviewBanner({ templateSlug }: { templateSlug: TemplateSlug }) {
  return (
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
  );
}

function TestSendForm({ actions }: { actions: NewsletterActions }) {
  const { testRecipient, setTestRecipient, isTestSending, testSendStatusMessage, handleTestSend } = actions;
  return (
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

      {testSendStatusMessage && <Alert tone={testSendStatusMessage.type}>{testSendStatusMessage.text}</Alert>}
    </div>
  );
}

interface PreviewPanelProps {
  editor: StudioEditor;
  actions: NewsletterActions;
}

/** Right column of the Studio: layout/HTML/text preview, publishing panels and the test-send form. */
export function PreviewPanel({ editor, actions }: PreviewPanelProps) {
  const { newsletter, setNewsletter, templateSlug, activeTab } = editor;

  return (
    <div className="space-y-4 lg:col-span-7">
      {!newsletter && <LayoutPreviewBanner templateSlug={templateSlug} />}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <ViewModeTabs editor={editor} />
        {activeTab === 'preview' && <DeviceSwitcher editor={editor} />}
      </div>

      <PreviewContent editor={editor} />

      {newsletter && newsletter.id && (
        <CrossPublishPanel
          newsletter={newsletter}
          onPublished={(update) => setNewsletter((current) => (current ? { ...current, ...update } : current))}
        />
      )}

      {newsletter && newsletter.id && <DmBroadcastPanel newsletter={newsletter} />}

      {newsletter && <TestSendForm actions={actions} />}
    </div>
  );
}
