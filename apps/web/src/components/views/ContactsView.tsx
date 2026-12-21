import { useState, useEffect, useCallback } from 'react';
import {
  UserPlus,
  Upload,
  Search,
  Trash2,
  Globe,
  Check,
  AlertCircle,
  X,
  Loader2,
  FileSpreadsheet,
  Code2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { ContactItem } from '../../lib/api';
import { DmOptInControl } from '../DmOptInControl';
import { PaidSubscriptionsPanel } from '../PaidSubscriptionsPanel';
import { SubscriptionEmbedModal } from './SubscriptionEmbedModal';
import { BROWSER_TIMEZONE, getContactTimezones, parseContactsCsv } from '../../lib/contacts';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

const TIMEZONES = getContactTimezones(Intl.supportedValuesOf);
const CONTACTS_PAGE_SIZE = 25;

export function ContactsView() {
  const { client } = useAuth();

  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [search, setSearch] = useState<string>('');
  const debouncedSearch = useDebouncedValue(search);
  const [appliedSearch, setAppliedSearch] = useState(debouncedSearch);
  const [reloadKey, setReloadKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isEmbedModalOpen, setIsEmbedModalOpen] = useState<boolean>(false);

  // Form states
  const [newEmail, setNewEmail] = useState<string>('');
  const [newFirstName, setNewFirstName] = useState<string>('');
  const [newLastName, setNewLastName] = useState<string>('');
  const [newTimezone, setNewTimezone] = useState<string>(BROWSER_TIMEZONE);

  // CSV Import states
  const [csvText, setCsvText] = useState<string>('');
  const [importResults, setImportResults] = useState<{ imported: number; skipped: number } | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadContacts = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      try {
        const res = await client.listContacts({
          page,
          limit: CONTACTS_PAGE_SIZE,
          search: debouncedSearch.trim() || undefined,
          status: statusFilter || undefined,
          signal,
        });
        if (signal?.aborted) return;
        if (!res.success || !res.data) {
          throw new Error(res.error || 'Failed to load contacts');
        }
        setLoadError(null);
        setContacts(res.data.items || []);
        const total = res.data.total;
        setTotalCount(total);
        setPage((current) => Math.min(current, Math.max(1, Math.ceil(total / CONTACTS_PAGE_SIZE))));
      } catch (err) {
        if (signal?.aborted) return;
        setLoadError((err as Error).message);
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [client, page, debouncedSearch, statusFilter]
  );

  useEffect(() => {
    if (appliedSearch !== debouncedSearch) {
      setAppliedSearch(debouncedSearch);
      setPage(1);
      return;
    }
    const controller = new AbortController();
    loadContacts(controller.signal);
    return () => controller.abort();
  }, [loadContacts, appliedSearch, debouncedSearch, reloadKey]);

  const refreshContacts = () => setReloadKey((key) => key + 1);

  const totalPages = Math.max(1, Math.ceil(totalCount / CONTACTS_PAGE_SIZE));

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    try {
      const res = await client.createContact({
        email: newEmail.trim(),
        firstName: newFirstName.trim() || undefined,
        lastName: newLastName.trim() || undefined,
        timezone: newTimezone,
      });

      if (res.success) {
        setIsAddModalOpen(false);
        setNewEmail('');
        setNewFirstName('');
        setNewLastName('');
        setStatusMessage({ type: 'success', text: 'Contact added successfully.' });
        refreshContacts();
      } else {
        throw new Error(res.error || 'Failed to add contact');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) return;

    try {
      const contactsToImport = parseContactsCsv(csvText, BROWSER_TIMEZONE);

      if (contactsToImport.length === 0) {
        throw new Error('No valid email rows detected in CSV data.');
      }

      const res = await client.importContacts(contactsToImport);
      if (res.success && res.data) {
        setImportResults({
          imported: res.data.importedCount,
          skipped: res.data.skippedCount,
        });
        refreshContacts();
      } else {
        throw new Error(res.error || 'Import failed');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleDeleteContact = async (id: string) => {
    if (!confirm('Are you sure you want to delete this subscriber?')) return;
    try {
      const res = await client.deleteContact(id);
      if (!res.success) {
        throw new Error(res.error || 'Failed to delete subscriber');
      }
      refreshContacts();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Audience & Subscribers</h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsEmbedModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20 transition-colors shadow-sm"
          >
            <Code2 className="size-3.5" />
            <span>Get Subscription Form</span>
          </button>
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <Upload className="size-3.5" />
            <span>Import CSV</span>
          </button>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 shadow-md shadow-purple-600/30"
          >
            <UserPlus className="size-3.5" />
            <span>Add Subscriber</span>
          </button>
        </div>
      </div>

      {/* Status message */}
      {statusMessage && (
        <div
          className={`flex items-center gap-2 rounded-xl p-3 text-xs ${
            statusMessage.type === 'success'
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <Check className="size-4 shrink-0" />
          ) : (
            <AlertCircle className="size-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <PaidSubscriptionsPanel contacts={contacts} />

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 size-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email..."
            className="w-full rounded-xl border border-slate-800 bg-slate-950 pl-9 pr-4 py-2 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="subscribed">Subscribed</option>
            <option value="pending">Pending Confirmation</option>
            <option value="unsubscribed">Unsubscribed</option>
            <option value="bounced">Bounced</option>
          </select>
        </div>
      </div>

      {/* Subscribers Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-semibold">
              <tr>
                <th className="px-4 py-3">Subscriber</th>
                <th className="px-4 py-3">Timezone</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-500">
                    <Loader2 className="mx-auto size-6 animate-spin text-purple-400 mb-2" />
                    <span>Loading audience...</span>
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-rose-300">
                    <AlertCircle className="mx-auto size-6 mb-2" />
                    <p>Subscribers could not be loaded: {loadError}</p>
                    <button
                      type="button"
                      onClick={refreshContacts}
                      className="mt-3 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : contacts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-500">
                    No subscribers found. Click &quot;Add Subscriber&quot; or &quot;Import CSV&quot; to build your list.
                  </td>
                </tr>
              ) : (
                contacts.map((contact) => (
                  <tr key={contact.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">{contact.email}</div>
                      {(contact.name || contact.firstName || contact.lastName) && (
                        <div className="text-[11px] text-slate-400">
                          {contact.name || [contact.firstName, contact.lastName].filter(Boolean).join(' ')}
                        </div>
                      )}
                      <DmOptInControl contact={contact} onChanged={loadContacts} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="inline-flex items-center gap-1 rounded-full bg-slate-950 border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                        <Globe className="size-3 text-emerald-400" />
                        <span>{contact.timezone || 'UTC'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          contact.status === 'subscribed'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : contact.status === 'pending'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : contact.status === 'unsubscribed'
                            ? 'bg-slate-800 text-slate-400'
                            : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        }`}
                      >
                        {contact.status === 'pending' ? 'pending verification' : contact.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleDeleteContact(contact.id)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                        title="Delete contact"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-xs text-slate-400">
            <div>
              Showing page <strong className="text-white">{page}</strong> of{' '}
              <strong className="text-white">{totalPages}</strong> ({totalCount} subscribers)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={page === 1}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-950"
              >
                <ChevronLeft className="size-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={page === totalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-950"
              >
                <span>Next</span>
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Contact Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="font-bold text-white text-base">Add New Subscriber</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleAddContact} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="subscriber@domain.com"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    First Name
                  </label>
                  <input
                    type="text"
                    value={newFirstName}
                    onChange={(e) => setNewFirstName(e.target.value)}
                    placeholder="Satoshi"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={newLastName}
                    onChange={(e) => setNewLastName(e.target.value)}
                    placeholder="Nakamoto"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Recipient Timezone
                </label>
                <select
                  value={newTimezone}
                  onChange={(e) => setNewTimezone(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500"
              >
                Save Subscriber
              </button>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="size-5 text-purple-400" />
                <h3 className="font-bold text-white text-base">Import Contacts CSV</h3>
              </div>
              <button
                onClick={() => {
                  setIsImportModalOpen(false);
                  setImportResults(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            {importResults ? (
              <div className="mt-4 space-y-4 text-center py-4">
                <div className="text-emerald-400 font-bold text-base">Import Completed!</div>
                <p className="text-xs text-slate-300">
                  Imported: <span className="font-bold text-white">{importResults.imported}</span> | Skipped / Duplicates: <span className="font-bold text-slate-400">{importResults.skipped}</span>
                </p>
                <button
                  onClick={() => {
                    setIsImportModalOpen(false);
                    setImportResults(null);
                  }}
                  className="rounded-xl bg-purple-600 px-6 py-2 text-xs font-semibold text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleCsvImport} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Paste CSV Data (Format: email, firstName, timezone)
                  </label>
                  <textarea
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    rows={6}
                    placeholder="alice@example.com, Alice, Europe/London&#10;bob@example.com, Bob, America/New_York"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="w-full rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500"
                >
                  Process & Import Subscribers
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Subscription Embed Modal */}
      <SubscriptionEmbedModal
        isOpen={isEmbedModalOpen}
        onClose={() => setIsEmbedModalOpen(false)}
      />
    </div>
  );
}
