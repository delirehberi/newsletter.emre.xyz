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
  kindLabel: string;
  icon: typeof FileText;
  description: string;
}[] = [
  {
    id: 'articles',
    label: 'Articles',
    kindLabel: 'NIP-23',
    icon: FileText,
    description: 'Long-form markdown articles',
  },
  {
    id: 'notes',
    label: 'Notes',
    kindLabel: 'Kind 1',
    icon: MessageSquare,
    description: 'Short posts & commentary',
  },
  {
    id: 'highlights',
    label: 'Highlights',
    kindLabel: 'NIP-84',
    icon: Quote,
    description: 'Quotes & excerpt passages',
  },
  {
    id: 'reading',
    label: 'Reading Lists',
    kindLabel: 'NIP-51',
    icon: BookOpen,
    description: 'Curated articles & reading sets',
  },
  {
    id: 'watching',
    label: 'Watch Lists',
    kindLabel: 'NIP-51',
    icon: Video,
    description: 'Media sets & watch lists',
  },
  {
    id: 'bookmarks',
    label: 'Bookmarks',
    kindLabel: 'NIP-51',
    icon: Bookmark,
    description: 'Saved bookmarks & links',
  },
  {
    id: 'events',
    label: 'Events',
    kindLabel: 'NIP-52',
    icon: Calendar,
    description: 'Calendar events & meetups',
  },
  {
    id: 'livestreams',
    label: 'Live Streams',
    kindLabel: 'NIP-53',
    icon: Radio,
    description: 'Live spaces & broadcast replays',
  },
  {
    id: 'audio',
    label: 'Audio/Podcasts',
    kindLabel: 'NIP-32',
    icon: Headphones,
    description: 'Podcasts & audio sets',
  },
  {
    id: 'polls',
    label: 'Polls',
    kindLabel: 'NIP-69',
    icon: BarChart2,
    description: 'Community voting & polls',
  },
  {
    id: 'git',
    label: 'Git Releases',
    kindLabel: 'NIP-34',
    icon: GitBranch,
    description: 'Open source repos & patches',
  },
  {
    id: 'videos',
    label: 'Videos',
    kindLabel: 'NIP-71',
    icon: Video,
    description: 'Video highlights & reels',
  },
  {
    id: 'zaps',
    label: 'Zaps',
    kindLabel: 'NIP-57',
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
