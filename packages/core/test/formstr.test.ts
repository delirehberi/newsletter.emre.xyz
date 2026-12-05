import { describe, it, expect } from 'vitest';
import type { NostrEvent } from 'nostr-tools';
import { parseFormstrTemplateEvent, parseFormstrResponseEvent } from '../src/nostr/parsers/formstr';

describe('Formstr Parser', () => {
  it('parses Kind 30168 Formstr Template event', () => {
    const templateEvent: NostrEvent = {
      id: 'template-id-1',
      pubkey: 'fa0981fa46173e271a6d680b1aede7fae12f20ea06397a181e3bb62b5410bf1c',
      kind: 30168,
      created_at: 1700000000,
      tags: [
        ['d', 'newsletter-signup'],
        ['title', 'Bitcoin Digest Sign Up'],
        ['description', 'Subscribe to our weekly curated Nostr digest'],
      ],
      content: JSON.stringify({
        title: 'Bitcoin Digest Sign Up',
        fields: [
          { id: 'email', label: 'Email Address', type: 'email', required: true },
          { id: 'name', label: 'Your Name', type: 'text', required: false },
        ],
      }),
      sig: 'sig1',
    };

    const parsed = parseFormstrTemplateEvent(templateEvent);
    expect(parsed.id).toBe('template-id-1');
    expect(parsed.identifier).toBe('newsletter-signup');
    expect(parsed.title).toBe('Bitcoin Digest Sign Up');
    expect(parsed.description).toBe('Subscribe to our weekly curated Nostr digest');
    expect(parsed.fields).toHaveLength(2);
    expect(parsed.fields[0]?.id).toBe('email');
  });

  it('parses Kind 1069 Formstr Response event and extracts email', () => {
    const responseEvent: NostrEvent = {
      id: 'response-id-1',
      pubkey: 'c2dc1dc14559feea972e5795cac8c6e908d67711baabd0efd0d1d44379d2e123',
      kind: 1069,
      created_at: 1700000100,
      tags: [
        ['p', 'fa0981fa46173e271a6d680b1aede7fae12f20ea06397a181e3bb62b5410bf1c'],
        ['e', 'template-id-1'],
        ['a', '30168:fa0981fa46173e271a6d680b1aede7fae12f20ea06397a181e3bb62b5410bf1c:newsletter-signup'],
      ],
      content: JSON.stringify({
        email: 'subscriber@example.com',
        name: 'Bob',
      }),
      sig: 'sig2',
    };

    const parsed = parseFormstrResponseEvent(responseEvent);
    expect(parsed.id).toBe('response-id-1');
    expect(parsed.recipientPubkey).toBe('fa0981fa46173e271a6d680b1aede7fae12f20ea06397a181e3bb62b5410bf1c');
    expect(parsed.templateId).toBe('template-id-1');
    expect(parsed.formIdentifier).toBe('newsletter-signup');
    expect(parsed.extractedEmail).toBe('subscriber@example.com');
    expect(parsed.isEncrypted).toBe(false);
  });

  it('detects encrypted Kind 1069 responses', () => {
    const encryptedEvent: NostrEvent = {
      id: 'response-id-2',
      pubkey: 'c2dc1dc14559feea972e5795cac8c6e908d67711baabd0efd0d1d44379d2e123',
      kind: 1069,
      created_at: 1700000200,
      tags: [
        ['p', 'fa0981fa46173e271a6d680b1aede7fae12f20ea06397a181e3bb62b5410bf1c'],
      ],
      content: 'fX78sdlkajs8d9f78sdf==?iv=1234567890abcdef',
      sig: 'sig3',
    };

    const parsed = parseFormstrResponseEvent(encryptedEvent);
    expect(parsed.isEncrypted).toBe(true);
    expect(parsed.extractedEmail).toBeUndefined();
  });
});
