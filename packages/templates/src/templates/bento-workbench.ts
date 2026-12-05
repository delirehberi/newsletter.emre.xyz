/**
 * Bento Workbench Email Template (Hallmark Modern-Minimal Modular Digest)
 *
 * Modular card layouts, clean system sans-serif typography, crisp slate backgrounds,
 * modern indigo accents, and high information density.
 */

import type { TemplateDefinition, NewsletterRenderContext } from '../types';
import { fillHtmlTemplate } from '../compiler/filler';
import { bentoWorkbenchHtmlLayout } from './layouts';

export const bentoWorkbenchCss = `
  /* Typography & Theme */
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; background-color: #f8fafc; }
  h1, h2, h3, h4 { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; }
  p, div, td { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.6; color: #334155; }
  a { color: #6366f1; text-decoration: none; font-weight: 500; }
  @media (max-width: 600px) {
    .container-table { width: 100% !important; }
    h1 { font-size: 24px !important; }
    h2 { font-size: 18px !important; }
  }
`;

export { bentoWorkbenchHtmlLayout };

export function renderBentoWorkbench(context: NewsletterRenderContext): string {
  return fillHtmlTemplate(bentoWorkbenchHtmlLayout, context, {
    variant: 'bento',
    defaultAccentColor: '#6366f1',
  });
}

export const BentoWorkbenchTemplate: TemplateDefinition = {
  meta: {
    slug: 'bento-workbench',
    name: 'Bento Workbench',
    description: 'Modern-minimal modular bento card layout with crisp typography, pill badges, and structured radar.',
    category: 'bento',
    tags: ['modern', 'bento', 'cards', 'curated-links', 'digest', 'hallmark'],
  },
  htmlLayout: bentoWorkbenchHtmlLayout,
  render: renderBentoWorkbench,
  cssStyles: bentoWorkbenchCss,
};
