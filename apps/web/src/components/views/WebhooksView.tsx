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
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { WebhookItem } from '../../lib/api';

const EVENT_TYPES = [
  { id: 'campaign.started', label: 'Campaign Started' },
  { id: 'campaign.completed', label: 'Campaign Completed' },
  { id: 'subscriber.created', label: 'Subscriber Subscribed' },
  { id: 'subscriber.unsubscribed', label: 'Subscriber Unsubscribed' },
  { id: 'email.bounced', label: 'Email Bounced' },
];

export function WebhooksView() {
  const { client } = useAuth();

  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  const [url, setUrl] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    'campaign.completed',
    'subscriber.created',
    'email.bounced',
  ]);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedSecretId, setCopiedSecretId] = useState<string | null>(null);
  const [newlyCreatedSecret, setNewlyCreatedSecret] = useState<{ id: string; url: string; secret: string } | null>(null);

  const loadWebhooks = async () => {
    setIsLoading(true);
    try {
      const res = await client.listWebhooks();
      if (res.success && res.data) {
        setWebhooks(res.data);
      }
    } catch (err) {
      console.warn('Failed to load webhooks:', err);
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
      if (res.success) {
        loadWebhooks();
      }
    } catch (err) {
      console.warn('Failed to delete webhook:', err);
    }
  };

  const copySecret = (secret: string, id: string) => {
    navigator.clipboard.writeText(secret);
    setCopiedSecretId(id);
    setTimeout(() => setCopiedSecretId(null), 2000);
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
                    <span className="rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                      Active
                    </span>
                  </div>
                  {item.description && (
                    <p className="text-xs text-slate-400 mt-1">{item.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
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
                <div className="space-y-1.5">
                  {EVENT_TYPES.map((ev) => (
                    <label
                      key={ev.id}
                      className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedEvents.includes(ev.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedEvents([...selectedEvents, ev.id]);
                          } else {
                            setSelectedEvents(selectedEvents.filter((id) => id !== ev.id));
                          }
                        }}
                        className="size-3.5 rounded border-slate-700 bg-slate-950 text-purple-600 focus:ring-purple-500"
                      />
                      <span>{ev.label}</span>
                    </label>
                  ))}
                </div>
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
    </div>
  );
}
