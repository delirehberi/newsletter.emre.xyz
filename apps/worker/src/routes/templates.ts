import { Hono } from 'hono';
import { nip98AuthMiddleware, optionalAuthMiddleware } from '../middleware/auth';
import { templates, eq, and, or, isNull } from '@nostr-newsletter/db';
import {
  listTemplates,
  getTemplate,
  previewNewsletter,
  compileNewsletter,
  compileCustomHtmlTemplate,
  sanitizeEmailDocument,
  sanitizeTemplateCss,
  hasUnsubscribePlaceholder,
  type TemplateSlug,
} from '@nostr-newsletter/templates';
import type { Bindings, Variables, ApiResponse } from '../types';

type TemplateContentResult =
  | { ok: true; htmlLayout?: string; cssStyles?: string }
  | { ok: false; error: string };

/**
 * Sanitizes a user-supplied template layout and stylesheet before storage or rendering.
 * The layout must keep an unsubscribe placeholder; CSS that can run or load code is rejected.
 */
function sanitizeTemplateContent(
  htmlLayout: unknown,
  cssStyles: unknown,
  requireUnsubscribe: boolean
): TemplateContentResult {
  const result: { ok: true; htmlLayout?: string; cssStyles?: string } = { ok: true };

  if (htmlLayout !== undefined) {
    if (typeof htmlLayout !== 'string') return { ok: false, error: 'htmlLayout must be a string' };
    result.htmlLayout = sanitizeEmailDocument(htmlLayout);
    if (requireUnsubscribe && !hasUnsubscribePlaceholder(result.htmlLayout)) {
      return { ok: false, error: 'The template layout must include an unsubscribe link ({{unsubscribeUrl}}).' };
    }
  }

  if (cssStyles !== undefined) {
    if (typeof cssStyles !== 'string') return { ok: false, error: 'cssStyles must be a string' };
    const css = sanitizeTemplateCss(cssStyles);
    if (css === null) {
      return {
        ok: false,
        error: 'Template CSS contains disallowed constructs (expression(), javascript:, behavior, @import or </style>).',
      };
    }
    result.cssStyles = css;
  }

  return result;
}

export const templatesRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

/**
 * GET /api/templates
 * Returns all system templates plus any user-defined custom templates.
 */
templatesRouter.get('/', optionalAuthMiddleware, async (c) => {
  const user = c.get('user');
  const db = c.get('db');

  const systemTemplates = listTemplates();

  let customTemplates: any[] = [];
  if (user) {
    customTemplates = await db.query.templates.findMany({
      where: or(eq(templates.userId, user.id), isNull(templates.userId)),
    });
  }

  return c.json<ApiResponse>({
    success: true,
    data: {
      systemTemplates,
      customTemplates,
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/templates/:id
 * Retrieves template metadata by slug or custom ID.
 */
templatesRouter.get('/:id', optionalAuthMiddleware, async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const db = c.get('db');

  // Check system templates
  try {
    const sys = getTemplate(id as TemplateSlug);
    return c.json<ApiResponse>({
      success: true,
      data: {
        id: sys.meta.slug,
        slug: sys.meta.slug,
        name: sys.meta.name,
        description: sys.meta.description,
        isSystem: true,
        htmlLayout: sys.htmlLayout,
        cssStyles: sys.cssStyles,
      },
      timestamp: Date.now(),
    });
  } catch {
    // Look up custom template in DB
    if (user) {
      const custom = await db.query.templates.findFirst({
        where: and(eq(templates.id, id), eq(templates.userId, user.id)),
      });
      if (custom) {
        return c.json<ApiResponse>({
          success: true,
          data: custom,
          timestamp: Date.now(),
        });
      }
    }

    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Template not found',
        timestamp: Date.now(),
      },
      404
    );
  }
});

/**
 * POST /api/templates/preview
 * Generates live preview HTML for client design preview.
 */
templatesRouter.post('/preview', optionalAuthMiddleware, async (c) => {
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    slug?: string;
    context?: any;
    htmlLayout?: string;
    cssStyles?: string;
    inlineStyles?: boolean;
  };

  const slug = body.slug || 'atelier-magazine';
  const defaultContext = {
    creatorName: 'Emre Yılmaz',
    creatorNpub: 'npub1delirehberi00000000000000000000000000000000000000000000000000',
    lightningAddress: 'delirehberi@emre.xyz',
    editionNumber: 1,
    dateFormatted: new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
    issueTitle: 'The Sovereign Newsletter Edition #1',
    issueSubtitle: 'Curated decentralized updates, insights, and community highlights',
    content: {
      issueTitle: 'The Sovereign Newsletter Edition #1',
      issueSubtitle: 'Curated decentralized updates',
      editorialIntro: 'Welcome to this week’s curated edition of decentralized insights, long-form articles, and media highlights.',
      featuredArticles: [
        {
          id: 'art_1',
          title: 'Decentralized Publishing with Nostr',
          summary: 'How cryptographic keys replace platform accounts and establish sovereign creator networks.',
          keyTakeaways: ['Sovereign identity via cryptographic keypairs', 'Relay redundancy ensures censorship resistance'],
          readTimeMinutes: 3,
          url: 'https://njump.me',
        },
      ],
      quickTakes: [
        {
          id: 'qt_1',
          category: 'Nostr',
          summary: 'NIP-07 extension signing standardizes frictionless browser authentication without email magic links.',
        },
      ],
      mediaHighlights: [],
      topSupporters: [
        {
          pubkey: '0000000000000000000000000000000000000000000000000000000000000000',
          npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
          name: 'Satoshi',
          totalSats: 21000,
        },
      ],
      closingThought: 'Thank you for reading! Zap this edition if you enjoyed the read.',
    },
    unsubscribeUrl: '#',
    currentYear: new Date().getFullYear(),
  };

  const context = { ...defaultContext, ...(body.context || {}) };

  try {
    let compiled;
    if (body.htmlLayout) {
      const content = sanitizeTemplateContent(body.htmlLayout, body.cssStyles || '', false);
      if (!content.ok) {
        return c.json<ApiResponse>({ success: false, error: content.error, timestamp: Date.now() }, 400);
      }
      compiled = compileCustomHtmlTemplate(
        content.htmlLayout!,
        content.cssStyles || '',
        context,
        { inlineStyles: body.inlineStyles !== false }
      );
    } else {
      compiled = body.inlineStyles !== false
        ? compileNewsletter(slug, context)
        : { html: previewNewsletter(slug, context), text: '', subject: context.issueTitle, preheader: '' };
    }

    return c.json<ApiResponse>({
      success: true,
      data: compiled,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error(`[Templates /preview] requestId=${c.get('requestId')} failed:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Preview compilation failed',
        timestamp: Date.now(),
      },
      400
    );
  }
});

// Custom template management requires authentication
templatesRouter.post('/', nip98AuthMiddleware, async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    name?: string;
    slug?: string;
    description?: string;
    htmlLayout?: string;
    cssStyles?: string;
  };

  if (!body.name || !body.htmlLayout || !body.cssStyles) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Missing required fields: name, htmlLayout, cssStyles',
        timestamp: Date.now(),
      },
      400
    );
  }

  const content = sanitizeTemplateContent(body.htmlLayout, body.cssStyles, true);
  if (!content.ok) {
    return c.json<ApiResponse>({ success: false, error: content.error, timestamp: Date.now() }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const newTemplate = {
    id: crypto.randomUUID(),
    userId: user.id,
    slug: body.slug || `custom-${Date.now()}`,
    name: body.name,
    description: body.description || null,
    isSystem: false,
    htmlLayout: content.htmlLayout!,
    cssStyles: content.cssStyles!,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(templates).values(newTemplate);

  return c.json<ApiResponse>({
    success: true,
    data: newTemplate,
    timestamp: Date.now(),
  });
});

templatesRouter.put('/:id', nip98AuthMiddleware, async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    name?: string;
    description?: string;
    htmlLayout?: string;
    cssStyles?: string;
  };
  const now = Math.floor(Date.now() / 1000);

  const existing = await db.query.templates.findFirst({
    where: and(eq(templates.id, id), eq(templates.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Custom template not found or unauthorized',
        timestamp: Date.now(),
      },
      404
    );
  }

  const updates: Partial<typeof existing> = {
    updatedAt: now,
  };

  if (body.name) updates.name = body.name;
  if (body.description !== undefined) updates.description = body.description;
  const content = sanitizeTemplateContent(body.htmlLayout || undefined, body.cssStyles || undefined, true);
  if (!content.ok) {
    return c.json<ApiResponse>({ success: false, error: content.error, timestamp: Date.now() }, 400);
  }
  if (content.htmlLayout) updates.htmlLayout = content.htmlLayout;
  if (content.cssStyles) updates.cssStyles = content.cssStyles;

  await db.update(templates).set(updates).where(eq(templates.id, id));

  const updated = await db.query.templates.findFirst({
    where: eq(templates.id, id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: updated,
    timestamp: Date.now(),
  });
});

templatesRouter.delete('/:id', nip98AuthMiddleware, async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.templates.findFirst({
    where: and(eq(templates.id, id), eq(templates.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Custom template not found or unauthorized',
        timestamp: Date.now(),
      },
      404
    );
  }

  await db.delete(templates).where(eq(templates.id, id));

  return c.json<ApiResponse>({
    success: true,
    message: 'Template deleted successfully',
    timestamp: Date.now(),
  });
});
