import { Platform, useColorScheme } from 'react-native';

import type { TestStatus } from '@astly/shared';

/**
 * Laboratory-report look: plain surfaces, one accent, measured values in a monospace face.
 * Status always appears as colour, icon and word together.
 */
const light = {
  background: '#FFFFFF',
  surface: '#F5F6F8',
  surfaceStrong: '#E9ECF0',
  text: '#111827',
  muted: '#5B6472',
  line: '#E3E6EB',
  accent: '#0F766E',
  accentText: '#FFFFFF',
  pass: '#0F766E',
  warning: '#B45309',
  fail: '#B91C1C',
  neutral: '#6B7280',
  overlay: 'rgba(17, 24, 39, 0.55)',
};

const dark: typeof light = {
  background: '#0B0F14',
  surface: '#141A22',
  surfaceStrong: '#1D2530',
  text: '#F3F4F6',
  muted: '#A3ACB9',
  line: '#232C38',
  accent: '#2DD4BF',
  accentText: '#062925',
  pass: '#34D399',
  warning: '#FBBF24',
  fail: '#F87171',
  neutral: '#9CA3AF',
  overlay: 'rgba(0, 0, 0, 0.6)',
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}

export function statusColor(colors: Colors, status: TestStatus): string {
  switch (status) {
    case 'PASS':
      return colors.pass;
    case 'WARNING':
      return colors.warning;
    case 'FAIL':
      return colors.fail;
    default:
      return colors.neutral;
  }
}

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
