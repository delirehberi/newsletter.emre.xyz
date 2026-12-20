import type { NewsletterItem, UserEmailProvider } from './api';

export interface CampaignItem {
  id: string;
  userId: string;
  name: string;
  newsletterId: string;
  status: 'draft' | 'scheduled' | 'dispatching' | 'completed' | 'paused' | 'failed';
  dispatchMode: 'immediate' | 'timezone_window' | 'scheduled_utc';
  targetLocalHour?: number;
  targetTimestamp?: number;
  recipientCount: number;
  sentCount: number;
  deliveredCount: number;
  bouncedCount: number;
  creditCost: number;
  createdAt: number;
  updatedAt: number;
  newsletter?: NewsletterItem;
  paidTierIds?: string[] | null;
}

export interface EstimateCampaignInput {
  newsletterId: string;
  includedTagIds?: string[];
  excludedTagIds?: string[];
  /** Omit for the regular audience. An empty array requests every paid tier. */
  paidTierIds?: string[];
  providerKeyId?: string;
  provider?: UserEmailProvider;
  fromEmail?: string;
}

export interface CreateCampaignInput extends EstimateCampaignInput {
  name: string;
  templateId?: string;
  fromName?: string;
  replyTo?: string;
  subject?: string;
  scheduledDate?: string;
  dispatchMode: CampaignItem['dispatchMode'];
  targetLocalHour?: number;
  targetTimestamp?: number;
}
