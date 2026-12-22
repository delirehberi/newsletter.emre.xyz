/**
 * Type-Safe Nostr Newsletter Client API Wrapper
 */

import {
  createNip98Header,
  finalizeEvent,
  computePayloadHash,
  createNip07DmSigner,
  createSecretKeyDmSigner,
  normalizeNip98Url,
  type DmSigner,
  type GeminiModelName,
  type Nip07LikeSigner,
  type NostrWebClientProvider,
  type NostrContentType,
  type SignedNostrEvent,
} from '@nostr-newsletter/core';
import type { TemplateSlug } from '@nostr-newsletter/templates';
import type { CampaignItem, CreateCampaignInput, EstimateCampaignInput } from './campaign-models';
export type { CampaignItem } from './campaign-models';

export interface NostrEventTemplate {
  kind: number;
  tags: string[][];
  content: string;
  created_at: number;
}

export interface ApiClientOptions {
  baseUrl?: string;
  getSecretKey?: () => Uint8Array | null;
  signEvent?: (template: NostrEventTemplate) => Promise<any>;
}

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timestamp: number;
  httpStatus?: number; // Set by the client from the HTTP response, never by the server body.
}

export interface UserProfile {
  id: string;
  userId: string;
  pubkey: string;
  name: string | null;
  displayName: string | null;
  about: string | null;
  picture: string | null;
  banner: string | null;
  nip05: string | null;
  lud16: string | null;
  relays: string | null;
  syncedAt: number | null;
}

export interface NewsletterItem {
  id: string;
  userId: string;
  title: string;
  subtitle?: string | null;
  editionNumber: number;
  targetLanguage: string;
  modelTier?: string | null;
  templateSlug?: string | null;
  status: 'draft' | 'synthesizing' | 'ready' | 'archived';
  htmlContent?: string | null;
  structuredContent?: string | null;
  sourcePubkeys?: string | null;
  sourceDateRangeStart?: number | null;
  sourceDateRangeEnd?: number | null;
  extractedItemsCount?: number | null;
  nostrEventId?: string | null;
  nostrNaddr?: string | null;
  nostrPublishedAt?: number | null;
  /** JSON array of relay URLs that acknowledged the published article. */
  nostrRelays?: string | null;
  createdAt: number;
  updatedAt: number;
}

export const MAX_CONTACTS_PER_IMPORT = 1_000;

export interface ContactItem {
  id: string;
  userId: string;
  email: string;
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  timezone: string;
  status: 'pending' | 'subscribed' | 'unsubscribed' | 'bounced';
  tags?: { id: string; name: string; color: string }[];
  /** Hex pubkey used for Nostr DM delivery. */
  nostrPubkey?: string | null;
  /** Unix seconds when the subscriber consented to Nostr DMs; null/absent means not opted in. */
  dmOptInAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface DmAudienceMember {
  id: string;
  email: string;
  name: string | null;
  nostrPubkey: string;
}

export interface DmBroadcastStatus {
  id: string;
  protocol: 'nip17' | 'nip04';
  total: number;
  sent: number;
  failed: number;
  pending: number;
  createdAt: number;
}

export interface DmBroadcastInput {
  newsletterId?: string;
  protocol: 'nip17' | 'nip04';
  deliveries: Array<{ contactId: string; relays: string[]; event: SignedNostrEvent }>;
}

export interface ContactImportInput {
  email: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  timezone?: string;
  tagIds?: string[];
  metadata?: Record<string, unknown>;
}

export interface ContactImportResult {
  importedCount: number;
  skippedCount: number;
  suppressedCount: number;
  totalProcessed: number;
}

export interface TagItem {
  id: string;
  name: string;
  color: string;
  subscriberCount?: number;
}

export const USER_EMAIL_PROVIDERS = ['resend', 'mailchimp'] as const;
export type UserEmailProvider = (typeof USER_EMAIL_PROVIDERS)[number];

export function isUserEmailProvider(provider: unknown): provider is UserEmailProvider {
  return USER_EMAIL_PROVIDERS.some((allowed) => allowed === provider);
}

export function isSendableProviderKey<K extends { provider: string; verified: boolean }>(
  key: K
): key is K & { provider: UserEmailProvider; verified: true } {
  return isUserEmailProvider(key.provider) && key.verified === true;
}

/** The creator's own OpenAI-compatible AI endpoint. The API key is never returned, only `hasApiKey`. */
export interface AiProviderSettings {
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  updatedAt: number;
}

export interface ProviderItem {
  id: string;
  provider: UserEmailProvider;
  fromEmail?: string | null;
  fromName?: string | null;
  replyTo?: string | null;
  isDefault: boolean;
  verified: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface WebhookItem {
  id: string;
  userId: string;
  url: string;
  description?: string | null;
  secret: string;
  events: string;
  isActive: boolean | number;
  failureCount: number;
  lastTriggeredAt?: number | null;
  createdAt: number;
}

export interface CreditPackage {
  id: string;
  name: string;
  credits: number;
  sats: number;
  description: string;
  popular?: boolean;
}

export interface CreditLedgerData {
  balanceCredits: number;
  totalPurchased: number;
  totalConsumed: number;
  packages: CreditPackage[];
  transactions: {
    id: string;
    amountCredits: number;
    balanceAfter: number;
    type: string;
    description: string;
    createdAt: number;
  }[];
  transactionTotal: number;
  nwcConnected: boolean;
  nwcWalletPubkey?: string;
}

export class NostrNewsletterClient {
  private baseUrl: string;
  private getSecretKey: () => Uint8Array | null;
  private signEvent?: (template: NostrEventTemplate) => Promise<any>;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = options.baseUrl || '';
    this.getSecretKey = options.getSecretKey || (() => null);
    this.signEvent = options.signEvent;
  }

  setSigner(options: {
    getSecretKey?: () => Uint8Array | null;
    signEvent?: (template: NostrEventTemplate) => Promise<any>;
  }) {
    if (options.getSecretKey) this.getSecretKey = options.getSecretKey;
    if (options.signEvent !== undefined) this.signEvent = options.signEvent;
  }

  /** Signs an event with whichever signer is active (in-memory key, NIP-07 extension or NIP-46 bunker). */
  async signNostrEvent(template: NostrEventTemplate): Promise<SignedNostrEvent> {
    const secretKey = this.getSecretKey();
    if (secretKey) return finalizeEvent(template, secretKey);
    if (!this.signEvent) throw new Error('No signer is available in this session');
    const signed = await this.signEvent(template);
    if (!signed || typeof signed !== 'object' || !signed.sig) {
      throw new Error('Nostr signer did not return a valid signed event');
    }
    return signed as SignedNostrEvent;
  }

  async request<T = any>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
      body?: any;
      headers?: Record<string, string>;
      auth?: boolean;
      signal?: AbortSignal;
    } = {}
  ): Promise<ApiResponse<T>> {
    const method = options.method || 'GET';
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    let bodyStr: string | undefined;
    if (options.body !== undefined) {
      bodyStr = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }

    if (options.auth) {
      const secretKey = this.getSecretKey();
      const fullUrl = url.startsWith('http')
        ? url
        : typeof window !== 'undefined'
          ? `${window.location.origin}${url}`
          : `http://localhost${url}`;

      // The worker requires a NIP-98 `payload` tag (sha256 of the exact body) on every request with a body.
      let payloadHash: string | undefined;
      if (bodyStr) {
        payloadHash = await computePayloadHash(bodyStr);
      }

      if (secretKey) {
        headers['Authorization'] = createNip98Header(fullUrl, method, secretKey, payloadHash);
      } else if (this.signEvent) {
        const normalizedUrl = normalizeNip98Url(fullUrl);
        const nonce =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : Math.random().toString(36).substring(2) + Date.now().toString(36);

        const tags: string[][] = [
          ['u', normalizedUrl],
          ['method', method.toUpperCase()],
          ['nonce', nonce],
        ];
        if (payloadHash) {
          tags.push(['payload', payloadHash]);
        }

        const template: NostrEventTemplate = {
          kind: 27235,
          created_at: Math.floor(Date.now() / 1000),
          tags,
          content: '',
        };

        const signedEvent = await this.signEvent(template);
        if (!signedEvent || typeof signedEvent !== 'object' || !signedEvent.sig) {
          throw new Error('Nostr extension signer did not return a valid signed event');
        }
        const base64Event = btoa(JSON.stringify(signedEvent));
        headers['Authorization'] = `Nostr ${base64Event}`;
      } else {
        throw new Error('Authenticated request requested, but no secret key or signer is available in session');
      }
    }

    const response = await fetch(url, {
      method,
      headers,
      body: bodyStr,
      signal: options.signal,
    });

    const data = (await response.json().catch(() => ({
      success: false,
      error: `HTTP ${response.status} ${response.statusText}`,
      timestamp: Date.now(),
    }))) as ApiResponse<T>;

    data.httpStatus = response.status;
    if (!response.ok) data.success = false;

    return data;
  }

  // --- Health ---
  async getHealth() {
    return this.request<{ status: string; service: string }>('/health');
  }

  // --- Auth ---
  async login() {
    return this.request<{
      user: { id: string; pubkey: string };
      profile: UserProfile | null;
      balanceCredits: number;
    }>('/api/auth/login', { method: 'POST', auth: true });
  }

  async getMe() {
    return this.request<{
      user: { id: string; pubkey: string };
      profile: UserProfile | null;
      balanceCredits: number;
    }>('/api/auth/me', { auth: true });
  }

  async syncProfile(profileEvent?: any) {
    return this.request<UserProfile>('/api/auth/profile/sync', {
      method: 'POST',
      body: { profileEvent },
      auth: true,
    });
  }

  // --- Nostr Activity ---
  async fetchNostrActivity(params: {
    pubkey?: string;
    pubkeys?: string[];
    relays?: string[];
    sinceDays?: number;
    since?: number;
    kinds?: number[];
    contentTypes?: NostrContentType[];
    includeNotes?: boolean;
    includeArticles?: boolean;
    includeVideos?: boolean;
    includeZaps?: boolean;
    events?: any[];
  }) {
    return this.request<{
      activities?: any[];
      author: string;
      relays: string[];
      totalEvents: number;
      totalRawEvents: number;
      events: any[];
      stats: {
        totalNotes: number;
        totalArticles: number;
        totalVideos: number;
        totalZapsReceived: number;
        totalSatsReceived: number;
      };
    }>('/api/nostr/fetch-activity', {
      method: 'POST',
      body: params,
      auth: true,
    });
  }

  // --- Newsletters ---
  async listNewsletters(
    pageOrParams:
      | number
      | { page?: number; limit?: number; status?: string; search?: string; signal?: AbortSignal } = 1,
    limitParam = 20,
    statusParam?: string
  ) {
    let page = 1;
    let limit = 20;
    let status: string | undefined;
    let search: string | undefined;
    let signal: AbortSignal | undefined;

    if (typeof pageOrParams === 'object' && pageOrParams !== null) {
      page = pageOrParams.page || 1;
      limit = pageOrParams.limit || 20;
      status = pageOrParams.status;
      search = pageOrParams.search;
      signal = pageOrParams.signal;
    } else {
      page = pageOrParams;
      limit = limitParam;
      status = statusParam;
    }

    const q = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) q.set('status', status);
    if (search) q.set('search', search);

    return this.request<{ items: NewsletterItem[]; page: number; limit: number; total?: number }>(
      `/api/newsletters?${q.toString()}`,
      { auth: true, signal }
    );
  }

  async getNewsletter(id: string) {
    return this.request<NewsletterItem>(`/api/newsletters/${id}`, { auth: true });
  }

  async synthesizeNewsletter(body: {
    targetLanguage?: string;
    linkProvider?: NostrWebClientProvider;
    modelTier?: GeminiModelName;
    templateSlug?: TemplateSlug;
    rawEvents?: SignedNostrEvent[];
    contentTypes?: NostrContentType[];
    includeNotes?: boolean;
    includeArticles?: boolean;
    includeVideos?: boolean;
    includeZaps?: boolean;
    customInstructions?: string;
    editionNumber?: number;
  }) {
    return this.request<{
      newsletter: NewsletterItem;
      creditCost: number;
      remainingCredits: number;
      tokensUsed?: number;
    }>('/api/newsletters/synthesize', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async createNewsletter(body: Partial<NewsletterItem>) {
    return this.request<NewsletterItem>('/api/newsletters', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async updateNewsletter(id: string, body: Partial<NewsletterItem>) {
    return this.request<NewsletterItem>(`/api/newsletters/${id}`, {
      method: 'PUT',
      body,
      auth: true,
    });
  }

  async recordNostrPublish(id: string, event: SignedNostrEvent, relays: string[]) {
    return this.request<{
      nostrEventId: string;
      nostrNaddr: string;
      nostrPublishedAt: number;
      nostrRelays: string[];
    }>(`/api/newsletters/${id}/nostr-publish`, {
      method: 'POST',
      body: { event, relays },
      auth: true,
    });
  }

  async deleteNewsletter(id: string) {
    return this.request<{ id: string }>(`/api/newsletters/${id}`, {
      method: 'DELETE',
      auth: true,
    });
  }

  async compileNewsletter(id: string, body?: { templateSlug?: TemplateSlug; customCss?: string }) {
    return this.request<{ compiledHtml: string; compiledText: string }>(
      `/api/newsletters/${id}/compile`,
      {
        method: 'POST',
        body,
        auth: true,
      }
    );
  }

  async testSendNewsletter(id: string, recipientEmail: string) {
    return this.request<{ message: string; recipient: string }>(
      `/api/newsletters/${id}/test-send`,
      {
        method: 'POST',
        body: { recipientEmail },
        auth: true,
      }
    );
  }

  // --- Contacts & Audience ---
  async listContacts(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    timezone?: string;
    tagId?: string;
    signal?: AbortSignal;
  } = {}) {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.search) q.set('search', params.search);
    if (params.status) q.set('status', params.status);
    if (params.timezone) q.set('timezone', params.timezone);
    if (params.tagId) q.set('tagId', params.tagId);

    return this.request<{ items: ContactItem[]; total: number; page: number; limit: number }>(
      `/api/contacts?${q.toString()}`,
      { auth: true, signal: params.signal }
    );
  }

  async createContact(body: {
    email: string;
    name?: string;
    firstName?: string;
    lastName?: string;
    timezone?: string;
    tagIds?: string[];
  }) {
    const name =
      body.name?.trim() ||
      [body.firstName?.trim(), body.lastName?.trim()].filter(Boolean).join(' ').trim() ||
      undefined;
    return this.request<ContactItem>('/api/contacts', {
      method: 'POST',
      body: {
        email: body.email,
        name,
        timezone: body.timezone,
        tagIds: body.tagIds,
      },
      auth: true,
    });
  }

  async importContacts(contactsList: ContactImportInput[]): Promise<ApiResponse<ContactImportResult>> {
    const mapped = contactsList.map((item) => {
      const name =
        item.name?.trim() ||
        [item.firstName?.trim(), item.lastName?.trim()].filter(Boolean).join(' ').trim() ||
        undefined;
      const payload: {
        email: string;
        name?: string;
        timezone?: string;
        tagIds?: string[];
        metadata?: Record<string, unknown>;
      } = { email: item.email };
      if (name !== undefined) payload.name = name;
      if (item.timezone !== undefined) payload.timezone = item.timezone;
      if (item.tagIds !== undefined) payload.tagIds = item.tagIds;
      if (item.metadata !== undefined) payload.metadata = item.metadata;
      return payload;
    });

    if (mapped.length === 0) {
      return this.request<ContactImportResult>('/api/contacts/batch', {
        method: 'POST',
        body: { contacts: [] },
        auth: true,
      });
    }

    const aggregated: ContactImportResult = {
      importedCount: 0,
      skippedCount: 0,
      suppressedCount: 0,
      totalProcessed: 0,
    };

    for (let i = 0; i < mapped.length; i += MAX_CONTACTS_PER_IMPORT) {
      const chunk = mapped.slice(i, i + MAX_CONTACTS_PER_IMPORT);
      const res = await this.request<ContactImportResult>('/api/contacts/batch', {
        method: 'POST',
        body: { contacts: chunk },
        auth: true,
      });

      if (!res.success || !res.data) {
        return res;
      }

      aggregated.importedCount += res.data.importedCount;
      aggregated.skippedCount += res.data.skippedCount;
      aggregated.suppressedCount += res.data.suppressedCount;
      aggregated.totalProcessed += res.data.totalProcessed;
    }

    return {
      success: true,
      data: aggregated,
      timestamp: Date.now(),
    };
  }

  async deleteContact(id: string) {
    return this.request<{ id: string }>(`/api/contacts/${id}`, {
      method: 'DELETE',
      auth: true,
    });
  }

  async getDmAudience(tagId?: string) {
    const query = tagId ? `?tagId=${encodeURIComponent(tagId)}` : '';
    return this.request<DmAudienceMember[]>(`/api/dm/audience${query}`, { auth: true });
  }

  async setDmOptIn(contactId: string, body: { dmOptIn: boolean; nostrPubkey?: string }) {
    return this.request<{ id: string; nostrPubkey: string | null; dmOptIn: boolean }>(
      `/api/dm/subscribers/${encodeURIComponent(contactId)}`,
      { method: 'PUT', body, auth: true }
    );
  }

  async createDmBroadcast(body: DmBroadcastInput) {
    return this.request<{ id: string; total: number; queuedRelayDeliveries: number }>('/api/dm/broadcasts', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async getDmBroadcast(id: string) {
    return this.request<DmBroadcastStatus>(`/api/dm/broadcasts/${encodeURIComponent(id)}`, { auth: true });
  }

  /**
   * DM signer for the active session: the in-memory key, or a NIP-07 extension with NIP-44. NIP-46 bunkers
   * expose signing only, so they cannot build gift wraps here.
   */
  async getDmSigner(): Promise<DmSigner> {
    const secretKey = this.getSecretKey();
    if (secretKey) return createSecretKeyDmSigner(secretKey);
    const extension = typeof window === 'undefined' ? undefined : (window as Window & { nostr?: Nip07LikeSigner }).nostr;
    if (!extension) {
      throw new Error('Sending Nostr DMs needs a local key or a NIP-07 extension with NIP-44 support');
    }
    return createNip07DmSigner(extension);
  }

  async listTags() {
    return this.request<TagItem[]>('/api/contacts/tags', { auth: true });
  }

  async createTag(body: { name: string; color?: string }) {
    return this.request<TagItem>('/api/contacts/tags', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  // --- Campaigns ---
  async listCampaigns(page = 1, limit = 20, signal?: AbortSignal) {
    return this.request<{ items: CampaignItem[]; total: number; page: number; limit: number }>(
      `/api/campaigns?page=${page}&limit=${limit}`,
      { auth: true, signal }
    );
  }

  async estimateCampaign(body: EstimateCampaignInput) {
    return this.request<{
      totalEligibleSubscribers: number;
      estimatedCreditCost: number;
      platformServiceCredits?: number;
      emailDeliveryCredits?: number;
      isCustomProvider?: boolean;
      effectiveFromEmail?: string;
      balanceCredits: number;
      hasSufficientCredits: boolean;
      timezoneBuckets: { timezone: string; count: number; hourOffset: number }[];
    }>('/api/campaigns/estimate', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async createCampaign(body: CreateCampaignInput) {
    return this.request<CampaignItem>('/api/campaigns', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async cancelCampaign(id: string) {
    return this.request<{ id: string; status: string }>(`/api/campaigns/${id}/cancel`, {
      method: 'POST',
      auth: true,
    });
  }

  // --- Templates ---
  async listTemplates() {
    return this.request<{
      templates: { slug: string; name: string; description: string; previewImage?: string }[];
    }>('/api/templates', { auth: true });
  }

  // --- Billing & Lightning ---
  async getLedger(params: { page?: number; limit?: number; signal?: AbortSignal } = {}) {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    const query = q.toString();
    return this.request<CreditLedgerData>(`/api/billing/ledger${query ? `?${query}` : ''}`, {
      auth: true,
      signal: params.signal,
    });
  }

  async getBalance() {
    return this.request<{ balanceCredits: number }>('/api/billing/balance', { auth: true });
  }

  async getStarterCredits() {
    return this.request<{ claimed: boolean; credits: number; nip05: string | null }>(
      '/api/billing/starter-credits',
      { auth: true }
    );
  }

  async claimStarterCredits(nip05?: string) {
    return this.request<{ creditsAwarded: number; newBalance: number; nip05: string }>(
      '/api/billing/starter-credits/claim',
      { method: 'POST', body: nip05 ? { nip05 } : {}, auth: true }
    );
  }

  async getPublicConfig() {
    return this.request<{ turnstileSiteKey: string | null }>('/api/public/config');
  }

  async createInvoice(body: { packageId?: string; credits?: number }) {
    return this.request<{
      invoiceId: string;
      pr: string;
      paymentHash: string;
      amountSats: number;
      credits: number;
      expiresAt: number;
    }>('/api/billing/invoices', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async pollInvoice(invoiceId: string) {
    return this.request<{
      status: 'pending' | 'settled' | 'expired';
      balanceCredits: number;
    }>(`/api/billing/invoices/${invoiceId}/poll`, { auth: true });
  }

  async connectNwc(connectionUri: string, autoTopupCredits?: number) {
    return this.request<{ success: boolean; walletPubkey: string }>('/api/billing/nwc/connect', {
      method: 'POST',
      body: { connectionUri, autoTopupCredits },
      auth: true,
    });
  }

  async nwcTopup(amountCredits: number) {
    return this.request<{ success: boolean; newBalance: number }>('/api/billing/nwc/topup', {
      method: 'POST',
      body: { amountCredits },
      auth: true,
    });
  }

  async disconnectNwc() {
    return this.request<{ success: boolean }>('/api/billing/nwc', {
      method: 'DELETE',
      auth: true,
    });
  }

  // --- Providers ---
  async listProviders() {
    return this.request<ProviderItem[]>('/api/providers', { auth: true });
  }

  async createProvider(body: {
    provider: UserEmailProvider;
    config: Record<string, any>;
    fromEmail?: string;
    fromName?: string;
    replyTo?: string;
    isDefault?: boolean;
  }) {
    return this.request<ProviderItem>('/api/providers', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async updateProvider(
    id: string,
    body: {
      fromEmail?: string;
      fromName?: string;
      replyTo?: string;
      isDefault?: boolean;
      config?: Record<string, any>;
    }
  ) {
    return this.request<ProviderItem>(`/api/providers/${id}`, {
      method: 'PUT',
      body,
      auth: true,
    });
  }

  async verifyProvider(id: string) {
    return this.request<{ id: string; verified: boolean; message: string }>(
      `/api/providers/${id}/verify`,
      {
        method: 'POST',
        auth: true,
      }
    );
  }

  async deleteProvider(id: string) {
    return this.request<{ id: string }>(`/api/providers/${id}`, {
      method: 'DELETE',
      auth: true,
    });
  }

  // --- AI provider (creator's own OpenAI-compatible endpoint) ---
  async getAiProvider() {
    return this.request<AiProviderSettings | null>('/api/ai-provider', { auth: true });
  }

  async saveAiProvider(body: { baseUrl: string; model: string; apiKey?: string }) {
    return this.request<AiProviderSettings>('/api/ai-provider', {
      method: 'PUT',
      body,
      auth: true,
    });
  }

  async deleteAiProvider() {
    return this.request<{ deleted: boolean }>('/api/ai-provider', {
      method: 'DELETE',
      auth: true,
    });
  }

  // --- Webhooks ---
  async listWebhooks() {
    return this.request<WebhookItem[]>('/api/webhooks', { auth: true });
  }

  async createWebhook(body: { url: string; description?: string; events?: string[] }) {
    return this.request<WebhookItem>('/api/webhooks', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async updateWebhook(id: string, body: { isActive?: boolean; events?: string[] }) {
    return this.request<WebhookItem>(`/api/webhooks/${id}`, {
      method: 'PUT',
      body,
      auth: true,
    });
  }

  async deleteWebhook(id: string) {
    return this.request<{ id: string }>(`/api/webhooks/${id}`, {
      method: 'DELETE',
      auth: true,
    });
  }

  async testWebhook(id: string) {
    return this.request<{ deliveryId?: string; success?: boolean; statusCode?: number; durationMs?: number }>(
      `/api/webhooks/${id}/test`,
      {
        method: 'POST',
        auth: true,
      }
    );
  }

  // --- Allowed Origin Domains (Form Embedding Protection) ---
  async getAllowedOrigins() {
    return this.request<{ allowedOrigins: string[] }>('/api/auth/allowed-origins', {
      auth: true,
    });
  }

  async updateAllowedOrigins(allowedOrigins: string[] | string) {
    return this.request<{ allowedOrigins: string[] }>('/api/auth/allowed-origins', {
      method: 'PUT',
      body: { allowedOrigins },
      auth: true,
    });
  }
}

