import {
  BarChart2,
  BookOpen,
  Bookmark,
  Calendar,
  FileText,
  GitBranch,
  Headphones,
  MessageSquare,
  Quote,
  Radio,
  Video,
  Zap,
} from 'lucide-react';
import type { NostrContentType } from '@nostr-newsletter/core';
import type { TemplateSlug } from '@nostr-newsletter/templates';

export const CONTENT_TYPE_CONFIG: {
  id: NostrContentType;
  label: string;
  icon: typeof FileText;
  description: string;
}[] = [
  {
    id: 'articles',
    label: 'Articles',
    icon: FileText,
    description: 'Long-form markdown articles',
  },
  {
    id: 'notes',
    label: 'Notes',
    icon: MessageSquare,
    description: 'Short posts & commentary',
  },
  {
    id: 'highlights',
    label: 'Highlights',
    icon: Quote,
    description: 'Quotes & excerpt passages',
  },
  {
    id: 'reading',
    label: 'Reading Lists',
    icon: BookOpen,
    description: 'Curated articles & reading sets',
  },
  {
    id: 'watching',
    label: 'Watch Lists',
    icon: Video,
    description: 'Media sets & watch lists',
  },
  {
    id: 'bookmarks',
    label: 'Bookmarks',
    icon: Bookmark,
    description: 'Saved bookmarks & links',
  },
  {
    id: 'events',
    label: 'Events',
    icon: Calendar,
    description: 'Calendar events & meetups',
  },
  {
    id: 'livestreams',
    label: 'Live Streams',
    icon: Radio,
    description: 'Live spaces & broadcast replays',
  },
  {
    id: 'audio',
    label: 'Audio/Podcasts',
    icon: Headphones,
    description: 'Podcasts & audio sets',
  },
  {
    id: 'polls',
    label: 'Polls',
    icon: BarChart2,
    description: 'Community voting & polls',
  },
  {
    id: 'git',
    label: 'Git Releases',
    icon: GitBranch,
    description: 'Open source repos & patches',
  },
  {
    id: 'videos',
    label: 'Videos',
    icon: Video,
    description: 'Video highlights & reels',
  },
  {
    id: 'zaps',
    label: 'Zaps',
    icon: Zap,
    description: 'Supporters & micro-tips',
  },
];

export const CONTENT_PRESETS: { label: string; types: NostrContentType[] }[] = [
  {
    label: 'All Content',
    types: [
      'articles',
      'notes',
      'videos',
      'zaps',
      'highlights',
      'reading',
      'watching',
      'bookmarks',
      'events',
      'livestreams',
      'audio',
      'polls',
      'git',
    ],
  },
  { label: 'Long-Form Writer', types: ['articles', 'highlights', 'reading'] },
  { label: 'Curator & Digest', types: ['notes', 'highlights', 'reading', 'bookmarks'] },
  { label: 'Media & Community', types: ['videos', 'watching', 'livestreams', 'audio', 'zaps'] },
  { label: 'Events & Meetups', types: ['events', 'livestreams', 'notes'] },
  { label: 'Developer & FOSS', types: ['git', 'articles', 'notes'] },
];

export const DEFAULT_CONTENT_TYPES: NostrContentType[] = [
  'articles',
  'notes',
  'videos',
  'zaps',
  'highlights',
  'reading',
  'watching',
  'bookmarks',
  'events',
  'livestreams',
  'audio',
  'polls',
  'git',
];

export const TEMPLATES: { slug: TemplateSlug; name: string; desc: string; badge?: string; thumbnail: string }[] = [
  { slug: 'atelier-magazine', name: 'Atelier Magazine', desc: 'Editorial luxury layout with warm ivory paper, literary serif typography, and terracotta accents', badge: 'Editorial', thumbnail: '/images/templates/atelier-magazine.png' },
  { slug: 'terminal-signal', name: 'Terminal Signal', desc: 'Atmospheric dark mode terminal aesthetic with monospace typography and phosphor green telemetry', badge: 'Cyber', thumbnail: '/images/templates/terminal-signal.png' },
  { slug: 'bento-workbench', name: 'Bento Workbench', desc: 'Modern-minimal modular bento card layout with crisp typography and structured radar', badge: 'Product', thumbnail: '/images/templates/bento-workbench.png' },
  { slug: 'riso-indie', name: 'Riso Indie Zine', desc: 'Playful tactile print zine layout with warm cream canvas, dashed borders, and cobalt & coral tones', badge: 'Tactile', thumbnail: '/images/templates/riso-indie.png' },
];
