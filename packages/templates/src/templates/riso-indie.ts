/**
 * Riso Indie Email Template (Hallmark Playful Tactile Print Zine)
 *
 * Tactile risograph cream paper, electric cobalt & vermilion coral accents,
 * dashed retro borders, playful badge stamps, and energetic community feel.
 */

import type { TemplateDefinition, NewsletterRenderContext } from '../types';
import { fillHtmlTemplate } from '../compiler/filler';
import { risoIndieHtmlLayout } from './layouts';

export const risoIndieCss = `
  /* Typography & Theme */
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e1b4b; background-color: #fffdf5; }
  h1, h2, h3, h4 { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e1b4b; }
  p, div, td { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.65; color: #334155; }
  a { color: #2563eb; text-decoration: underline; font-weight: 700; }
  @media (max-width: 600px) {
    .container-table { width: 100% !important; }
    h1 { font-size: 24px !important; }
    h2 { font-size: 18px !important; }
  }
`;

export { risoIndieHtmlLayout };

export function renderRisoIndie(context: NewsletterRenderContext): string {
  return fillHtmlTemplate(risoIndieHtmlLayout, context, {
    variant: 'riso',
    defaultAccentColor: '#2563eb',
  });
}

export const RisoIndieTemplate: TemplateDefinition = {
  meta: {
    slug: 'riso-indie',
    name: 'Riso Indie Zine',
    description: 'Playful tactile print zine layout with warm cream canvas, dashed retro borders, and electric cobalt & coral tones.',
    category: 'indie',
    tags: ['zine', 'tactile', 'playful', 'indie-creator', 'retro', 'hallmark'],
  },
  htmlLayout: risoIndieHtmlLayout,
  render: renderRisoIndie,
  cssStyles: risoIndieCss,
};
