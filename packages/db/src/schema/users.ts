import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    pubkey: text('pubkey', { length: 64 }).notNull(),
    npub: text('npub').notNull(),
    role: text('role', { enum: ['creator', 'admin'] }).default('creator').notNull(),
    allowedOrigins: text('allowed_origins'), // JSON string array of authorized embedding domains e.g. ["https://myblog.com"]
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    pubkeyIdx: uniqueIndex('users_pubkey_unique_idx').on(table.pubkey),
    npubIdx: index('users_npub_idx').on(table.npub),
  })
);

export const nostrProfiles = sqliteTable(
  'nostr_profiles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    pubkey: text('pubkey', { length: 64 }).notNull(),
    name: text('name'),
    displayName: text('display_name'),
    about: text('about'),
    picture: text('picture'),
    banner: text('banner'),
    nip05: text('nip05'),
    lud16: text('lud16'),
    relays: text('relays'), // JSON array of string relay URLs
    syncedAt: integer('synced_at').notNull(),
  },
  (table) => ({
    userIdIdx: index('nostr_profiles_user_id_idx').on(table.userId),
    pubkeyIdx: index('nostr_profiles_pubkey_idx').on(table.pubkey),
  })
);

export const nwcConfigs = sqliteTable(
  'nwc_configs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    walletPubkey: text('wallet_pubkey').notNull(),
    relayUrl: text('relay_url').notNull(),
    encryptedSecret: text('encrypted_secret').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    balanceSats: integer('balance_sats').default(0).notNull(),
    maxBudgetSats: integer('max_budget_sats').default(0).notNull(),
    /** Unix seconds when the current budget window opened; 0 until the first top-up. */
    budgetWindowStart: integer('budget_window_start').default(0).notNull(),
    /** Sats reserved for top-ups in the current window, capped by `maxBudgetSats`. */
    budgetSpentSats: integer('budget_spent_sats').default(0).notNull(),
    status: text('status', { enum: ['active', 'revoked', 'error'] })
      .default('active')
      .notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdUniqueIdx: uniqueIndex('nwc_configs_user_id_unique_idx').on(table.userId),
  })
);

export const providerKeys = sqliteTable(
  'provider_keys',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', {
      enum: ['cloudflare_email', 'resend', 'mailchimp', 'custom'],
    }).notNull(),
    fromEmail: text('from_email'),
    fromName: text('from_name'),
    replyTo: text('reply_to'),
    encryptedConfig: text('encrypted_config').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    isDefault: integer('is_default', { mode: 'boolean' }).default(false).notNull(),
    verified: integer('verified', { mode: 'boolean' }).default(false).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdIdx: index('provider_keys_user_id_idx').on(table.userId),
    userProviderIdx: index('provider_keys_user_provider_idx').on(table.userId, table.provider),
  })
);

/**
 * Bring-your-own OpenAI-compatible AI endpoint used for newsletter synthesis, one per user.
 * The API key is AES-256-GCM encrypted at rest; only the base URL and model are returned to clients.
 */
export const aiProviderConfigs = sqliteTable(
  'ai_provider_configs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    baseUrl: text('base_url').notNull(),
    model: text('model').notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdUniqueIdx: uniqueIndex('ai_provider_configs_user_id_unique_idx').on(table.userId),
  })
);
