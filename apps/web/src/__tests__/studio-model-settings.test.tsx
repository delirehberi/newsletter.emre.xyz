import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelSettingsFields, type PanelFieldsProps } from '../components/studio/SynthesisSettingsPanel';
import type { AiProviderSettings } from '../lib/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ client: {} }),
}));

const BYOK_PROVIDER: AiProviderSettings = {
  baseUrl: 'https://llm.example.test/v1',
  model: 'custom-model-x',
  hasApiKey: true,
  updatedAt: 1,
};

const TIER_LABEL = 'Gemini Model Tier';
const AI_MODEL_LABEL = 'AI Model';

function renderFields(aiProvider: AiProviderSettings | null): string {
  const props: PanelFieldsProps = {
    editor: { targetLanguage: 'en', handleLanguageChange: vi.fn() } as unknown as PanelFieldsProps['editor'],
    actions: {
      modelTier: 'gemini-2.5-flash',
      setModelTier: vi.fn(),
      linkProvider: 'primal',
      setLinkProvider: vi.fn(),
    } as unknown as PanelFieldsProps['actions'],
    aiProvider,
  };
  return renderToStaticMarkup(<ModelSettingsFields {...props} />);
}

describe('Studio model picker with an AI provider', () => {
  it('shows the Gemini tier picker when no provider is configured', () => {
    const html = renderFields(null);

    expect(html).toContain(TIER_LABEL);
    expect(html).not.toContain(AI_MODEL_LABEL);
  });

  it('replaces the Gemini tier with the active provider model and endpoint', () => {
    const html = renderFields(BYOK_PROVIDER);

    expect(html).toContain(AI_MODEL_LABEL);
    expect(html).toContain('custom-model-x');
    expect(html).toContain('https://llm.example.test/v1');
    expect(html).not.toContain(TIER_LABEL);
    expect(html).toMatch(/<select[^>]*disabled/);
  });
});
