/**
 * Formstr (NIP-101) Event Parsers
 * Parses Form Template (Kind 30168) and Form Response (Kind 1069) events.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub } from '../nip19';
import { isValidEmailAddress } from '../../email/validation';

export interface ParsedFormstrTemplate {
  id: string;
  pubkey: string;
  npub: string;
  identifier: string;
  title: string;
  description?: string;
  fields: Array<{
    id?: string;
    label?: string;
    type?: string;
    required?: boolean;
  }>;
  createdAt: number;
}

export interface ParsedFormstrResponse {
  id: string;
  pubkey: string;
  npub: string;
  recipientPubkey?: string;
  templateId?: string;
  templateCoordinate?: string;
  formIdentifier?: string;
  submittedAt: number;
  rawContent: string;
  isEncrypted: boolean;
  extractedEmail?: string;
  answers: Record<string, any>;
}

/**
 * Parses Kind 30168 Formstr Form Template event.
 */
export function parseFormstrTemplateEvent(event: NostrEvent): ParsedFormstrTemplate {
  if (event.kind !== 30168) {
    throw new Error(`Expected Kind 30168 Form Template event, got Kind ${event.kind}`);
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;
  let identifier = '';
  let title = 'Untitled Form';
  let description: string | undefined;

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'd') {
      identifier = val;
    } else if (name === 'title' || name === 'name') {
      title = val.trim();
    } else if (name === 'description') {
      description = val.trim();
    }
  }

  let fields: any[] = [];
  try {
    if (event.content && event.content.trim()) {
      const parsed = JSON.parse(event.content);
      if (Array.isArray(parsed.fields)) {
        fields = parsed.fields;
      } else if (Array.isArray(parsed.schema)) {
        fields = parsed.schema;
      }
      if (parsed.title && title === 'Untitled Form') {
        title = parsed.title;
      }
      if (parsed.description && !description) {
        description = parsed.description;
      }
    }
  } catch {
    // Content might not be JSON; proceed with tag metadata
  }

  return {
    id: event.id,
    pubkey: event.pubkey,
    npub,
    identifier,
    title,
    description,
    fields,
    createdAt: event.created_at,
  };
}

/**
 * Parses Kind 1069 Formstr Form Response event.
 */
export function parseFormstrResponseEvent(event: NostrEvent): ParsedFormstrResponse {
  if (event.kind !== 1069) {
    throw new Error(`Expected Kind 1069 Form Response event, got Kind ${event.kind}`);
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;
  let recipientPubkey: string | undefined;
  let templateId: string | undefined;
  let templateCoordinate: string | undefined;
  let formIdentifier: string | undefined;

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'p') {
      recipientPubkey = val;
    } else if (name === 'e') {
      templateId = val;
    } else if (name === 'a') {
      templateCoordinate = val;
      const parts = val.split(':');
      if (parts.length >= 3) {
        formIdentifier = parts.slice(2).join(':');
      }
    } else if (name === 'd') {
      formIdentifier = val;
    }
  }

  // Detect encryption (NIP-04 ?iv= or NIP-44 base64)
  const isEncrypted =
    event.content.includes('?iv=') ||
    (!event.content.trim().startsWith('{') &&
      !event.content.trim().startsWith('[') &&
      event.content.length > 32);

  let answers: Record<string, any> = {};
  let extractedEmail: string | undefined;

  if (!isEncrypted) {
    try {
      const parsed = JSON.parse(event.content);
      if (typeof parsed === 'object' && parsed !== null) {
        answers = parsed;
        // Search for email in answers object
        for (const [k, v] of Object.entries(parsed)) {
          const keyLower = k.toLowerCase();
          if (
            (keyLower.includes('email') || keyLower === 'mail') &&
            typeof v === 'string' &&
            isValidEmailAddress(v)
          ) {
            extractedEmail = v.trim().toLowerCase();
            break;
          }
          if (typeof v === 'string' && isValidEmailAddress(v)) {
            extractedEmail = v.trim().toLowerCase();
          }
        }
      }
    } catch {
      // Content is not JSON; search raw text for an email pattern
      const words = event.content.split(/\s+/);
      for (const w of words) {
        if (isValidEmailAddress(w)) {
          extractedEmail = w.trim().toLowerCase();
          break;
        }
      }
    }
  }

  return {
    id: event.id,
    pubkey: event.pubkey,
    npub,
    recipientPubkey,
    templateId,
    templateCoordinate,
    formIdentifier,
    submittedAt: event.created_at,
    rawContent: event.content,
    isEncrypted,
    extractedEmail,
    answers,
  };
}
