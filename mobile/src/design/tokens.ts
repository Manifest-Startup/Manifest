import { useColorScheme } from 'react-native';

/**
 * Manifest's visual language: ink and paper, one confident blue, generous
 * whitespace, and Liquid Glass for anything that floats. Taken from the web
 * theme (frontend/src/index.css) and the SwiftUI app (ios/DesignSystem/Theme.swift).
 */
const light = {
  ink: '#1D1D1F',
  accent: '#0071E3',
  accentSoft: '#EEF5FF',
  onAccent: '#FFFFFF',
  success: '#1D8A3A',
  warning: '#C25E00',
  danger: '#E30000',
  background: '#F5F5F7',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  fill: 'rgba(118,118,128,0.12)',
  hairline: 'rgba(0,0,0,0.08)',
  text: '#1D1D1F',
  secondaryText: '#6E6E73',
  tertiaryText: '#86868B',
  bubbleMine: '#0071E3',
  bubbleTheirs: '#E9E9EB',
  shadow: 'rgba(0,0,0,0.06)',
};

const dark: typeof light = {
  ink: '#F5F5F7',
  accent: '#2997FF',
  accentSoft: '#0A2540',
  onAccent: '#FFFFFF',
  success: '#30D158',
  warning: '#FF9F0A',
  danger: '#FF453A',
  background: '#000000',
  surface: '#1C1C1E',
  surfaceRaised: '#2C2C2E',
  fill: 'rgba(118,118,128,0.24)',
  hairline: 'rgba(255,255,255,0.10)',
  text: '#F5F5F7',
  secondaryText: '#A1A1A6',
  tertiaryText: '#86868B',
  bubbleMine: '#2997FF',
  bubbleTheirs: '#262628',
  shadow: 'rgba(0,0,0,0.5)',
};

export type Palette = typeof light;
export const palettes = { light, dark };

export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const radius = { card: 22, small: 14, pill: 999 } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 28, gutter: 20 } as const;

/** Deterministic two-stop gradients, so each idea keeps its own colour. */
const gradients: [string, string][] = [
  ['#0A84FF', '#5E5CE6'],
  ['#30B0C7', '#0A84FF'],
  ['#FF9F0A', '#FF375F'],
  ['#34C759', '#30B0C7'],
  ['#BF5AF2', '#5E5CE6'],
  ['#FF375F', '#BF5AF2'],
  ['#64D2FF', '#34C759'],
  ['#FFD60A', '#FF9F0A'],
];

/** FNV-1a over UTF-16 code units; stable across launches and platforms. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function gradientFor(seed: string): [string, string] {
  return gradients[hashSeed(seed) % gradients.length];
}

/** Parses "#RRGGBB" from the API, falling back to the given colour. */
export function hexOr(value: string | null | undefined, fallback: string): string {
  return value && /^#?[0-9a-f]{6}$/i.test(value.trim()) ? `#${value.trim().replace('#', '')}` : fallback;
}
