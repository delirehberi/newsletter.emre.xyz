import { describe, it, expect } from 'vitest';
import { createEmailDriver } from '../src/email/factory';
import { CloudflareEmailDriver } from '../src/email/drivers/cloudflare';
import { ResendDriver } from '../src/email/drivers/resend';
import { MailchimpDriver } from '../src/email/drivers/mailchimp';
import type { SendPayload } from '../src/email/types';

describe('Email Provider Drivers', () => {
  const samplePayload: SendPayload = {
    fromEmail: 'newsletter@mybrand.com',
    fromName: 'MyBrand News',
    replyTo: 'contact@mybrand.com',
    subject: 'Weekly Digest #1',
    html: '<h1>Hello Subscribers</h1><p>Here is this week’s issue.</p>',
    text: 'Hello Subscribers. Here is this week’s issue.',
    recipients: [
      {
        email: 'alice@example.com',
        name: 'Alice',
        unsubscribeUrl: 'https://mybrand.com/unsubscribe/alice_token',
      },
      {
        email: 'bob@example.com',
        name: 'Bob',
      },
    ],
  };

  describe('Cloudflare Email Driver', () => {
    it('dispatches emails via worker binding and injects RFC 8058 headers', async () => {
      const sentCalls: any[] = [];
      const mockBinding = {
        async send(msg: any) {
          sentCalls.push(msg);
          return { messageId: 'cf_msg_123' };
        },
      };

      const driver = new CloudflareEmailDriver(mockBinding);
      const isVerified = await driver.verifyCredentials({ verifiedDomain: 'mybrand.com' });
      expect(isVerified).toEqual({
        verified: true,
        message: 'Cloudflare Worker Email binding (env.EMAIL) is active',
      });

      const result = await driver.sendBatch(samplePayload, {});
      expect(result.success).toBe(true);
      expect(result.deliveredCount).toBe(2);
      expect(result.failedCount).toBe(0);
      expect(result.messageId).toBe('cf_msg_123');
      expect(sentCalls).toHaveLength(2);

      // Verify message payload shape
      const aliceCall = sentCalls.find((c) => c.to?.email === 'alice@example.com' || c.to === 'alice@example.com');
      expect(aliceCall?.subject).toBe('Weekly Digest #1');
      expect(aliceCall?.html).toContain('Hello Subscribers');
      expect(aliceCall?.text).toContain('Hello Subscribers');
      expect(aliceCall?.from).toEqual({ email: 'newsletter@mybrand.com', name: 'MyBrand News' });
      expect(aliceCall?.replyTo).toBe('contact@mybrand.com');
      expect(aliceCall?.headers['List-Unsubscribe']).toBe('<https://mybrand.com/unsubscribe/alice_token>');
      expect(aliceCall?.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    });

    it('returns error when emailBinding is not present during sendBatch', async () => {
      const driver = new CloudflareEmailDriver();
      const result = await driver.sendBatch(samplePayload, {});
      expect(result.success).toBe(false);
      expect(result.deliveredCount).toBe(0);
      expect(result.failedCount).toBe(2);
      expect(result.errors?.[0]?.error).toContain('env.EMAIL');
    });

    it('verifies sender domain extracted from fromEmail when no direct binding is present', async () => {
      const driver = new CloudflareEmailDriver();
      const res = await driver.verifyCredentials({ fromEmail: 'newsletter@mybrand.com' });
      expect(res).toEqual({
        verified: true,
        message: 'Sender domain "mybrand.com" configured for Cloudflare Email delivery',
      });

      const failedRes = await driver.verifyCredentials({});
      expect(failedRes).toEqual({
        verified: false,
        message: 'Cloudflare Email requires an active Worker env.EMAIL binding or a verified sender domain configured with a valid From Email',
      });
    });
  });

  describe('Resend Email Driver', () => {
    it('verifies Full Access API keys via /api-keys endpoint', async () => {
      const mockFetch: typeof fetch = async (url) => {
        if (url.toString() === 'https://api.resend.com/api-keys') {
          return new Response(JSON.stringify({ data: [] }), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      };

      const driver = new ResendDriver(mockFetch);
      const res = await driver.verifyCredentials({ apiKey: 're_full_access_key' });
      expect(res).toEqual({
        verified: true,
        message: 'Resend API key (Full Access) verified successfully',
      });
    });

    it('verifies Sending Access API keys via probe fallback when /api-keys returns 403', async () => {
      const mockFetch: typeof fetch = async (url) => {
        if (url.toString() === 'https://api.resend.com/api-keys') {
          return new Response(JSON.stringify({ statusCode: 403, message: 'Restricted key', name: 'restricted_api_key' }), { status: 403 });
        }
        if (url.toString().includes('api.resend.com/emails/')) {
          return new Response(JSON.stringify({ statusCode: 404, message: 'Email not found' }), { status: 404 });
        }
        return new Response('Not found', { status: 404 });
      };

      const driver = new ResendDriver(mockFetch);
      const res = await driver.verifyCredentials({ apiKey: 're_sending_only_key' });
      expect(res).toEqual({
        verified: true,
        message: 'Resend API key (Sending Access) verified successfully',
      });
    });

    it('rejects invalid or unauthorized Resend API keys', async () => {
      const mockFetch: typeof fetch = async () => {
        return new Response(JSON.stringify({ statusCode: 401, message: 'API key is invalid' }), { status: 401 });
      };

      const driver = new ResendDriver(mockFetch);
      const res = await driver.verifyCredentials({ apiKey: 're_invalid_key' });
      expect(res).toEqual({
        verified: false,
        message: 'Invalid Resend API key (401 Unauthorized)',
      });

      const malformedRes = await driver.verifyCredentials({ apiKey: 'not_a_resend_key' });
      expect(malformedRes).toEqual({
        verified: false,
        message: 'Resend API key format invalid (must start with "re_")',
      });
    });

    it('sends batch emails via Resend Batch API endpoint', async () => {
      const fetchCalls: any[] = [];
      const mockFetch: typeof fetch = async (url, opts) => {
        fetchCalls.push({ url: url.toString(), opts });
        return new Response(JSON.stringify({ data: [{ id: 'resend_msg_1' }, { id: 'resend_msg_2' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const driver = new ResendDriver(mockFetch);
      const result = await driver.sendBatch(samplePayload, { apiKey: 're_valid_api_key_123' });

      expect(result.success).toBe(true);
      expect(result.deliveredCount).toBe(2);
      expect(result.failedCount).toBe(0);
      expect(fetchCalls[0]?.url).toBe('https://api.resend.com/emails/batch');
    });

    it('sends a quoted RFC 5322 From header so display names with commas stay one mailbox', async () => {
      const fetchCalls: Array<{ body: string }> = [];
      const mockFetch: typeof fetch = async (_url, opts) => {
        fetchCalls.push({ body: String(opts?.body) });
        return new Response(JSON.stringify({ data: [{ id: 'resend_msg' }] }), { status: 200 });
      };

      const driver = new ResendDriver(mockFetch);
      await driver.sendBatch(
        {
          ...samplePayload,
          fromName: 'Support, "Team" <ops>',
          recipients: [{ email: 'alice@example.com' }],
        },
        { apiKey: 're_valid_api_key_123' }
      );

      const sentEmails = JSON.parse(fetchCalls[0]?.body ?? '[]') as Array<{ from: string; reply_to: string }>;
      expect(sentEmails[0]?.from).toBe('"Support, \\"Team\\" ops" <newsletter@mybrand.com>');
      expect(sentEmails[0]?.reply_to).toBe('contact@mybrand.com');
    });
  });

  describe('Mailchimp / Mandrill Email Driver', () => {
    it('verifies credentials via Mandrill ping endpoint', async () => {
      const mockFetch: typeof fetch = async () => {
        return new Response('"PONG"', { status: 200 });
      };

      const driver = new MailchimpDriver(mockFetch);
      const res = await driver.verifyCredentials({ apiKey: 'mandrill_valid_key' });
      expect(res).toEqual({
        verified: true,
        message: 'Mailchimp / Mandrill credentials verified successfully',
      });
    });

    it('sends emails via Mandrill API', async () => {
      const mockFetch: typeof fetch = async () => {
        return new Response(
          JSON.stringify([
            { email: 'alice@example.com', status: 'sent' },
            { email: 'bob@example.com', status: 'sent' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const driver = new MailchimpDriver(mockFetch);
      const result = await driver.sendBatch(samplePayload, { apiKey: 'mandrill_key_123' });

      expect(result.success).toBe(true);
      expect(result.deliveredCount).toBe(2);
    });

    it('sends from_email and from_name as separate Mandrill fields with Reply-To in headers', async () => {
      const requestBodies: Array<{ message: Record<string, unknown> }> = [];
      const mockFetch: typeof fetch = async (_url, opts) => {
        requestBodies.push(JSON.parse(String(opts?.body)) as { message: Record<string, unknown> });
        return new Response(JSON.stringify([{ email: 'alice@example.com', status: 'sent' }]), { status: 200 });
      };

      const driver = new MailchimpDriver(mockFetch);
      await driver.sendBatch(samplePayload, { apiKey: 'mandrill_key_123' });

      const message = requestBodies[0]?.message;
      expect(message?.from_email).toBe('newsletter@mybrand.com');
      expect(message?.from_name).toBe('MyBrand News');
      expect(message?.headers).toEqual(expect.objectContaining({ 'Reply-To': 'contact@mybrand.com' }));
    });

    it('falls back to a default from_name and strips CRLF and angle brackets from it', async () => {
      const requestBodies: Array<{ message: Record<string, unknown> }> = [];
      const mockFetch: typeof fetch = async (_url, opts) => {
        requestBodies.push(JSON.parse(String(opts?.body)) as { message: Record<string, unknown> });
        return new Response(JSON.stringify([]), { status: 200 });
      };

      const driver = new MailchimpDriver(mockFetch);
      await driver.sendBatch({ ...samplePayload, fromName: undefined }, { apiKey: 'mandrill_key_123' });
      await driver.sendBatch({ ...samplePayload, fromName: 'Evil\r\nBcc: <x@y.z>' }, { apiKey: 'mandrill_key_123' });

      expect(requestBodies[0]?.message.from_name).toBe('Nostr Newsletter');
      expect(requestBodies[1]?.message.from_name).toBe('EvilBcc: x@y.z');
    });
  });

  describe('Driver Factory', () => {
    it('instantiates the correct driver', () => {
      const cfDriver = createEmailDriver('cloudflare_email');
      expect(cfDriver.name).toBe('cloudflare_email');

      const resendDriver = createEmailDriver('resend');
      expect(resendDriver.name).toBe('resend');

      const mailchimpDriver = createEmailDriver('mailchimp');
      expect(mailchimpDriver.name).toBe('mailchimp');
    });
  });
});
