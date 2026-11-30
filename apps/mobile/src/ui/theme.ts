import { Platform, useColorScheme } from 'react-native';

import type { DisplayStatus } from '@astly/shared';

/**
 * White surfaces with two brand colours: Astly orange for the brand and the main action, Atlas
 * green for what passed or is confirmed. Orange never means "warning": a warning is amber with
 * its own icon and word, so the two cannot be confused.
 *
 * Contrast: `brand` carries white text only at 17 px semibold or larger (buttons); orange text
 * on white uses `brandStrong`, and green text uses `greenStrong`, both above 4.5:1.
 */
const light = {
  background: '#FFFFFF',
  surface: '#F6F7F9',
  surfaceStrong: '#ECEEF2',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#5B6472',
  line: '#E3E6EB',
  brand: '#F25C20',
  brandStrong: '#C2410C',
  brandSoft: '#FFF1E9',
  onBrand: '#FFFFFF',
  green: '#00A651',
  greenStrong: '#007E55',
  greenSoft: '#E6F6EE',
  pass: '#007E55',
  passSoft: '#E6F6EE',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  fail: '#C81E1E',
  failSoft: '#FDECEC',
  neutral: '#5B6472',
  neutralSoft: '#F1F3F5',
  overlay: 'rgba(17, 24, 39, 0.55)',
  shadow: '#111827',
};

const dark: typeof light = {
  background: '#0E1116',
  surface: '#161B22',
  surfaceStrong: '#222A35',
  card: '#161B22',
  text: '#F3F4F6',
  muted: '#A3ACB9',
  line: '#2A3340',
  brand: '#FF7A45',
  brandStrong: '#FF9466',
  brandSoft: '#33190D',
  onBrand: '#1F0E05',
  green: '#34D399',
  greenStrong: '#4ADE9F',
  greenSoft: '#0F2E22',
  pass: '#4ADE9F',
  passSoft: '#0F2E22',
  warning: '#FBBF24',
  warningSoft: '#33280A',
  fail: '#F87171',
  failSoft: '#3B1414',
  neutral: '#A3ACB9',
  neutralSoft: '#222A35',
  overlay: 'rgba(0, 0, 0, 0.6)',
  shadow: '#000000',
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

export const palette = { light, dark };

export type Tone = 'pass' | 'warning' | 'fail' | 'neutral' | 'brand';

export function toneColors(colors: Colors, tone: Tone): { fg: string; bg: string } {
  switch (tone) {
    case 'pass':
      return { fg: colors.pass, bg: colors.passSoft };
    case 'warning':
      return { fg: colors.warning, bg: colors.warningSoft };
    case 'fail':
      return { fg: colors.fail, bg: colors.failSoft };
    case 'brand':
      return { fg: colors.brandStrong, bg: colors.brandSoft };
    default:
      return { fg: colors.neutral, bg: colors.neutralSoft };
  }
}

export function statusTone(status: DisplayStatus): Tone {
  switch (status) {
    case 'PASS':
      return 'pass';
    case 'WARNING':
      return 'warning';
    case 'FAIL':
      return 'fail';
    default:
      return 'neutral';
  }
}

/** 4-point spacing scale and the radii used across the app. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;

/**
 * Android registers the families from app.config.ts as XML fonts named PlexThai and PlexMono,
 * so fontWeight picks the file. iOS addresses each file by its PostScript name.
 */
export const fonts = Platform.select({
  ios: {
    regular: { fontFamily: 'IBMPlexSansThai-Regular' },
    semibold: { fontFamily: 'IBMPlexSansThai-SemiBold' },
    mono: { fontFamily: 'IBMPlexMono-Regular' },
    monoMedium: { fontFamily: 'IBMPlexMono-Medium' },
  },
  default: {
    regular: { fontFamily: 'PlexThai', fontWeight: '400' as const },
    semibold: { fontFamily: 'PlexThai', fontWeight: '600' as const },
    mono: { fontFamily: 'PlexMono', fontWeight: '400' as const },
    monoMedium: { fontFamily: 'PlexMono', fontWeight: '500' as const },
  },
});
