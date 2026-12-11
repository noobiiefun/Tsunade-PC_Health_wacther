export type ThemeId = 'sage' | 'konoha' | 'katsuyu' | 'anbu';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  subtitle: string;
  swatch: [string, string, string];
}

export const THEMES: ThemeOption[] = [
  {
    id: 'sage',
    name: 'Tsunade Sage',
    subtitle: 'Terang, hangat, tenang',
    swatch: ['#f6f7f4', '#ffffff', '#2d6a4f'],
  },
  {
    id: 'katsuyu',
    name: 'Katsuyu Mist',
    subtitle: 'Biru lembut, bersih',
    swatch: ['#f3f7fb', '#ffffff', '#0284c7'],
  },
  {
    id: 'konoha',
    name: 'Konoha Night',
    subtitle: 'Gelap, nyaman 24/7',
    swatch: ['#0f1419', '#171e26', '#34d399'],
  },
  {
    id: 'anbu',
    name: 'Anbu Graphite',
    subtitle: 'Gelap netral, kontras tinggi',
    swatch: ['#121214', '#1b1b1f', '#a78bfa'],
  },
];
