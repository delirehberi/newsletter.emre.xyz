import { describe, expect, it } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools';
import { resolveBuiltinSenderAddress } from '@nostr-newsletter/core';
import worker from '../src/index';
import { createTestEnv, createTestIdentity, signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { createSqliteTestDb, insertRow, rows, seedNewsletter, seedTemplate } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;
const PLATFORM_DOMAIN = 'mail.example.com';

function signedKind0(secretKey: Uint8Array, content: Record<string, unknown>) {
  return finalizeEvent(
    {
      kind: 0,
      created_at: 1_700_000_000,
      tags: [],
      content: JSON.stringify(content),
    },
    secretKey
  );
}

describe('Security: profile sync accepts only the signed-in creator kind 0 event', () => {
  it('Security: stores a kind 0 event signed by the authenticated user', async () => {
    const { d1, db } = createSqliteTestDb();
    const env = createTestEnv(db);
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    const event = signedKind0(secretKey, { name: 'alice', display_name: 'Alice' });

    const res = await worker.fetch(
      signedJsonRequest('/api/auth/profile/sync', 'POST', secretKey, { profileEvent: event }),
      env,
      ctx
    );

    expect(res.status).toBe(200);
    const stored = rows<{ pubkey: string; name: string; display_name: string }>(
      d1,
      'SELECT pubkey, name, display_name FROM nostr_profiles'
    );
    expect(stored).toEqual([{ pubkey, name: 'alice', display_name: 'Alice' }]);
  });

  it('Security: rejects an unsigned or foreign profile event and stores nothing', async () => {
    const { d1, db } = createSqliteTestDb();
    const env = createTestEnv(db);
    const secretKey = generateSecretKey();
    const foreign = signedKind0(generateSecretKey(), { name: 'alice' });
    const unsigned = {
      kind: 0,
      created_at: 1_700_000_000,
      tags: [],
      content: JSON.stringify({ name: 'support' }),
      pubkey: getPublicKey(secretKey),
      id: 'ab'.repeat(32),
      sig: 'cd'.repeat(64),
    };

    for (const profileEvent of [foreign, unsigned]) {
      const res = await worker.fetch(
        signedJsonRequest('/api/auth/profile/sync', 'POST', secretKey, { profileEvent }),
        env,
        ctx
      );
      expect(res.status).toBe(400);
      const json = (await res.json()) as { success: boolean };
      expect(json.success).toBe(false);
    }

    expect(rows(d1, 'SELECT id FROM nostr_profiles')).toHaveLength(0);
  });
});

describe('Security: platform sender cannot be borrowed with a provider key', () => {
  it('Security: campaign creation rejects a reserved platform sender and another creator npub sender', async () => {
    const h = createRouteHarness({ balanceCredits: 1000, env: { PLATFORM_EMAIL_DOMAIN: PLATFORM_DOMAIN } });
    seedNewsletter(h.d1, h.userId);
    seedTemplate(h.d1);
    insertRow(h.d1, 'provider_keys', {
      id: 'key_1',
      user_id: h.userId,
      provider: 'resend',
      from_email: 'news@creator.example',
      encrypted_config: 'ciphertext',
      iv: 'iv',
      auth_tag: 'tag',
      is_default: 1,
      verified: 1,
      created_at: 1700000000,
      updated_at: 1700000000,
    });

    const reserved = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', h.secretKey, {
        newsletterId: 'nl_1',
        name: 'Reserved',
        providerKeyId: 'key_1',
        fromEmail: `no-reply@support.${PLATFORM_DOMAIN}`,
      }),
      h.env,
      ctx
    );
    expect(reserved.status).toBe(400);
    expect(((await reserved.json()) as { error: string }).error).toMatch(/reserved/i);

    const victim = createTestIdentity('user_victim');
    const victimFrom = resolveBuiltinSenderAddress({
      npub: victim.user.npub,
      pubkey: victim.pubkey,
      platformDomain: PLATFORM_DOMAIN,
    });
    const stolen = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', h.secretKey, {
        newsletterId: 'nl_1',
        name: 'Stolen',
        providerKeyId: 'key_1',
        fromEmail: victimFrom,
      }),
      h.env,
      ctx
    );
    expect(stolen.status).toBe(400);
    expect(((await stolen.json()) as { error: string }).error).toMatch(/does not belong/i);
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(0);
  });
});
