import type { NewsletterContent } from '@nostr-newsletter/templates';

/** Parses a stored `structuredContent` JSON string; `null` means fall back to the saved HTML. */
export function parseStructuredContent(raw: string | null | undefined): NewsletterContent | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as NewsletterContent;
  } catch {
    // Malformed stored JSON: fall back to the saved HTML.
    return null;
  }
}
