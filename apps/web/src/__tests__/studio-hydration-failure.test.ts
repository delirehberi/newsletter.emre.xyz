import { describe, expect, it, vi } from 'vitest';
import { showHydrationFailure } from '../components/studio/useStudioDrafts';

function createPreview() {
  return {
    templateSlug: 'atelier-magazine' as const,
    compileForSlug: vi.fn(() => ({
      subject: 'Fallback subject',
      preheader: 'Fallback preheader',
      html: 'Fallback preview',
      text: 'Fallback text',
      isSample: true,
    })),
    setHtmlContent: vi.fn(),
    setTextContent: vi.fn(),
  };
}

describe('Studio hydration failures', () => {
  it('refreshes only the preview when no draft was requested', () => {
    const preview = createPreview();
    showHydrationFailure(preview, null, vi.fn());

    expect(preview.setHtmlContent).toHaveBeenCalledWith('Fallback preview');
    expect(preview.setTextContent).toHaveBeenCalledWith('Fallback text');
  });

  it('reports a requested draft failure without replacing the preview', () => {
    const preview = createPreview();
    const reportError = vi.fn();
    showHydrationFailure(preview, 'requested-draft', reportError);

    expect(reportError).toHaveBeenCalledWith('Draft could not be loaded. Please try again.');
    expect(preview.setHtmlContent).not.toHaveBeenCalled();
    expect(preview.setTextContent).not.toHaveBeenCalled();
  });
});
