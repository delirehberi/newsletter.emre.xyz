import { Hono, type Context } from 'hono';
import {
  contacts,
  unsubscribes,
  users,
  subscriptionConfirmations,
  eq,
  and,
  or,
  gte,
  isNull,
} from '@nostr-newsletter/db';
import {
  isValidEmailAddress,
  generateSubscriptionToken,
  buildConfirmationUrl,
  isTokenExpired,
  DEFAULT_OPT_IN_EXPIRATION_SECONDS,
  createEmailDriver,
  isSendableProviderKey,
  resolveBuiltinSenderAddress,
  evaluatePlatformSender,
  isOriginAllowed,
  normalizeOrigin,
  verifyUnsubscribeToken,
  verifyTurnstileToken,
  isValidTimezone,
  TURNSTILE_SCRIPT_URL,
  type SendResult,
  type EmailProviderDriver,
} from '@nostr-newsletter/core';
import { renderOptInEmail, escapeHtml } from '@nostr-newsletter/templates';
import { decryptWithAppSecret, getAppSecret } from '../middleware/encryption';
import { resolveOwnedProviderKey } from '../email/provider-keys';
import { classifyDeliveryFailure, isEmailSuppressed, recordSuppression } from '../email/suppressions';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import {
  consumeRateLimit,
  consumeRateLimits,
  rateLimitSubject,
  rateLimitedResponse,
  clientIp,
  SUBSCRIBE_LIMIT_PER_IP,
  SUBSCRIBE_LIMIT_PER_ADDRESS,
} from '../middleware/rate-limit';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, Variables, ApiResponse } from '../types';

/**
 * Subscribe attempts one IP may make to one creator's form per hour. Keyed by IP and creator, so
 * other visitors keep working while one source is throttled.
 */
export const SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR = { limit: 5, windowSeconds: 3600 };

export const publicRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

/**
 * GET /api/public/embed.js
 * Serves the standalone <nostr-newsletter-signup> Web Component script.
 */
publicRouter.get('/embed.js', (c) => {
  // JSON-encoded, with "<" escaped so the value cannot close a surrounding <script> element.
  const siteKey = c.env.TURNSTILE_SECRET_KEY ? c.env.TURNSTILE_SITE_KEY?.trim() || '' : '';
  const turnstileSiteKey = JSON.stringify(siteKey).replace(/</g, '\\u003c');
  const turnstileScriptUrl = JSON.stringify(`${TURNSTILE_SCRIPT_URL}?render=explicit`);
  const js = `(function() {
  if (customElements.get('nostr-newsletter-signup')) return;

  var TURNSTILE_SITE_KEY = ${turnstileSiteKey};
  var TURNSTILE_SCRIPT_URL = ${turnstileScriptUrl};
  var turnstileReady = null;

  // Loads the Turnstile script once per page and resolves with window.turnstile.
  function loadTurnstile() {
    if (turnstileReady) return turnstileReady;
    turnstileReady = new Promise(function(resolve, reject) {
      if (window.turnstile) return resolve(window.turnstile);
      var script = document.createElement('script');
      script.src = TURNSTILE_SCRIPT_URL;
      script.async = true;
      script.onload = function() { resolve(window.turnstile); };
      script.onerror = function() { reject(new Error('Turnstile failed to load')); };
      document.head.appendChild(script);
    });
    return turnstileReady;
  }

  class NostrNewsletterSignup extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
    }

    connectedCallback() {
      this.render();
      this.setupTurnstile();
    }

    // The widget lives in the light DOM (projected through a slot), where Turnstile can render it.
    setupTurnstile() {
      if (!TURNSTILE_SITE_KEY || this.turnstileHost) return;
      var self = this;
      this.turnstileToken = '';
      this.turnstileHost = document.createElement('div');
      this.turnstileHost.slot = 'turnstile';
      this.appendChild(this.turnstileHost);
      loadTurnstile().then(function(turnstile) {
        self.turnstileWidgetId = turnstile.render(self.turnstileHost, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: self.getAttribute('theme') === 'light' ? 'light' : 'dark',
          callback: function(token) { self.turnstileToken = token; },
          'expired-callback': function() { self.turnstileToken = ''; },
          'error-callback': function() { self.turnstileToken = ''; },
        });
      }).catch(function() {
        self.turnstileToken = '';
      });
    }

    static get observedAttributes() {
      return ['user-id', 'theme', 'title', 'description', 'button-text', 'placeholder'];
    }

    attributeChangedCallback() {
      this.render();
    }

    render() {
      const userId = this.getAttribute('user-id') || '';
      const theme = this.getAttribute('theme') || 'dark';
      const title = this.getAttribute('title') || 'Subscribe to Newsletter';
      const description = this.getAttribute('description') || 'Get the latest curated Nostr insights delivered directly to your inbox.';
      const buttonText = this.getAttribute('button-text') || 'Subscribe';
      const placeholder = this.getAttribute('placeholder') || 'Enter your email address';
      const isDark = theme !== 'light';

      const bg = isDark ? '#111827' : '#ffffff';
      const border = isDark ? '#1f2937' : '#e2e8f0';
      const textPrimary = isDark ? '#f8fafc' : '#0f172a';
      const textSecondary = isDark ? '#94a3b8' : '#64748b';
      const inputBg = isDark ? '#0f172a' : '#f8fafc';
      const inputBorder = isDark ? '#334155' : '#cbd5e1';
      const btnBg = '#6366f1';
      const btnHover = '#4f46e5';

      this.shadowRoot.innerHTML = \`
        <style>
          :host {
            display: block;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            box-sizing: border-box;
          }
          *, *:before, *:after { box-sizing: inherit; }
          .card {
            background-color: \${bg};
            border: 1px solid \${border};
            border-radius: 12px;
            padding: 24px;
            max-width: 480px;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          }
          .title {
            margin: 0 0 6px;
            font-size: 18px;
            font-weight: 700;
            color: \${textPrimary};
            line-height: 1.3;
          }
          .description {
            margin: 0 0 18px;
            font-size: 14px;
            color: \${textSecondary};
            line-height: 1.5;
          }
          .form {
            display: flex;
            flex-direction: column;
            gap: 10px;
          }
          @media (min-width: 420px) {
            .form {
              flex-direction: row;
            }
          }
          .input {
            flex: 1;
            padding: 10px 14px;
            background: \${inputBg};
            border: 1px solid \${inputBorder};
            border-radius: 8px;
            color: \${textPrimary};
            font-size: 14px;
            outline: none;
            transition: border-color 0.2s;
          }
          .input:focus {
            border-color: \${btnBg};
          }
          .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 10px 20px;
            background-color: \${btnBg};
            color: #ffffff;
            font-weight: 600;
            font-size: 14px;
            border: none;
            border-radius: 8px;
            cursor: pointer;
            transition: background-color 0.2s, opacity 0.2s;
            white-space: nowrap;
          }
          .btn:hover { background-color: \${btnHover}; }
          .btn:disabled { opacity: 0.6; cursor: not-allowed; }
          .status {
            margin-top: 12px;
            font-size: 13px;
            line-height: 1.4;
            display: none;
          }
          .status.error {
            display: block;
            color: #ef4444;
          }
          .status.success {
            display: block;
            color: #10b981;
          }
        </style>
        <div class="card">
          <div class="title" id="title-text"></div>
          <div class="description" id="description-text"></div>
          <form class="form" id="signup-form">
            <input 
              type="email" 
              class="input" 
              id="email-input" 
              required 
              aria-label="Email Address" 
            />
            <button type="submit" class="btn" id="submit-btn"></button>
          </form>
          <slot name="turnstile"></slot>
          <div class="status" id="status-msg"></div>
        </div>
      \`;

      const form = this.shadowRoot.getElementById('signup-form');
      const emailInput = this.shadowRoot.getElementById('email-input');
      const submitBtn = this.shadowRoot.getElementById('submit-btn');
      const statusMsg = this.shadowRoot.getElementById('status-msg');

      // Host-page attributes are untrusted: assign them as text, never as markup.
      this.shadowRoot.getElementById('title-text').textContent = title;
      this.shadowRoot.getElementById('description-text').textContent = description;
      emailInput.setAttribute('placeholder', placeholder);
      submitBtn.textContent = buttonText;

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = emailInput.value.trim();
        if (!email) return;
        if (TURNSTILE_SITE_KEY && !this.turnstileToken) {
          statusMsg.className = 'status error';
          statusMsg.textContent = 'Please complete the verification challenge first.';
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Subscribing...';
        statusMsg.className = 'status';
        statusMsg.textContent = '';

        try {
          const scriptEl = document.querySelector('script[src*="/api/public/embed.js"]');
          const hostUrl = scriptEl ? new URL(scriptEl.src).origin : window.location.origin;
          const endpoint = hostUrl + '/api/public/subscribe';

          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({
              userId: userId,
              email: email,
              source: 'web_component',
              turnstileToken: this.turnstileToken || undefined,
            }),
          });

          const data = await res.json();
          if (res.ok && data.success) {
            statusMsg.className = 'status success';
            statusMsg.textContent = data.message || 'Check your email to confirm your subscription!';
            emailInput.value = '';
          } else {
            statusMsg.className = 'status error';
            statusMsg.textContent = data.error || 'Failed to subscribe. Please try again.';
          }
        } catch (err) {
          statusMsg.className = 'status error';
          statusMsg.textContent = 'Connection error. Please check your network and try again.';
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = buttonText;
          // Turnstile tokens are single-use; get a fresh one for the next submission.
          if (TURNSTILE_SITE_KEY && window.turnstile && this.turnstileWidgetId !== undefined) {
            this.turnstileToken = '';
            window.turnstile.reset(this.turnstileWidgetId);
          }
        }
      });
    }
  }

  customElements.define('nostr-newsletter-signup', NostrNewsletterSignup);
})();`;

  return c.text(js, 200, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
});

/**
 * GET /api/public/config
 * Public settings needed to build subscribe forms (the Turnstile site key, when enabled).
 */
publicRouter.get('/config', (c) => {
  return c.json<ApiResponse<{ turnstileSiteKey: string | null }>>({
    success: true,
    data: {
      turnstileSiteKey: c.env.TURNSTILE_SECRET_KEY && c.env.TURNSTILE_SITE_KEY ? c.env.TURNSTILE_SITE_KEY : null,
    },
    timestamp: Date.now(),
  });
});

/** Longest accepted creator identifier: a user id, hex pubkey or npub all fit well within it. */
const MAX_CREATOR_ID_LENGTH = 128;
/** Longest stored subscription `source` label; longer values are truncated. */
const MAX_SOURCE_LENGTH = 64;
const MAX_NAME_LENGTH = 100;
const DEFAULT_SUBSCRIBE_SOURCE = 'web_form';

type TextField = { valid: true; value: string } | { valid: false };

/**
 * Reads the first non-empty field among `keys` as trimmed text. Public form and JSON bodies are
 * untrusted, so a present value that is not a string (a number, object or uploaded file) is
 * reported as invalid instead of throwing on `.trim()`.
 */
function readTextField(body: Record<string, unknown>, keys: string[]): TextField {
  for (const key of keys) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') continue;
    if (typeof raw !== 'string') return { valid: false };
    const trimmed = raw.trim();
    if (trimmed) return { valid: true, value: trimmed };
  }
  return { valid: true, value: '' };
}

/**
 * POST /api/public/subscribe
 * Public endpoint for newsletter subscriptions with Double Opt-In verification.
 */
publicRouter.post('/subscribe', async (c) => {
  const db = c.get('db');
  const env = c.env;
  const ip = clientIp(c);

  const ipLimit = await consumeRateLimit(db, {
    key: `subscribe:ip:${await rateLimitSubject(ip)}`,
    ...SUBSCRIBE_LIMIT_PER_IP,
  });
  if (!ipLimit.allowed) {
    return rateLimitedResponse(c, ipLimit, 'Too many subscription attempts. Please try again later.');
  }

  let body: Record<string, unknown> = {};
  const contentType = c.req.header('content-type') || '';

  if (contentType.includes('application/json')) {
    const parsed: unknown = await c.req.json().catch(() => ({}));
    body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } else if (
    contentType.includes('application/x-www-form-urlencoded') ||
    contentType.includes('multipart/form-data')
  ) {
    const formData = await c.req.formData().catch(() => new FormData());
    body = Object.fromEntries(formData.entries());
  }

  const creatorField = readTextField(
    { ...body, queryUserId: c.req.query('userId') },
    ['userId', 'user_id', 'creator', 'npub', 'queryUserId']
  );
  const emailField = readTextField(body, ['email']);
  const nameField = readTextField(body, ['name']);
  const timezoneField = readTextField(body, ['timezone']);
  const sourceField = readTextField(body, ['source']);

  const userIdOrPubkey = creatorField.valid ? creatorField.value : '';
  const rawEmail = emailField.valid ? emailField.value : '';
  const rawName = nameField.valid ? nameField.value : '';
  // An invalid or missing timezone is not an error: it is ignored (existing contacts keep theirs).
  const timezone =
    timezoneField.valid && timezoneField.value && isValidTimezone(timezoneField.value) ? timezoneField.value : null;
  const source = ((sourceField.valid && sourceField.value) || DEFAULT_SUBSCRIBE_SOURCE).slice(0, MAX_SOURCE_LENGTH);

  // Validate Creator identifier
  if (!creatorField.valid || !userIdOrPubkey || userIdOrPubkey.length > MAX_CREATOR_ID_LENGTH) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Creator identifier (userId or npub) is required',
        timestamp: Date.now(),
      },
      400
    );
  }

  // Validate Email
  if (!rawEmail || !isValidEmailAddress(rawEmail)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'A valid email address is required',
        timestamp: Date.now(),
      },
      400
    );
  }

  // Bot protection: when Turnstile is configured, every subscribe request needs a valid token.
  // HTML forms submit it as `cf-turnstile-response`; JSON clients may send `turnstileToken`.
  if (env.TURNSTILE_SECRET_KEY) {
    const verification = await verifyTurnstileToken(
      env.TURNSTILE_SECRET_KEY,
      body['cf-turnstile-response'] ?? body.turnstileToken,
      ip
    );
    if (!verification.success) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Verification failed. Please complete the challenge and try again.',
          timestamp: Date.now(),
        },
        403
      );
    }
  }

  const cleanEmail = rawEmail.toLowerCase();
  const cleanName = rawName ? rawName.slice(0, MAX_NAME_LENGTH) : null;

  // Find creator user
  const user = await db.query.users.findFirst({
    where: or(
      eq(users.id, userIdOrPubkey),
      eq(users.pubkey, userIdOrPubkey),
      eq(users.npub, userIdOrPubkey)
    ),
    with: {
      profile: true,
    },
  });

  if (!user) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter creator not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  // 3. Check Origin Authorization (CORS & Embedding Protection)
  const rawReqOrigin = c.req.header('origin') || null;
  const rawReqReferer = c.req.header('referer') || null;
  const effectiveOrigin = rawReqOrigin || (rawReqReferer ? normalizeOrigin(rawReqReferer) : null);

  if (user.allowedOrigins) {
    const isAllowed = isOriginAllowed(effectiveOrigin, user.allowedOrigins);
    if (!isAllowed) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: `The website hosting this form (${effectiveOrigin || 'unknown'}) is not authorized by the newsletter creator.`,
          timestamp: Date.now(),
        },
        403
      );
    }
  }

  if (effectiveOrigin) {
    c.header('Access-Control-Allow-Origin', effectiveOrigin);
    c.header('Vary', 'Origin');
  }

  // Protects recipients from confirmation-email bombing and the creator's sending quota. The
  // creator bucket is per IP, so a handful of IPs cannot lock everyone out of a signup form.
  const exceeded = await consumeRateLimits(db, [
    {
      key: `subscribe:creator-ip:${user.id}:${await rateLimitSubject(ip)}`,
      ...SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR,
    },
    { key: `subscribe:address:${user.id}:${await rateLimitSubject(cleanEmail)}`, ...SUBSCRIBE_LIMIT_PER_ADDRESS },
  ]);
  if (exceeded) {
    return rateLimitedResponse(c, exceeded, 'Too many subscription attempts for this newsletter. Please try again later.');
  }

  const now = Math.floor(Date.now() / 1000);

  // Check if contact already exists
  const existingContact = await db.query.contacts.findFirst({
    where: and(eq(contacts.userId, user.id), eq(contacts.email, cleanEmail)),
  });

  if (existingContact && existingContact.status === 'subscribed') {
    return c.json<ApiResponse>(
      {
        success: true,
        message: 'You are already subscribed to this newsletter.',
        timestamp: Date.now(),
      },
      200
    );
  }

  // Bounced or complained addresses stay suppressed: no confirmation email, no status change.
  if (existingContact?.status === 'bounced' || (await isEmailSuppressed(db, user.id, cleanEmail))) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'This email address cannot be subscribed to this newsletter.',
        timestamp: Date.now(),
      },
      409
    );
  }

  // Resolve sender credentials & provider before writing anything. Same default resolution as
  // campaigns: the creator's default key, then any of their keys, then the platform sender.
  let providerType: 'cloudflare_email' | 'resend' | 'mailchimp' = 'cloudflare_email';
  let providerCredentials: Record<string, string> = {};
  let fromEmail = resolveBuiltinSenderAddress({
    platformDomain: env.PLATFORM_EMAIL_DOMAIN,
    npub: user.npub,
    pubkey: user.pubkey,
  });
  let fromName = user.profile?.displayName || user.profile?.name || 'Newsletter';
  let replyTo: string | undefined = undefined;

  const providerResolution = await resolveOwnedProviderKey(db, user.id);
  const activeProviderKey = providerResolution.ok ? providerResolution.providerKey : null;

  if (activeProviderKey) {
    // Never send through an unverified key or a legacy `cloudflare_email`/`custom` row, and never
    // fall back to the platform sender for a creator who configured their own provider.
    if (!isSendableProviderKey(activeProviderKey)) {
      console.error(
        `[Subscribe] requestId=${c.get('requestId')} provider key ${activeProviderKey.id} for user ${user.id} is not sendable (provider=${activeProviderKey.provider}, verified=${activeProviderKey.verified})`
      );
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'This newsletter cannot send confirmation emails right now. Please try again later.',
          timestamp: Date.now(),
        },
        503
      );
    }
    try {
      const decrypted = await decryptWithAppSecret(activeProviderKey.encryptedConfig, env.APP_SECRET, env.ENVIRONMENT);
      providerCredentials = JSON.parse(decrypted);
      providerType = activeProviderKey.provider;
      if (activeProviderKey.fromEmail) fromEmail = activeProviderKey.fromEmail;
      if (activeProviderKey.fromName) fromName = activeProviderKey.fromName;
      if (activeProviderKey.replyTo) replyTo = activeProviderKey.replyTo;
    } catch (err) {
      // Never fall back to the platform sender for a creator who configured their own provider.
      console.error(
        `[Subscribe] requestId=${c.get('requestId')} cannot decrypt provider key ${activeProviderKey.id} for user ${user.id}:`,
        (err as Error).message
      );
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'This newsletter cannot send confirmation emails right now. Please try again later.',
          timestamp: Date.now(),
        },
        503
      );
    }
  }

  const platformSender = evaluatePlatformSender(fromEmail, {
    npub: user.npub,
    pubkey: user.pubkey,
    platformDomain: env.PLATFORM_EMAIL_DOMAIN,
  });
  if (!platformSender.allowed || !platformSender.normalizedFromEmail) {
    console.error(
      `[Subscribe] requestId=${c.get('requestId')} rejected platform sender for user ${user.id}: ${platformSender.error}`
    );
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'This newsletter cannot send confirmation emails right now. Please try again later.',
        timestamp: Date.now(),
      },
      503
    );
  }
  fromEmail = platformSender.normalizedFromEmail;

  // Create the driver before writing the contact, so a driver failure leaves nothing behind.
  let driver: EmailProviderDriver;
  try {
    driver = createEmailDriver(providerType, {
      cloudflareEmailBinding: env.EMAIL,
    });
  } catch (err) {
    console.error(
      `[Subscribe] requestId=${c.get('requestId')} cannot create ${providerType} driver for user ${user.id}:`,
      (err as Error).message
    );
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'This newsletter cannot send confirmation emails right now. Please try again later.',
        timestamp: Date.now(),
      },
      503
    );
  }

  // An existing pending or unsubscribed contact keeps its status until the link is confirmed, so
  // an anonymous request can never turn it into `pending` for the creator to re-subscribe.
  let contactId = existingContact?.id;
  const createdContact = !existingContact;

  if (existingContact) {
    await db
      .update(contacts)
      .set({
        name: cleanName || existingContact.name,
        timezone: timezone ?? existingContact.timezone,
        updatedAt: now,
      })
      .where(eq(contacts.id, existingContact.id));
  } else {
    contactId = crypto.randomUUID();
    await db.insert(contacts).values({
      id: contactId,
      userId: user.id,
      email: cleanEmail,
      name: cleanName,
      timezone: timezone ?? 'UTC',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
  }

  // Only the newest confirmation link may work: expire this contact's earlier pending tokens.
  // (`isTokenExpired` treats expiresAt <= now as expired.)
  await db
    .update(subscriptionConfirmations)
    .set({ expiresAt: now })
    .where(
      and(
        eq(subscriptionConfirmations.contactId, contactId!),
        isNull(subscriptionConfirmations.confirmedAt),
        gte(subscriptionConfirmations.expiresAt, now)
      )
    );

  // Generate double opt-in confirmation token
  const token = generateSubscriptionToken();
  const expiresAt = now + DEFAULT_OPT_IN_EXPIRATION_SECONDS;
  const confirmationId = crypto.randomUUID();

  await db.insert(subscriptionConfirmations).values({
    id: confirmationId,
    userId: user.id,
    contactId: contactId!,
    token,
    source,
    expiresAt,
    createdAt: now,
  });

  // Build confirmation link
  const requestUrl = new URL(c.req.url);
  const origin = requestUrl.origin;
  const confirmationUrl = buildConfirmationUrl(origin, token);

  // Render double opt-in transactional email
  const optInEmail = renderOptInEmail({
    newsletterTitle: user.profile?.displayName || user.profile?.name || undefined,
    creatorName: user.profile?.name || user.npub,
    confirmationUrl,
    recipientEmail: cleanEmail,
    expiresInHours: 48,
  });

  let sendResult: SendResult;
  try {
    sendResult = await driver.sendBatch(
      {
        fromEmail,
        fromName,
        replyTo: replyTo || undefined,
        subject: optInEmail.subject,
        html: optInEmail.html,
        text: optInEmail.text,
        recipients: [
          {
            email: cleanEmail,
            name: cleanName || undefined,
            timezone: timezone ?? existingContact?.timezone ?? 'UTC',
          },
        ],
      },
      providerCredentials
    );
  } catch (sendErr) {
    sendResult = {
      success: false,
      provider: driver.name,
      deliveredCount: 0,
      failedCount: 1,
      errors: [{ email: cleanEmail, error: sendErr instanceof Error ? sendErr.message : String(sendErr) }],
    };
  }

  if (!sendResult.success || sendResult.failedCount > 0) {
    const sendError = sendResult.errors?.[0]?.error || 'Send failed';
    console.error(
      `[Subscribe] requestId=${c.get('requestId')} confirmation email for user ${user.id} failed via ${driver.name}:`,
      sendError
    );

    const suppression = classifyDeliveryFailure(sendError);
    if (suppression) {
      await recordSuppression(db, { userId: user.id, email: cleanEmail, reason: suppression, detail: sendError, now });
    }

    // Leave no usable link or unconfirmed contact behind for a confirmation that was never sent.
    if (createdContact) {
      await db.delete(contacts).where(eq(contacts.id, contactId!));
    } else {
      await db
        .update(subscriptionConfirmations)
        .set({ expiresAt: now })
        .where(eq(subscriptionConfirmations.id, confirmationId));
    }

    return c.json<ApiResponse>(
      {
        success: false,
        error: suppression
          ? 'This email address cannot be subscribed to this newsletter.'
          : 'We could not send the confirmation email. Please try again later.',
        timestamp: Date.now(),
      },
      suppression ? 409 : 502
    );
  }

  const isHtmlAccept = (c.req.header('accept') || '').includes('text/html');

  if (isHtmlAccept && !contentType.includes('application/json')) {
    return c.html(
      `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Confirm Your Subscription</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
          .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 480px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
          h1 { font-size: 24px; margin-bottom: 12px; color: #e2e8f0; }
          p { color: #94a3b8; line-height: 1.6; font-size: 15px; margin-bottom: 20px; }
          .email { color: #818cf8; font-weight: 600; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Almost There!</h1>
          <p>We've sent a verification link to <span class="email">${escapeHtml(cleanEmail)}</span>.</p>
          <p>Please check your email and click the confirmation link to complete your newsletter subscription.</p>
        </div>
      </body>
      </html>`,
      200
    );
  }

  return c.json<ApiResponse>(
    {
      success: true,
      message: 'Please check your email to confirm your subscription.',
      timestamp: Date.now(),
    },
    200
  );
});

/**
 * Renders a small status page for the double opt-in confirmation flow.
 */
function confirmationNoticePage(heading: string, message: string, color: string): string {
  return `<!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>${escapeHtml(heading)}</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 480px; text-align: center; }
        h1 { font-size: 22px; color: ${color}; margin-bottom: 12px; }
        p { color: #94a3b8; line-height: 1.5; font-size: 15px; }
      </style>
    </head>
    <body>
      <div class="card">
        <h1>${escapeHtml(heading)}</h1>
        <p>${escapeHtml(message)}</p>
      </div>
    </body>
    </html>`;
}

/**
 * GET /api/public/confirm-subscription
 * Verifies double opt-in confirmation token and activates contact subscription.
 */
publicRouter.get('/confirm-subscription', async (c) => {
  const token = c.req.query('token')?.trim();
  const db = c.get('db');

  if (!token || token.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(token)) {
    return c.html(
      `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Invalid Confirmation Link</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
          .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 480px; text-align: center; }
          h1 { font-size: 22px; color: #ef4444; margin-bottom: 12px; }
          p { color: #94a3b8; line-height: 1.5; font-size: 15px; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Invalid Confirmation Link</h1>
          <p>The confirmation link you followed is malformed or invalid.</p>
        </div>
      </body>
      </html>`,
      400
    );
  }

  const confirmation = await db.query.subscriptionConfirmations.findFirst({
    where: eq(subscriptionConfirmations.token, token),
  });

  if (!confirmation) {
    return c.html(
      `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Subscription Not Found</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
          .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 480px; text-align: center; }
          h1 { font-size: 22px; color: #ef4444; margin-bottom: 12px; }
          p { color: #94a3b8; line-height: 1.5; font-size: 15px; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Subscription Request Not Found</h1>
          <p>We could not find an active subscription request for this token. It may have already expired.</p>
        </div>
      </body>
      </html>`,
      404
    );
  }

  const now = Math.floor(Date.now() / 1000);

  if (isTokenExpired(confirmation.expiresAt, now)) {
    return c.html(
      `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Confirmation Link Expired</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
          .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 480px; text-align: center; }
          h1 { font-size: 22px; color: #f59e0b; margin-bottom: 12px; }
          p { color: #94a3b8; line-height: 1.5; font-size: 15px; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Confirmation Link Expired</h1>
          <p>This verification link has expired. Please sign up again to receive a fresh confirmation link.</p>
        </div>
      </body>
      </html>`,
      400
    );
  }

  if (confirmation.confirmedAt) {
    return c.html(
      confirmationNoticePage('Already Confirmed', 'This confirmation link has already been used.', '#818cf8'),
      200
    );
  }

  const contact = await db.query.contacts.findFirst({
    where: eq(contacts.id, confirmation.contactId),
  });
  if (!contact) {
    return c.html(confirmationNoticePage('Subscription Not Found', 'This subscription request no longer exists.', '#ef4444'), 404);
  }

  // A link issued before the address last unsubscribed must not re-subscribe it.
  const laterUnsubscribe = await db.query.unsubscribes.findFirst({
    where: and(
      eq(unsubscribes.userId, confirmation.userId),
      eq(unsubscribes.email, contact.email),
      gte(unsubscribes.unsubscribedAt, confirmation.createdAt)
    ),
  });
  if (laterUnsubscribe) {
    return c.html(
      confirmationNoticePage(
        'Confirmation Link Expired',
        'This address unsubscribed after this link was sent. Please sign up again to receive a fresh confirmation link.',
        '#f59e0b'
      ),
      400
    );
  }

  // Bounces and complaints are never cleared by an opt-in, even one issued before them.
  if (contact.status === 'bounced' || (await isEmailSuppressed(db, confirmation.userId, contact.email))) {
    return c.html(
      confirmationNoticePage(
        'Subscription Unavailable',
        'This email address cannot be subscribed to this newsletter.',
        '#ef4444'
      ),
      409
    );
  }

  // Each link confirms once; the conditional update also settles concurrent clicks.
  const claimed = await db
    .update(subscriptionConfirmations)
    .set({ confirmedAt: now })
    .where(and(eq(subscriptionConfirmations.id, confirmation.id), isNull(subscriptionConfirmations.confirmedAt)))
    .returning({ id: subscriptionConfirmations.id });
  if (claimed.length === 0) {
    return c.html(
      confirmationNoticePage('Already Confirmed', 'This confirmation link has already been used.', '#818cf8'),
      200
    );
  }

  await db
    .update(contacts)
    .set({ status: 'subscribed', updatedAt: now })
    .where(eq(contacts.id, confirmation.contactId));

  // The recipient explicitly opted back in, so earlier unsubscribe records no longer apply.
  await db
    .delete(unsubscribes)
    .where(and(eq(unsubscribes.userId, confirmation.userId), eq(unsubscribes.email, contact.email)));

  await enqueueWebhookEvent(
    db,
    c.env,
    confirmation.userId,
    'subscriber.created',
    {
      contactId: contact.id,
      email: contact.email,
      name: contact.name,
      timezone: contact.timezone,
      source: confirmation.source || 'double_opt_in',
    },
    now
  );

  return c.html(
    `<!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Subscription Confirmed</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 480px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
        .icon { width: 48px; height: 48px; background: rgba(16, 185, 129, 0.2); color: #10b981; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; font-size: 24px; }
        h1 { font-size: 24px; margin-bottom: 12px; color: #e2e8f0; }
        p { color: #94a3b8; line-height: 1.6; font-size: 15px; margin-bottom: 16px; }
        .email { color: #818cf8; font-weight: 600; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="icon">✓</div>
        <h1>Subscription Confirmed!</h1>
        <p>Thank you! Your email (<span class="email">${escapeHtml(contact.email)}</span>) has been verified.</p>
        <p>You will receive upcoming editions and digests directly in your inbox.</p>
      </div>
    </body>
    </html>`,
    200
  );
});

type PublicContext = Context<{ Bindings: Bindings; Variables: Variables }>;
type ContactRecord = NonNullable<Awaited<ReturnType<Database['query']['contacts']['findFirst']>>>;

const UNSUBSCRIBE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/**
 * Validates the signed unsubscribe parameters (`id`, `c`, `sig`) and loads the contact.
 * Returns an error code when the link is malformed, unsigned, tampered with or unknown.
 */
async function resolveSignedUnsubscribe(
  c: PublicContext
): Promise<
  | { ok: true; contact: ContactRecord; campaignId: string | null }
  | { ok: false; status: 400 | 403 | 404 | 503; error: string }
> {
  const contactId = (c.req.query('id') || c.req.query('contactId'))?.trim();
  const campaignId = (c.req.query('c') || c.req.query('campaignId'))?.trim() || null;
  const signature = c.req.query('sig')?.trim();

  if (!contactId || contactId.length > 64 || !UNSUBSCRIBE_ID_PATTERN.test(contactId)) {
    return { ok: false, status: 400, error: 'Invalid recipient identifier' };
  }
  if (campaignId && (campaignId.length > 64 || !UNSUBSCRIBE_ID_PATTERN.test(campaignId))) {
    return { ok: false, status: 400, error: 'Invalid campaign identifier' };
  }

  let secret: string;
  try {
    secret = getAppSecret(c.env.APP_SECRET, c.env.ENVIRONMENT);
  } catch (err) {
    console.error('[Unsubscribe] Cannot verify unsubscribe signature:', (err as Error).message);
    return { ok: false, status: 503, error: 'Unsubscribe is temporarily unavailable' };
  }

  const valid = await verifyUnsubscribeToken(contactId, campaignId, signature, secret);
  if (!valid) {
    return { ok: false, status: 403, error: 'Invalid or tampered unsubscribe link' };
  }

  const db = c.get('db');
  const contact = await db.query.contacts.findFirst({
    where: eq(contacts.id, contactId),
  });
  if (!contact) {
    return { ok: false, status: 404, error: 'Contact not found' };
  }

  return { ok: true, contact, campaignId };
}

/**
 * Marks a contact unsubscribed and records the unsubscribe once per creator/email pair.
 */
async function performUnsubscribe(
  db: Database,
  env: Bindings,
  contact: ContactRecord,
  campaignId: string | null,
  reason: string
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);

  await db
    .update(contacts)
    .set({ status: 'unsubscribed', updatedAt: now })
    .where(eq(contacts.id, contact.id));

  const existingUnsub = await db.query.unsubscribes.findFirst({
    where: and(eq(unsubscribes.userId, contact.userId), eq(unsubscribes.email, contact.email)),
  });

  if (!existingUnsub) {
    await db.insert(unsubscribes).values({
      id: crypto.randomUUID(),
      userId: contact.userId,
      contactId: contact.id,
      email: contact.email,
      reason,
      campaignId,
      unsubscribedAt: now,
    });

    await enqueueWebhookEvent(
      db,
      env,
      contact.userId,
      'subscriber.unsubscribed',
      {
        contactId: contact.id,
        email: contact.email,
        campaignId,
        reason,
      },
      now
    );
  }
}

const UNSUBSCRIBE_PAGE_STYLES = `
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .card { background: #1e293b; padding: 40px; border-radius: 12px; border: 1px solid #334155; max-width: 460px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
        h1 { font-size: 24px; margin-bottom: 12px; color: #e2e8f0; }
        p { color: #94a3b8; line-height: 1.5; font-size: 15px; margin-bottom: 24px; }
        .email { color: #818cf8; font-weight: 600; }
        button { background: #6366f1; color: #ffffff; border: none; border-radius: 8px; padding: 12px 24px; font-size: 15px; font-weight: 600; cursor: pointer; }
        button:hover { background: #4f46e5; }`;

/** Renders an unsubscribe-flow page around an already-escaped HTML body. */
function unsubscribePage(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="robots" content="noindex">
      <title>${escapeHtml(title)}</title>
      <style>${UNSUBSCRIBE_PAGE_STYLES}
      </style>
    </head>
    <body>
      <div class="card">
        ${bodyHtml}
      </div>
    </body>
    </html>`;
}

function unsubscribeErrorPage(status: number, error: string): string {
  const heading = status === 404 ? 'Subscription Not Found' : 'Invalid Unsubscribe Link';
  return unsubscribePage(heading, `<h1>${heading}</h1>\n        <p>${escapeHtml(error)}.</p>`);
}

function unsubscribedPage(email: string): string {
  return unsubscribePage(
    'Unsubscribed Successfully',
    `<h1>Unsubscribed</h1>
        <p>You have been successfully unsubscribed from this newsletter list (<span class="email">${escapeHtml(email)}</span>).</p>
        <p>You will no longer receive broadcast emails from this creator.</p>`
  );
}

/**
 * The confirmation step shown for a GET. It posts back to the same signed URL, so the signature
 * is verified again on submit; the hidden field mirrors the RFC 8058 one-click body.
 */
function unsubscribeConfirmPage(email: string, actionUrl: string): string {
  return unsubscribePage(
    'Confirm Unsubscribe',
    `<h1>Unsubscribe?</h1>
        <p>Stop receiving this newsletter at <span class="email">${escapeHtml(email)}</span>?</p>
        <form method="POST" action="${escapeHtml(actionUrl)}">
          <input type="hidden" name="List-Unsubscribe" value="One-Click">
          <button type="submit">Unsubscribe</button>
        </form>`
  );
}

/** True when the client wants an HTML page back (a browser form submit) rather than a mail client's POST. */
function wantsHtml(c: PublicContext): boolean {
  return (c.req.header('accept') || '').includes('text/html');
}

/**
 * GET /api/public/unsubscribe
 * Browser unsubscribe links. Verifies the HMAC signature and shows a confirmation page; the GET
 * itself changes nothing, because mail security scanners (Safe Links and similar) prefetch links.
 */
publicRouter.get('/unsubscribe', async (c) => {
  const resolved = await resolveSignedUnsubscribe(c);

  if (!resolved.ok) {
    return c.html(unsubscribeErrorPage(resolved.status, resolved.error), resolved.status);
  }

  const { contact } = resolved;
  if (contact.status === 'unsubscribed') {
    return c.html(unsubscribedPage(contact.email), 200);
  }

  const requestUrl = new URL(c.req.url);
  return c.html(unsubscribeConfirmPage(contact.email, `${requestUrl.pathname}${requestUrl.search}`), 200);
});

/**
 * POST /api/public/unsubscribe
 * Performs the unsubscribe. Serves both RFC 8058 List-Unsubscribe=One-Click POSTs from mail
 * clients (plain-text reply) and the confirmation page's form (HTML reply).
 * Requires a valid HMAC signature.
 */
publicRouter.post('/unsubscribe', async (c) => {
  const resolved = await resolveSignedUnsubscribe(c);
  const htmlReply = wantsHtml(c);

  if (!resolved.ok) {
    if (htmlReply) {
      return c.html(unsubscribeErrorPage(resolved.status, resolved.error), resolved.status);
    }
    return c.json<ApiResponse>(
      {
        success: false,
        error: resolved.error,
        timestamp: Date.now(),
      },
      resolved.status
    );
  }

  await performUnsubscribe(
    c.get('db'),
    c.env,
    resolved.contact,
    resolved.campaignId,
    htmlReply ? 'Web Unsubscribe (Confirmed)' : 'RFC 8058 One-Click Header Unsubscribe'
  );

  if (htmlReply) {
    return c.html(unsubscribedPage(resolved.contact.email), 200);
  }
  return c.text('Unsubscribed successfully', 200);
});
