/**
 * Terminal Signal Email Template (Hallmark Atmospheric Sovereign)
 *
 * Dark mode terminal aesthetic with monospace typography, phosphor green accents,
 * cyber cyan links, telemetry prompts, and sovereign cryptographic branding.
 */

import type { TemplateDefinition, NewsletterRenderContext } from '../types';
import { fillHtmlTemplate } from '../compiler/filler';
import { terminalSignalHtmlLayout } from './layouts';

export const terminalSignalCss = `
  /* Typography & Theme */
  body { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #e2e8f0; background-color: #090d16; }
  h1, h2, h3, h4 { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #f8fafc; }
  p, div, td { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 13px; line-height: 1.6; color: #94a3b8; }
  a { color: #38bdf8; text-decoration: none; }
  .editorial-intro { font-size: 13px; line-height: 1.6; color: #cbd5e1; margin-bottom: 20px; }
  .closing-thought { font-size: 13px; line-height: 1.6; color: #cbd5e1; padding: 16px 0; border-top: 1px solid #1e293b; }
  @media (max-width: 600px) {
    .container-table { width: 100% !important; }
    h1 { font-size: 22px !important; }
    h2 { font-size: 17px !important; }
    p, div, td { font-size: 12px !important; }
  }
`;

export { terminalSignalHtmlLayout };

export function renderTerminalSignal(context: NewsletterRenderContext): string {
  return fillHtmlTemplate(terminalSignalHtmlLayout, context, {
    variant: 'terminal',
    defaultAccentColor: '#10b981',
  });
}

export const TerminalSignalTemplate: TemplateDefinition = {
  meta: {
    slug: 'terminal-signal',
    name: 'Terminal Signal',
    description: 'Atmospheric dark mode terminal aesthetic with monospace typography, phosphor green accents, and telemetry prompts.',
    category: 'terminal',
    tags: ['dark-mode', 'monospace', 'cyber', 'nostr-relays', 'lightning', 'hallmark'],
  },
  htmlLayout: terminalSignalHtmlLayout,
  render: renderTerminalSignal,
  cssStyles: terminalSignalCss,
};
