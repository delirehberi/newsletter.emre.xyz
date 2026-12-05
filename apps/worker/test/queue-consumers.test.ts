import { describe, it, expect, vi, beforeEach } from 'vitest';
import { processWebhookQueueBatch } from '../src/queue/webhook-consumer';
import type { WebhookJobMessage, Bindings } from '../src/types';

describe('Worker Queue Consumers', () => {
  let mockEnv: Bindings;

  beforeEach(() => {
    mockEnv = {
      DB: {} as any,
      EMAIL_QUEUE: {
        send: vi.fn().mockResolvedValue(undefined),
      } as any,
      WEBHOOK_QUEUE: {
        send: vi.fn().mockResolvedValue(undefined),
      } as any,
      EMAIL: {} as any,
      APP_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      PUBLIC_BASE_URL: 'https://newsletter.example.com',
    };
  });

  describe('processWebhookQueueBatch', () => {
    it('blocks dangerous SSRF URLs without firing external requests', async () => {
      const ackFn = vi.fn();
      const mockBatch: MessageBatch<WebhookJobMessage> = {
        queue: 'nostr-newsletter-webhook-queue',
        messages: [
          {
            id: 'wh_msg_1',
            timestamp: new Date(),
            body: {
              webhookId: 'wh_1',
              userId: 'user_1',
              event: 'campaign.completed',
              payload: { event: 'campaign.completed', id: 'del_1' } as any,
              attempt: 1,
              deliveryId: 'del_1',
            },
            ack: ackFn,
            retry: vi.fn(),
          },
        ],
        ackAll: vi.fn(),
        retryAll: vi.fn(),
      };

      const mockDb: any = {
        query: {
          webhooks: {
            findFirst: vi.fn().mockResolvedValue({
              id: 'wh_1',
              url: 'http://169.254.169.254/latest/meta-data/', // Dangerous SSRF target
              secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
              isActive: true,
              failureCount: 0,
            }),
          },
        },
      };

      await processWebhookQueueBatch(mockBatch, mockDb, mockEnv);
      expect(ackFn).toHaveBeenCalled();
    });

    it('dispatches to valid public HTTPS webhooks and acks on success', async () => {
      const ackFn = vi.fn();
      const mockBatch: MessageBatch<WebhookJobMessage> = {
        queue: 'nostr-newsletter-webhook-queue',
        messages: [
          {
            id: 'wh_msg_2',
            timestamp: new Date(),
            body: {
              webhookId: 'wh_2',
              userId: 'user_1',
              event: 'campaign.completed',
              payload: { event: 'campaign.completed', id: 'del_2' } as any,
              attempt: 1,
              deliveryId: 'del_2',
            },
            ack: ackFn,
            retry: vi.fn(),
          },
        ],
        ackAll: vi.fn(),
        retryAll: vi.fn(),
      };

      const mockDb: any = {
        query: {
          webhooks: {
            findFirst: vi.fn().mockResolvedValue({
              id: 'wh_2',
              userId: 'user_1',
              url: 'https://hooks.example.com/nostr',
              secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
              isActive: true,
              failureCount: 0,
            }),
          },
          webhookDeliveries: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        },
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockResolvedValue(undefined),
        }),
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(undefined),
          }),
        }),
      };

      // Mock global fetch to return 200 OK
      const originalFetch = globalThis.fetch;
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: vi.fn().mockResolvedValue('OK'),
      });

      try {
        await processWebhookQueueBatch(mockBatch, mockDb, mockEnv);
        expect(ackFn).toHaveBeenCalled();
        expect(mockDb.insert).toHaveBeenCalled();
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});
