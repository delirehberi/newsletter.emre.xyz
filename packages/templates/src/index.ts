/**
 * @nostr-newsletter/templates
 * Production-Grade Responsive Email Templates and Inlining Compiler (Hallmark System)
 */

// Types & Interfaces
export * from './types';

// Compiler & Sanitization Utilities
export * from './compiler/sanitizer';
export * from './compiler/document-sanitizer';
export * from './compiler/inliner';
export * from './compiler/text';
export * from './compiler/filler';
export * from './compiler/edition';
export * from './compiler/i18n';

// Modular Email Components
export * from './components/layout';
export * from './components/header';
export * from './components/article';
export * from './components/quick-takes';
export * from './components/highlights';
export * from './components/curated-feed';
export * from './components/media';
export * from './components/supporters';
export * from './components/footer';

// Templates & Predefined Full HTML Layouts
export * from './templates/layouts';
export * from './templates/atelier-magazine';
export * from './templates/terminal-signal';
export * from './templates/bento-workbench';
export * from './templates/riso-indie';
export * from './templates/opt-in';
export * from './templates/registry';

// Renderer & Compiler Pipeline
export * from './renderer';
