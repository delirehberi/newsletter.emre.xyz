import type { TemplateSlug } from '@nostr-newsletter/templates';
import type { NewsletterItem } from '../../lib/api';
import { parseStructuredContent } from './structuredContent';
import { DEFAULT_DIGEST_TITLE, resolveTemplateSlug } from './studioCompile';
import type { StudioWorkspace } from './useStudioWorkspace';

function showCompiled(workspace: StudioWorkspace, compiled: { html: string; text: string }): void {
  workspace.setHtmlContent(compiled.html);
  workspace.setTextContent(compiled.text);
}

/**
 * Puts a saved draft into the workspace: its metadata, template and language,
 * with the structured content recompiled when present, or its stored HTML otherwise.
 */
export function showDraft(workspace: StudioWorkspace, draft: NewsletterItem): void {
  workspace.setNewsletter(draft);
  workspace.setTitle(draft.title);
  if (draft.targetLanguage) {
    workspace.setTargetLanguage(draft.targetLanguage);
  }
  const targetSlug = resolveTemplateSlug(draft.templateSlug);
  workspace.setTemplateSlug(targetSlug);

  const parsedContent = parseStructuredContent(draft.structuredContent);
  if (parsedContent) {
    showCompiled(
      workspace,
      workspace.compileForSlug({
        slug: targetSlug,
        contentData: parsedContent,
        issueTitle: draft.title,
        issueSubtitle: draft.subtitle || undefined,
        languageOverride: draft.targetLanguage,
      })
    );
  } else {
    workspace.setHtmlContent(draft.htmlContent || '');
    workspace.setTextContent('');
  }
}

/** Drops the current draft and shows the blank digest layout for the current template. */
export function resetWorkspace(workspace: StudioWorkspace, languageOverride?: string): void {
  workspace.setNewsletter(null);
  workspace.setTitle(DEFAULT_DIGEST_TITLE);
  showCompiled(workspace, workspace.compileForSlug({ slug: workspace.templateSlug, languageOverride }));
}

/** Switches the layout; drafts are recompiled from their structured content and their HTML is updated. */
export function changeTemplate(workspace: StudioWorkspace, slug: TemplateSlug): void {
  workspace.setTemplateSlug(slug);
  const { newsletter, title, targetLanguage } = workspace;

  if (!newsletter) {
    showCompiled(workspace, workspace.compileForSlug({ slug, languageOverride: targetLanguage }));
    return;
  }

  const compiled = workspace.compileForSlug({
    slug,
    contentData: parseStructuredContent(newsletter.structuredContent),
    issueTitle: title || newsletter.title,
    issueSubtitle: newsletter.subtitle || undefined,
    rawFallbackHtml: newsletter.htmlContent || undefined,
    languageOverride: newsletter.targetLanguage || targetLanguage,
  });
  showCompiled(workspace, compiled);
  workspace.setNewsletter({ ...newsletter, templateSlug: slug, htmlContent: compiled.html });
}

/** Changes the target language and recompiles the preview when there is structured content to recompile. */
export function changeLanguage(workspace: StudioWorkspace, language: string): void {
  workspace.setTargetLanguage(language);
  const { newsletter, title, templateSlug } = workspace;

  if (!newsletter) {
    showCompiled(workspace, workspace.compileForSlug({ slug: templateSlug, languageOverride: language }));
    return;
  }

  const parsedContent = parseStructuredContent(newsletter.structuredContent);
  if (!parsedContent) return;
  showCompiled(
    workspace,
    workspace.compileForSlug({
      slug: templateSlug,
      contentData: parsedContent,
      issueTitle: title || newsletter.title,
      issueSubtitle: newsletter.subtitle || undefined,
      languageOverride: language,
    })
  );
}
