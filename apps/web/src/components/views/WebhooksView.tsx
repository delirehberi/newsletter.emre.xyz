import { useState, useEffect } from 'react';
import {
  Webhook,
  Plus,
  Play,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  Copy,
  Check,
  Shield,
  Pencil,
} from 'lucide-react';
import { DEFAULT_WEBHOOK_EVENTS, WEBHOOK_EVENT_NAMES } from '@nostr-newsletter/core';
import { useAuth } from '../../context/AuthContext';
import type { WebhookItem } from '../../lib/api';

interface WebhookEventOption {
  id: string;
  label: string;
}

/** Turns a catalog name such as `campaign.started` into a readable label: `Campaign started`. */
export function formatWebhookEventLabel(eventName: string): string {
  const spaced = eventName.replace(/[._]/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const EVENT_OPTIONS: WebhookEventOption[] = WEBHOOK_EVENT_NAMES.map((eventName) => ({
  id: eventName,
  label: formatWebhookEventLabel(eventName),
}));

/** Parses the JSON `events` column returned by the API, dropping anything that is not a string. */
export function parseSubscribedEvents(rawEvents: string): string[] {
  try {
    const parsed: unknown = JSON.parse(rawEvents);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch (err) {
    console.warn('Malformed webhook events payload:', err);
    return [];
  }
}

/** The API serializes `isActive` as a boolean on reads, but older rows may surface it as 0/1. */
export function isWebhookActive(item: Pick<WebhookItem, 'isActive'>): boolean {
  return item.isActive === true || item.isActive === 1;
}

export function toggleEventSelection(selected: string[], eventId: string, checked: boolean): string[] {
  if (checked) {
    return selected.includes(eventId) ? selected : [...selected, eventId];
  }
  return selected.filter((id) => id !== eventId);
}

export function EventCheckboxes({ selected, onChange }: { selected: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="space-y-1.5">
      {EVENT_OPTIONS.map((ev) => (
        <label key={ev.id} className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={selected.includes(ev.id)}
            onChange={(e) => onChange(toggleEventSelection(selected, ev.id, e.target.checked))}
            className="size-3.5 rounded border-slate-700 bg-slate-950 text-purple-600 focus:ring-purple-500"
          />
          <span>{ev.label}</span>
          <code className="font-mono text-[10px] text-slate-500">{ev.id}</code>
        </label>
      ))}
    </div>
  );
}

export function WebhooksView() {
  const { client } = useAuth();

  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  const [url, setUrl] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([...DEFAULT_WEBHOOK_EVENTS]);

  const [editingWebhook, setEditingWebhook] = useState<WebhookItem | null>(null);
  const [editEvents, setEditEvents] = useState<string[]>([]);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedSecretId, setCopiedSecretId] = useState<string | null>(null);
  const [newlyCreatedSecret, setNewlyCreatedSecret] = useState<{ id: string; url: string; secret: string } | null>(null);

  const loadWebhooks = async () => {
    setIsLoading(true);
    try {
      const res = await client.listWebhooks();
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Failed to load webhooks');
      }
      setLoadError(null);
      setWebhooks(res.data);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadWebhooks();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;

    try {
      const res = await client.createWebhook({
        url: url.trim(),
        description: description.trim() || undefined,
        events: selectedEvents,
      });

      if (res.success) {
        if (res.data?.secret && !res.data.secret.includes('•')) {
          setNewlyCreatedSecret({
            id: res.data.id,
            url: res.data.url,
            secret: res.data.secret,
          });
        }
        setIsModalOpen(false);
        setUrl('');
        setDescription('');
        setStatusMessage({ type: 'success', text: 'Webhook endpoint registered with HMAC secret.' });
        loadWebhooks();
      } else {
        throw new Error(res.error || 'Failed to create webhook');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    setStatusMessage(null);
    try {
      const res = await client.testWebhook(id);
      if (res.success && res.data) {
        setStatusMessage({
          type: 'success',
          text: `Webhook test ping enqueued (delivery ${res.data.deliveryId || 'ok'})!`,
        });
      } else {
        throw new Error(res.error || 'Webhook test failed');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this webhook endpoint?')) return;
    try {
      const res = await client.deleteWebhook(id);
      if (!res.success) {
        throw new Error(res.error || 'Failed to delete webhook');
      }
      loadWebhooks();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const copySecret = (secret: string, id: string) => {
    navigator.clipboard.writeText(secret);
    setCopiedSecretId(id);
    setTimeout(() => setCopiedSecretId(null), 2000);
  };

  const handleToggleActive = async (item: WebhookItem) => {
    setTogglingId(item.id);
    setStatusMessage(null);
    try {
      const res = await client.updateWebhook(item.id, { isActive: !isWebhookActive(item) });
      if (!res.success) {
        throw new Error(res.error || 'Failed to update webhook');
      }
      await loadWebhooks();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setTogglingId(null);
    }
  };

  const openEditEvents = (item: WebhookItem) => {
    setEditingWebhook(item);
    setEditEvents(parseSubscribedEvents(item.events));
  };

  const handleSaveEvents = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWebhook || editEvents.length === 0) return;

    try {
      const res = await client.updateWebhook(editingWebhook.id, { events: editEvents });
      if (!res.success) {
        throw new Error(res.error || 'Failed to update subscribed events');
      }
      setEditingWebhook(null);
      setStatusMessage({ type: 'success', text: 'Subscribed events updated.' });
      await loadWebhooks();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Outgoing Webhooks</h1>
          <p className="text-xs text-slate-400">
            Real-time event webhooks signed with HMAC-SHA256 and replay protection.
          </p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 shadow-md shadow-purple-600/30"
        >
          <Plus className="size-3.5" />
          <span>Add Webhook</span>
        </button>
      </div>

      {statusMessage && (
        <div
          className={`flex items-center gap-2 rounded-xl p-3 text-xs ${
            statusMessage.type === 'success'
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="size-4 shrink-0" />
          ) : (
            <AlertCircle className="size-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {newlyCreatedSecret && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              Save your HMAC signing secret for {newlyCreatedSecret.url} — it is shown only once:
            </span>
            <button
              onClick={() => setNewlyCreatedSecret(null)}
              className="text-amber-300 hover:text-white"
              title="Dismiss"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/80 px-3 py-2 font-mono text-[11px] text-white">
            <span className="truncate">{newlyCreatedSecret.secret}</span>
            <button
              onClick={() => copySecret(newlyCreatedSecret.secret, newlyCreatedSecret.id)}
              className="inline-flex items-center gap-1 text-amber-300 hover:text-white shrink-0"
            >
              {copiedSecretId === newlyCreatedSecret.id ? (
                <Check className="size-3.5 text-emerald-400" />
              ) : (
                <Copy className="size-3.5" />
              )}
              <span>Copy</span>
            </button>
          </div>
        </div>
      )}

      {/* Webhook Registry */}
      <div className="space-y-4">
        {isLoading ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center text-slate-500">
            <Loader2 className="mx-auto size-6 animate-spin text-purple-400 mb-2" />
            <span>Loading webhooks...</span>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-12 text-center text-rose-300"
          >
            <AlertCircle className="mx-auto size-6 mb-2" />
            <p>Webhooks could not be loaded: {loadError}</p>
            <button
              type="button"
              onClick={() => loadWebhooks()}
              className="mt-3 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
            >
              Retry
            </button>
          </div>
        ) : webhooks.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center text-slate-500">
            <Webhook className="mx-auto size-8 text-slate-700 mb-2" />
            <div className="font-semibold text-white">No webhooks configured</div>
            <p className="mt-1 text-xs">
              Subscribe external applications to delivery, campaign, and subscriber events.
            </p>
          </div>
        ) : (
          webhooks.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white font-mono text-sm">{item.url}</span>
                    {isWebhookActive(item) ? (
                      <span className="rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                        Active
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-500/10 border border-slate-500/20 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                        Disabled
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <p className="text-xs text-slate-400 mt-1">{item.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleToggleActive(item)}
                    disabled={togglingId === item.id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    {togglingId === item.id && <Loader2 className="size-3.5 animate-spin" />}
                    <span>{isWebhookActive(item) ? 'Disable' : 'Enable'}</span>
                  </button>

                  <button
                    onClick={() => openEditEvents(item)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    <Pencil className="size-3.5 text-purple-400" />
                    <span>Edit Events</span>
                  </button>

                  <button
                    onClick={() => handleTest(item.id)}
                    disabled={testingId === item.id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    {testingId === item.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Play className="size-3.5 text-purple-400" />
                    )}
                    <span>Test Ping</span>
                  </button>

                  <button
                    onClick={() => handleDelete(item.id)}
                    className="rounded-xl p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                    title="Delete webhook"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>

              {/* Secret & Events */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center justify-between rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Shield className="size-4 text-purple-400 shrink-0" />
                  <span className="text-slate-400">Signing Secret:</span>
                  <code className="font-mono text-slate-300 text-[11px] truncate">
                    {item.secret && !item.secret.includes('•')
                      ? `${item.secret.slice(0, 16)}...`
                      : 'whsec_•••••••• (encrypted at rest)'}
                  </code>
                  {item.secret && !item.secret.includes('•') && (
                    <button
                      onClick={() => copySecret(item.secret, item.id)}
                      className="text-slate-400 hover:text-white"
                      title="Copy Secret"
                    >
                      {copiedSecretId === item.id ? (
                        <Check className="size-3 text-emerald-400" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  )}
                </div>

                <div className="text-[11px] text-slate-500">
                  Failures: <span className="text-slate-300">{item.failureCount || 0}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-400">Subscribed events:</span>
                {parseSubscribedEvents(item.events).map((eventName) => (
                  <code
                    key={eventName}
                    className="rounded-md border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-slate-300"
                  >
                    {eventName}
                  </code>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add Webhook Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="font-bold text-white text-base">Register Webhook Endpoint</h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Target Endpoint URL (HTTPS) *
                </label>
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://api.example.com/webhooks/nostr"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Zapier or Slack Integration"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Subscribed Topics
                </label>
                <EventCheckboxes selected={selectedEvents} onChange={setSelectedEvents} />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500"
              >
                Save Endpoint
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Subscribed Events Modal */}
      {editingWebhook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="font-bold text-white text-base">Edit Subscribed Events</h3>
              <button
                onClick={() => setEditingWebhook(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEvents} className="mt-4 space-y-4">
              <p className="font-mono text-[11px] text-slate-400 break-all">{editingWebhook.url}</p>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Subscribed Topics
                </label>
                <EventCheckboxes selected={editEvents} onChange={setEditEvents} />
              </div>

              <button
                type="submit"
                disabled={editEvents.length === 0}
                className="w-full rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
              >
                Save Events
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
