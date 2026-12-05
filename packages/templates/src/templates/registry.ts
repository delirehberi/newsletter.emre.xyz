/**
 * Template Registry
 * Central catalog for all registered Hallmark email templates.
 */

import type { TemplateDefinition, TemplateMetadata, TemplateSlug } from '../types';
import { AtelierMagazineTemplate } from './atelier-magazine';
import { TerminalSignalTemplate } from './terminal-signal';
import { BentoWorkbenchTemplate } from './bento-workbench';
import { RisoIndieTemplate } from './riso-indie';

export const TEMPLATES: Record<TemplateSlug, TemplateDefinition> = {
  'atelier-magazine': AtelierMagazineTemplate,
  'terminal-signal': TerminalSignalTemplate,
  'bento-workbench': BentoWorkbenchTemplate,
  'riso-indie': RisoIndieTemplate,
};

/**
 * Retrieves a template definition by slug, defaulting to 'atelier-magazine'.
 */
export function getTemplate(slug: string | TemplateSlug = 'atelier-magazine'): TemplateDefinition {
  const match = TEMPLATES[slug as TemplateSlug];
  return match || AtelierMagazineTemplate;
}

/**
 * Returns metadata list for all registered templates.
 */
export function listTemplates(): TemplateMetadata[] {
  return Object.values(TEMPLATES).map((t) => t.meta);
}
