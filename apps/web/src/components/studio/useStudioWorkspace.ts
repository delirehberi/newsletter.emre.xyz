import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import type { TemplateSlug } from '@nostr-newsletter/templates';
import { useAuth } from '../../context/AuthContext';
import type { NewsletterItem } from '../../lib/api';
import {
  compileStudioNewsletter,
  DEFAULT_DIGEST_TITLE,
  DEFAULT_TARGET_LANGUAGE,
  DEFAULT_TEMPLATE_SLUG,
  type StudioCompileOptions,
  type StudioCompiled,
} from './studioCompile';

export type PreviewTab = 'preview' | 'html' | 'text';
export type PreviewDevice = 'desktop' | 'mobile';

/** The working newsletter copy shown in the Studio, with its compiled output and preview controls. */
export interface StudioWorkspace {
  targetLanguage: string;
  setTargetLanguage: Dispatch<SetStateAction<string>>;
  templateSlug: TemplateSlug;
  setTemplateSlug: Dispatch<SetStateAction<TemplateSlug>>;
  newsletter: NewsletterItem | null;
  setNewsletter: Dispatch<SetStateAction<NewsletterItem | null>>;
  htmlContent: string;
  setHtmlContent: Dispatch<SetStateAction<string>>;
  textContent: string;
  setTextContent: Dispatch<SetStateAction<string>>;
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  activeTab: PreviewTab;
  setActiveTab: Dispatch<SetStateAction<PreviewTab>>;
  previewDevice: PreviewDevice;
  setPreviewDevice: Dispatch<SetStateAction<PreviewDevice>>;
  compileForSlug: (options: StudioCompileOptions) => StudioCompiled;
}

/** Holds the working copy state and the compile helper that turns it into preview HTML and text. */
export function useStudioWorkspace(): StudioWorkspace {
  const { profile, npub } = useAuth();

  const [targetLanguage, setTargetLanguage] = useState<string>(DEFAULT_TARGET_LANGUAGE);
  const [templateSlug, setTemplateSlug] = useState<TemplateSlug>(DEFAULT_TEMPLATE_SLUG);
  const [newsletter, setNewsletter] = useState<NewsletterItem | null>(null);
  const [htmlContent, setHtmlContent] = useState<string>('');
  const [textContent, setTextContent] = useState<string>('');
  const [title, setTitle] = useState<string>(DEFAULT_DIGEST_TITLE);
  const [activeTab, setActiveTab] = useState<PreviewTab>('preview');
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');

  const compileForSlug = useCallback(
    (options: StudioCompileOptions) =>
      compileStudioNewsletter({ profile, npub, newsletter, title, targetLanguage }, options),
    [profile, npub, newsletter, title, targetLanguage]
  );

  return {
    targetLanguage,
    setTargetLanguage,
    templateSlug,
    setTemplateSlug,
    newsletter,
    setNewsletter,
    htmlContent,
    setHtmlContent,
    textContent,
    setTextContent,
    title,
    setTitle,
    activeTab,
    setActiveTab,
    previewDevice,
    setPreviewDevice,
    compileForSlug,
  };
}
