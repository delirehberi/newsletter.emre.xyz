import { useState } from 'react';
import { Check, MessageSquareLock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { ContactItem } from '../lib/api';

/**
 * Records a subscriber's Nostr identity and DM consent. The creator should only enable it for
 * subscribers who asked for DMs; turning it off is immediate and removes them from every segment.
 */
export function DmOptInControl({ contact, onChanged }: { contact: ContactItem; onChanged: () => void }) {
  const { client } = useAuth();
  const optedIn = Boolean(contact.dmOptInAt);
  const [isEditing, setIsEditing] = useState(false);
  const [identity, setIdentity] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (dmOptIn: boolean) => {
    setIsSaving(true);
    setError(null);
    try {
      const res = await client.setDmOptIn(contact.id, {
        dmOptIn,
        ...(identity.trim() ? { nostrPubkey: identity.trim() } : {}),
      });
      if (!res.success) {
        setError(res.error || 'Failed to update DM opt-in');
        return;
      }
      setIsEditing(false);
      setIdentity('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update DM opt-in');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isEditing) {
    return (
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className={`mt-1 inline-flex items-center gap-1 text-[11px] ${optedIn ? 'text-purple-400' : 'text-slate-500 hover:text-slate-300'}`}
      >
        {optedIn ? <Check className="size-3" /> : <MessageSquareLock className="size-3" />}
        <span>{contact.nostrPubkey ? (optedIn ? 'Nostr DM on' : 'Nostr DM off') : 'Link Nostr pubkey'}</span>
      </button>
    );
  }

  return (
    <div className="mt-1 space-y-1">
      <input
        value={identity}
        onChange={(event) => setIdentity(event.target.value)}
        placeholder={contact.nostrPubkey ? 'Replace npub (optional)' : 'npub1… or hex pubkey'}
        aria-label="Subscriber Nostr pubkey"
        className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-white"
      />
      <div className="flex gap-2 text-[11px]">
        <button type="button" disabled={isSaving} onClick={() => save(true)} className="text-purple-400 hover:text-purple-300 disabled:opacity-50">
          Opt in
        </button>
        {!optedIn && identity.trim() && (
          <button type="button" disabled={isSaving} onClick={() => save(false)} className="text-slate-300 hover:text-white disabled:opacity-50">
            Save pubkey
          </button>
        )}
        {optedIn && (
          <button type="button" disabled={isSaving} onClick={() => save(false)} className="text-rose-400 hover:text-rose-300 disabled:opacity-50">
            Opt out
          </button>
        )}
        <button type="button" onClick={() => setIsEditing(false)} className="text-slate-500 hover:text-slate-300">
          Cancel
        </button>
      </div>
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}
