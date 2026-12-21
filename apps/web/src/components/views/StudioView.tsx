import { Alert } from '../ui/Alert';
import { DeleteDraftModal } from '../studio/DeleteDraftModal';
import { IngestionPanel } from '../studio/IngestionPanel';
import { PreviewPanel } from '../studio/PreviewPanel';
import { StudioHeader } from '../studio/StudioHeader';
import { SynthesisSettingsPanel } from '../studio/SynthesisSettingsPanel';
import { useNewsletterActions } from '../studio/useNewsletterActions';
import { useNostrActivity } from '../studio/useNostrActivity';
import { useStudioDrafts, type StudioEditor } from '../studio/useStudioDrafts';
import { useStudioEditor } from '../studio/useStudioEditor';

interface StudioViewProps {
  initialNewsletterId?: string | null;
}

export function StudioView({ initialNewsletterId }: StudioViewProps = {}) {
  const core = useStudioEditor();
  const drafts = useStudioDrafts(initialNewsletterId, core);
  const editor: StudioEditor = { ...core, ...drafts };
  const activity = useNostrActivity();
  const actions = useNewsletterActions(editor, activity);

  const startNewDigest = () => {
    activity.resetActivity();
    actions.resetSynthesisSettings();
    editor.startNewDigest();
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <StudioHeader editor={editor} onStartNewDigest={startNewDigest} />

      {editor.statusMessage && <Alert tone={editor.statusMessage.type}>{editor.statusMessage.text}</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Nostr Curation & AI Synthesizer Controls */}
        <div className="space-y-6 lg:col-span-5">
          <IngestionPanel activity={activity} />
          <SynthesisSettingsPanel editor={editor} actions={actions} />
        </div>

        {/* Right Column: Live Dual-Mode Preview & Test Send */}
        <PreviewPanel editor={editor} actions={actions} />
      </div>

      <DeleteDraftModal editor={editor} />
    </div>
  );
}
