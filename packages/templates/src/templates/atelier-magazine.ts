/**
 * Atelier Magazine Email Template (Hallmark Editorial Luxury)
 *
 * Deep-read essay style with elegant serif typography, literary drop-caps,
 * warm ivory background, terracotta accents, and high editorial restraint.
 */

import type { TemplateDefinition, NewsletterRenderContext } from '../types';
import { fillHtmlTemplate } from '../compiler/filler';
import { atelierMagazineHtmlLayout } from './layouts';

export const atelierMagazineCss = `
  /* Typography & Theme */
  body { font-family: Georgia, 'Times New Roman', serif; color: #1c1917; background-color: #f8f6f0; }
  h1, h2, h3, h4 { font-family: Georgia, 'Times New Roman', serif; color: #1c1917; }
  p, div, td { font-family: Georgia, 'Times New Roman', serif; font-size: 16px; line-height: 1.7; color: #44403c; }
  a { color: #c2410c; text-decoration: underline; }
  .editorial-intro { font-size: 17px; line-height: 1.75; color: #1c1917; margin-bottom: 28px; }
  .closing-thought { font-style: italic; font-size: 16px; line-height: 1.7; color: #57534e; padding: 20px 0; border-top: 1px solid #e7e5e4; }
  @media (max-width: 600px) {
    .container-table { width: 100% !important; }
    h1 { font-size: 26px !important; }
    h2 { font-size: 20px !important; }
    p, div, td { font-size: 15px !important; }
  }
`;

export { atelierMagazineHtmlLayout };

export function renderAtelierMagazine(context: NewsletterRenderContext): string {
  return fillHtmlTemplate(atelierMagazineHtmlLayout, context, {
    variant: 'atelier',
    defaultAccentColor: '#c2410c',
  });
}

export const AtelierMagazineTemplate: TemplateDefinition = {
  meta: {
    slug: 'atelier-magazine',
    name: 'Atelier Magazine',
    description: 'Editorial luxury layout with warm ivory paper, literary serif typography, and terracotta accents.',
    category: 'editorial',
    tags: ['long-form', 'essay', 'serif', 'literary', 'nostr-articles', 'hallmark'],
  },
  htmlLayout: atelierMagazineHtmlLayout,
  render: renderAtelierMagazine,
  cssStyles: atelierMagazineCss,
};
