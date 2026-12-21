import { useState, type FormEvent } from 'react';
import { MAX_ZAP_RECEIPT_BYTES } from '@nostr-newsletter/core';
import { useAuth } from '../context/AuthContext';
import type { ContactItem } from '../lib/api';
import { recordSubscriptionZap, type SubscriptionTier } from '../lib/subscriptions-api';
import { DATE_TIME_OPTIONS, formatDate } from './ui/formatDate';

const INPUT = 'min-w-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white';

export function ZapReceiptForm({ contacts, tiers }: { contacts: ContactItem[]; tiers: SubscriptionTier[] }) {
  const { client } = useAuth();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = new FormData(form);
    setNotice(null);
    let receipt: unknown;
    try {
      receipt = JSON.parse(String(input.get('receipt') ?? ''));
    } catch {
      setNotice({ text: 'Paste the signed zap receipt as JSON.', error: true });
      return;
    }
    setSaving(true);
    try {
      const payment = await recordSubscriptionZap(client, String(input.get('tierId')), {
        contactId: String(input.get('contactId')), receipt,
      });
      setNotice({ text: `Payment verified. Access expires ${formatDate(payment.expiresAt, DATE_TIME_OPTIONS)}.` });
      form.reset();
    } catch (reason) {
      setNotice({ text: reason instanceof Error ? reason.message : 'Could not record the zap receipt', error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-2" onSubmit={record}>
      <fieldset disabled={saving} className="grid gap-2 sm:grid-cols-2">
        <select className={INPUT} name="contactId" aria-label="Subscriber" required defaultValue="">
          <option value="" disabled>Select subscriber</option>
          {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.email}</option>)}
        </select>
        <select className={INPUT} name="tierId" aria-label="Paid tier" required defaultValue="">
          <option value="" disabled>Select paid tier</option>
          {tiers.map((tier) => <option key={tier.id} value={tier.id}>{tier.name} · {tier.priceSats} sats / {tier.durationDays} days</option>)}
        </select>
        <textarea className={`${INPUT} sm:col-span-2`} name="receipt" aria-label="Zap receipt JSON" placeholder="Paste kind 9735 zap receipt JSON" required rows={3} maxLength={MAX_ZAP_RECEIPT_BYTES} />
        <button type="submit" className="justify-self-start rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
          {saving ? 'Verifying…' : 'Verify payment'}
        </button>
      </fieldset>
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`text-xs ${notice.error ? 'text-rose-300' : 'text-emerald-300'}`}>{notice.text}</p>}
    </form>
  );
}
