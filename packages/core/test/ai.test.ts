import { describe, it, expect } from 'vitest';
import { GEMINI_MODELS, getModelConfig, validateModelAccess } from '../src/ai/models';
import { NewsletterContentSchema } from '../src/ai/schemas';
import { buildSystemPrompt, buildSynthesisPrompt } from '../src/ai/prompts';
import { processNostrAuthorEvents } from '../src/nostr/ingestion';
import { cleanJsonOutput } from '../src/ai/synthesizer';

describe('AI Synthesis Engine', () => {
  describe('Model Router & Tiers', () => {
    it('defines 3 Free models and 2 Premium models', () => {
      expect(GEMINI_MODELS['gemini-3.8-flash'].tier).toBe('free');
      expect(GEMINI_MODELS['gemini-3.7-flash'].tier).toBe('free');
      expect(GEMINI_MODELS['gemini-3.5-flash-lite'].tier).toBe('free');
      expect(GEMINI_MODELS['gemini-3.1-pro-preview'].tier).toBe('premium');
      expect(GEMINI_MODELS['gemini-3.1-flash-lite'].tier).toBe('premium');
    });

    it('retrieves model configuration correctly', () => {
      const config = getModelConfig('gemini-3.8-flash');
      expect(config.creditCost).toBe(5);
      expect(config.maxOutputTokens).toBe(65536);

      const proConfig = getModelConfig('gemini-3.1-pro-preview');
      expect(proConfig.creditCost).toBe(15);
    });

    it('enforces tier access permissions', () => {
      expect(validateModelAccess('gemini-3.8-flash', false)).toBe(true);
      expect(validateModelAccess('gemini-3.1-pro-preview', false)).toBe(false);
      expect(validateModelAccess('gemini-3.1-pro-preview', true)).toBe(true);
    });
  });

  describe('Prompt Builders', () => {
    it('generates multilingual system prompt with tone instructions', () => {
      const systemPrompt = buildSystemPrompt({
        targetLanguage: 'Turkish',
        tone: 'editorial',
        creatorBio: 'Bitcoin and cryptography researcher.',
      });

      expect(systemPrompt).toContain('TARGET LANGUAGE & FULL TRANSLATION MANDATE: Write the ENTIRE output strictly in Turkish');
      expect(systemPrompt).toContain('Deep, thoughtful, essay-like tone');
      expect(systemPrompt).toContain('Bitcoin and cryptography researcher.');
    });

    it('generates synthesis prompt with author activity and link providers', () => {
      const pubkey = '1111111111111111111111111111111111111111111111111111111111111111';
      const activity = processNostrAuthorEvents(pubkey, [
        {
          id: 'note_1',
          pubkey,
          created_at: 1700000000,
          kind: 1,
          tags: [],
          content: 'Excited about decentralized protocols!',
          sig: 's',
        },
      ]);

      const userPrompt = buildSynthesisPrompt(activity, {
        targetLanguage: 'es',
        linkProvider: 'jemre',
        customInstructions: 'Emphasize sovereign identity',
      });
      expect(userPrompt).toContain('SHORT NOTES & POSTS (1)');
      expect(userPrompt).toContain('Excited about decentralized protocols!');
      expect(userPrompt).toContain('Spanish');
      expect(userPrompt).toContain('https://j.emre.xyz/');
      expect(userPrompt).toContain('Emphasize sovereign identity');
    });
  });

  describe('Newsletter Schema Validation', () => {
    it('validates compliant structured newsletter JSON', () => {
      const mockNewsletter = {
        issueTitle: 'The Sovereign Creator #42',
        issueSubtitle: 'Decentralized media, Bitcoin lightning adoption, and week in review',
        editorialIntro: 'Welcome to this week’s dispatch where we explore the evolving frontier of open media.',
        featuredArticles: [
          {
            id: 'art_1',
            title: 'Why Open Protocols Win',
            summary: 'An exploration of permissionless publishing infrastructure.',
            keyTakeaways: ['No walled gardens', 'Direct audience monetization'],
            readTimeMinutes: 4,
          },
        ],
        quickTakes: [
          {
            id: 'qt_1',
            category: 'Tech',
            summary: 'NIP-47 adoption is accelerating across mobile clients.',
          },
        ],
        mediaHighlights: [
          {
            id: 'med_1',
            title: 'Podcast Episode 12',
            description: 'Discussion on lightning zaps',
            mediaUrl: 'https://media.nostr.com/audio.mp3',
            type: 'audio',
          },
        ],
        topSupporters: [
          {
            pubkey: '2222222222222222222222222222222222222222222222222222222222222222',
            npub: 'npub1qqqq...',
            name: 'Bob',
            totalSats: 5000,
            comment: 'Great work!',
          },
        ],
        closingThought: 'Stay sovereign and keep building.',
      };

      const result = NewsletterContentSchema.safeParse(mockNewsletter);
      expect(result.success).toBe(true);
    });

    it('gracefully handles and transforms null and missing optional fields', () => {
      const looselyTypedNewsletter = {
        issueTitle: 'Loose Format Newsletter',
        issueSubtitle: null,
        editorialIntro: 'An intro with null subfields.',
        featuredArticles: [
          {
            id: null,
            title: 'Article with nulls',
            summary: 'Summary here',
            keyTakeaways: null,
            readTimeMinutes: '5', // string coerced to number
            url: null,
            imageUrl: null,
          },
        ],
        quickTakes: [
          {
            id: null,
            category: null,
            summary: 'Take without author',
            originalNoteId: null,
            authorName: null, // should transform to undefined (omitted)
          },
        ],
        mediaHighlights: [
          {
            id: null,
            title: null,
            description: null,
            mediaUrl: 'https://example.com/video',
            thumbnailUrl: null,
            type: 'unknown_type', // defaults to 'video'
            duration: null,
          },
        ],
        topSupporters: [
          {
            pubkey: null,
            npub: null,
            name: null,
            totalSats: '2100', // string coerced to number
            comment: null,
          },
        ],
        closingThought: null,
      };

      const result = NewsletterContentSchema.safeParse(looselyTypedNewsletter);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.featuredArticles[0].readTimeMinutes).toBe(5);
        expect(result.data.featuredArticles[0].keyTakeaways).toEqual([]);
        expect(result.data.featuredArticles[0].url).toBeUndefined();
        expect(result.data.quickTakes[0].authorName).toBeUndefined();
        expect(result.data.mediaHighlights[0].type).toBe('video');
        expect(result.data.topSupporters[0].totalSats).toBe(2100);
      }
    });

    it('handles omitted section arrays by defaulting to empty arrays', () => {
      const minimalNewsletter = {
        issueTitle: 'Minimal Issue',
        editorialIntro: 'Just an editorial intro.',
      };

      const result = NewsletterContentSchema.safeParse(minimalNewsletter);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.featuredArticles).toEqual([]);
        expect(result.data.quickTakes).toEqual([]);
        expect(result.data.mediaHighlights).toEqual([]);
        expect(result.data.topSupporters).toEqual([]);
      }
    });
  });

  describe('cleanJsonOutput utility', () => {
    it('strips markdown json fences', () => {
      const raw = '```json\n{"issueTitle": "Test Title"}\n```';
      const cleaned = cleanJsonOutput(raw);
      expect(cleaned).toBe('{"issueTitle": "Test Title"}');
    });

    it('strips commentary and trailing commas', () => {
      const raw = 'Here is your newsletter:\n```json\n{\n  "issueTitle": "Test",\n  "quickTakes": [],\n}\n```\nHope you like it!';
      const cleaned = cleanJsonOutput(raw);
      expect(JSON.parse(cleaned)).toEqual({
        issueTitle: 'Test',
        quickTakes: [],
      });
    });
  });
});
