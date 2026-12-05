/**
 * Primary Template Compiler & Renderer Pipeline
 *
 * Takes a template slug (or custom HTML layout) and render context,
 * orchestrates placeholder filling, performs CSS inlining, generates plaintext counterpart,
 * and returns CompiledNewsletter.
 */

import type {
  NewsletterRenderContext,
  CompiledNewsletter,
  TemplateSlug,
  TemplateDefinition,
} from './types';
import { getTemplate, listTemplates } from './templates/registry';
export { getTemplate, listTemplates };
import { inlineCss } from './compiler/inliner';
import { generatePlainText } from './compiler/text';
import { fillHtmlTemplate, type FillOptions } from './compiler/filler';
export { fillHtmlTemplate };

export interface CompileOptions {
  inlineStyles?: boolean;
}

/**
 * Compiles a newsletter edition into email-ready inlined HTML and plain text.
 */
export function compileNewsletter(
  slug: TemplateSlug | string,
  context: NewsletterRenderContext,
  options: CompileOptions = { inlineStyles: true }
): CompiledNewsletter {
  const template = getTemplate(slug);
  const rawHtml = template.render(context);

  const finalHtml = options.inlineStyles
    ? inlineCss(rawHtml, template.cssStyles)
    : rawHtml;

  const plainText = generatePlainText(context);

  return {
    html: finalHtml,
    text: plainText,
    subject: context.issueTitle,
    preheader: context.issueSubtitle || '',
  };
}

/**
 * Compiles a custom HTML layout with placeholder slots into email-ready inlined HTML and plain text.
 */
export function compileCustomHtmlTemplate(
  htmlLayout: string,
  cssStyles: string,
  context: NewsletterRenderContext,
  options: CompileOptions & FillOptions = { inlineStyles: true }
): CompiledNewsletter {
  const rawHtml = fillHtmlTemplate(htmlLayout, context, options);

  const finalHtml = options.inlineStyles
    ? inlineCss(rawHtml, cssStyles)
    : rawHtml;

  const plainText = generatePlainText(context);

  return {
    html: finalHtml,
    text: plainText,
    subject: context.issueTitle,
    preheader: context.issueSubtitle || '',
  };
}

/**
 * Convenience rendering function returning inlined HTML string.
 */
export function renderEmailTemplate(
  templateOrSlug: TemplateDefinition | TemplateSlug | string,
  context: NewsletterRenderContext
): string {
  const template =
    typeof templateOrSlug === 'string'
      ? getTemplate(templateOrSlug)
      : templateOrSlug;

  const rawHtml = template.render(context);
  return inlineCss(rawHtml, template.cssStyles);
}

/**
 * Generates an un-inlined preview HTML string suitable for browser preview iframes.
 */
export function previewNewsletter(
  slug: TemplateSlug | string,
  context: NewsletterRenderContext
): string {
  const template = getTemplate(slug);
  return template.render(context);
}
