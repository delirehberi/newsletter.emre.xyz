/**
 * NIP-23 Long-form Content (kind 30023)
 * Turns a synthesized newsletter issue into an unsigned, replaceable long-form article event.
 * Pure and runtime-agnostic: usable from Cloudflare Workers and browsers.
 */

import { z } from 'zod';
import { SignedNostrEventSchema, type NewsletterContent } from '../ai/schemas';
import { addressToNaddr } from './nip19';

export const LONG_FORM_KIND = 30023;

const MAX_TOPIC_TAGS = 8;
const MAX_TOPIC_LENGTH = 40;
const MAX_SUMMARY_CHARS = 280;
const IDENTIFIER_PREFIX = 'newsletter-';
const IDENTIFIER_UNSAFE_CHARS = /[^a-zA-Z0-9_-]/g;
const DEFAULT_TOPIC = 'newsletter';

export interface Nip23UnsignedEvent {
  kind: typeof LONG_FORM_KIND;
  created_at: number;
  tags: string[][];
  content: string;
}

export interface Nip23NewsletterInput {
  /** Newsletter record id; drives the `d` tag so re-publishing replaces the same article. */
  newsletterId: string;
  title: string;
  subtitle?: string | null;
  content: NewsletterContent;
  /** Unix seconds the issue was first published. Kept stable across re-publishes. */
  publishedAt: number;
  /** Unix seconds this event is created at. Defaults to now. */
  createdAt?: number;
  /** Public web URL of the issue, emitted as a canonical `r` tag when it is http(s). */
  canonicalUrl?: string | null;
}

/** Deterministic `d` identifier: the same newsletter always maps to the same replaceable event. */
export function buildLongFormIdentifier(newsletterId: string): string {
  const safeId = newsletterId.replace(IDENTIFIER_UNSAFE_CHARS, '');
  if (!safeId) {
    throw new Error('Newsletter id is required to derive a NIP-23 identifier');
  }
  return `${IDENTIFIER_PREFIX}${safeId}`;
}

function isHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

function link(label: string, url: string | undefined): string {
  return isHttpUrl(url) ? `[${label}](${url})` : label;
}

function section(heading: string, lines: string[]): string[] {
  return lines.length > 0 ? [`## ${heading}`, '', ...lines, ''] : [];
}

/** Renders structured newsletter content as NIP-23 Markdown. */
export function newsletterContentToMarkdown(content: NewsletterContent): string {
  const lines: string[] = [];

  if (content.editorialIntro) lines.push(content.editorialIntro, '');

  const articles = content.featuredArticles.flatMap((article) => {
    const block = [`### ${link(article.title, article.url)}`, ''];
    if (isHttpUrl(article.imageUrl)) block.push(`![${article.title}](${article.imageUrl})`, '');
    if (article.summary) block.push(article.summary, '');
    for (const takeaway of article.keyTakeaways) block.push(`- ${takeaway}`);
    if (article.keyTakeaways.length > 0) block.push('');
    return block;
  });
  lines.push(...section('Featured', articles));

  const quickTakes = content.quickTakes.map((take) => {
    const author = take.authorName ? ` — ${take.authorName}` : '';
    return `- **${take.category}:** ${link(take.summary, take.url)}${author}`;
  });
  lines.push(...section('Quick Takes', quickTakes));

  const highlights = content.highlights.flatMap((highlight) => {
    const source = highlight.sourceTitle ?? highlight.author;
    const attribution = source ? `\n> — ${link(source, highlight.sourceUrl)}` : '';
    return [`> ${highlight.quote.replace(/\n/g, '\n> ')}${attribution}`, ''];
  });
  lines.push(...section('Highlights', highlights));

  const reading = content.readingList.map((item) => {
    const detail = item.summary ? `: ${item.summary}` : '';
    return `- ${link(item.title, item.url)}${detail}`;
  });
  lines.push(...section('Reading List', reading));

  const events = content.upcomingEvents.map((event) => {
    const when = [event.date, event.location].filter(Boolean).join(' · ');
    return `- ${link(event.title, event.url)}${when ? ` (${when})` : ''}`;
  });
  lines.push(...section('Upcoming Events', events));

  const releases = content.codeReleases.map((release) => `- ${release.repoName}: ${release.description}`);
  lines.push(...section('Code Releases', releases));

  const media = content.mediaHighlights.map((item) =>
    `- ${link(item.title, item.noteUrl ?? item.url ?? item.mediaUrl)}${item.description ? `: ${item.description}` : ''}`
  );
  lines.push(...section('Media', media));

  if (content.closingThought) lines.push(content.closingThought, '');

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function collectTopics(content: NewsletterContent): string[] {
  const topics = new Set<string>([DEFAULT_TOPIC]);
  for (const take of content.quickTakes) {
    const topic = take.category.trim().toLowerCase().slice(0, MAX_TOPIC_LENGTH);
    if (topic) topics.add(topic);
    if (topics.size >= MAX_TOPIC_TAGS) break;
  }
  return [...topics];
}

function deriveSummary(input: Nip23NewsletterInput): string {
  const source = input.subtitle?.trim() || input.content.editorialIntro;
  const flattened = source.replace(/\s+/g, ' ').trim();
  return flattened.length > MAX_SUMMARY_CHARS ? `${flattened.slice(0, MAX_SUMMARY_CHARS - 1)}…` : flattened;
}

/** Builds the unsigned kind-30023 event for a newsletter issue. Signing is left to the creator's signer. */
export function buildLongFormEvent(input: Nip23NewsletterInput): Nip23UnsignedEvent {
  const title = input.title.trim();
  if (!title) throw new Error('Newsletter title is required for a NIP-23 article');
  const markdown = newsletterContentToMarkdown(input.content);
  if (!markdown) throw new Error('Newsletter has no content to publish as a NIP-23 article');

  const tags: string[][] = [
    ['d', buildLongFormIdentifier(input.newsletterId)],
    ['title', title],
    ['published_at', String(input.publishedAt)],
  ];

  const summary = deriveSummary(input);
  if (summary) tags.push(['summary', summary]);

  const image = input.content.featuredArticles.map((article) => article.imageUrl).find(isHttpUrl);
  if (image) tags.push(['image', image]);

  for (const topic of collectTopics(input.content)) tags.push(['t', topic]);

  if (isHttpUrl(input.canonicalUrl ?? undefined)) tags.push(['r', input.canonicalUrl as string]);

  return {
    kind: LONG_FORM_KIND,
    created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
    tags,
    content: markdown,
  };
}

/** Returns the first value of a tag, or undefined. */
export function getEventTag(tags: string[][], name: string): string | undefined {
  return tags.find((tag) => tag[0] === name)?.[1];
}

/** NIP-19 `naddr` pointing at a published long-form article. */
export function longFormNaddr(pubkey: string, identifier: string, relays: string[] = []): string {
  return addressToNaddr(LONG_FORM_KIND, pubkey, identifier, relays);
}

const MAX_PUBLISH_RELAYS = 20;
const MAX_RELAY_URL_LENGTH = 512;

/** Body of `POST /api/newsletters/:id/nostr-publish`: the creator-signed article and where it was published. */
export const NostrPublishRequestSchema = z
  .object({
    event: SignedNostrEventSchema,
    relays: z.array(z.string().max(MAX_RELAY_URL_LENGTH)).max(MAX_PUBLISH_RELAYS),
  })
  .strict();
