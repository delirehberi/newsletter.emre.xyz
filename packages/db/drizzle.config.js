import { defineConfig } from 'drizzle-kit';
export default defineConfig({
    schema: './src/schema/index.ts',
    out: './src/migrations',
    dialect: 'sqlite',
    driver: 'd1-http',
    dbCredentials: {
        accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? 'local',
        databaseId: process.env.CLOUDFLARE_DATABASE_ID ?? 'nostr-newsletter-d1',
        token: process.env.CLOUDFLARE_D1_TOKEN ?? 'local-token',
    },
    verbose: true,
    strict: true,
});
//# sourceMappingURL=drizzle.config.js.map