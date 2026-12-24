import type { ThemeId } from '../types/settings';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  previewColor: string;
  accentColor: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'royal-violet-glass',
    name: 'Royal Violet Glass',
    description: 'Deep violet gradient & Apple Music glassmorphism with emerald & coral accents',
    previewColor: '#180d38',
    accentColor: '#ff4655',
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Deep navy & cobalt workspace with vibrant cyan accents',
    previewColor: '#0B0F19',
    accentColor: '#38BDF8',
  },
  {
    id: 'cyber-purple',
    name: 'Cyber Purple',
    description: 'Neon synthwave aesthetic with luminous violet & fuchsia',
    previewColor: '#0D0714',
    accentColor: '#C084FC',
  },
  {
    id: 'electric-blue',
    name: 'Electric Blue',
    description: 'High-contrast studio cockpit with radiant electric blues',
    previewColor: '#050E1E',
    accentColor: '#60A5FA',
  },
  {
    id: 'dark-glass',
    name: 'Dark Glass',
    description: 'Translucent frosted panels with mint glow and glass borders',
    previewColor: '#0C0E14',
    accentColor: '#2DD4BF',
  },
  {
    id: 'minimal-black',
    name: 'Minimal Black',
    description: 'OLED pure black master deck with crisp emerald indicators',
    previewColor: '#000000',
    accentColor: '#10B981',
  },
];

export function applyTheme(themeId: ThemeId) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', themeId);
}
