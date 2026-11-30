import { Text as RNText, type TextProps, type TextStyle } from 'react-native';

import { useColors, type Palette } from './tokens';

/** Apple's text styles (SF Pro via the system font), with Dynamic Type. */
export const type = {
  hero: { fontSize: 40, lineHeight: 44, fontWeight: '800', letterSpacing: -0.8 },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: 0.4 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: 0.36 },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: 0.35 },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '600', letterSpacing: 0.38 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.41 },
  body: { fontSize: 17, lineHeight: 24, fontWeight: '400', letterSpacing: -0.41 },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: '400', letterSpacing: -0.32 },
  subhead: { fontSize: 15, lineHeight: 20, fontWeight: '400', letterSpacing: -0.24 },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400', letterSpacing: -0.08 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0 },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.7, textTransform: 'uppercase' },
  metric: { fontSize: 28, lineHeight: 34, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
} satisfies Record<string, TextStyle>;

export type TypeStyle = keyof typeof type;
type Tone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'danger' | 'success' | 'inverse';

const toneColor = (colors: Palette, tone: Tone) =>
  ({
    primary: colors.text,
    secondary: colors.secondaryText,
    tertiary: colors.tertiaryText,
    accent: colors.accent,
    danger: colors.danger,
    success: colors.success,
    inverse: '#FFFFFF',
  })[tone];

export interface TProps extends TextProps {
  variant?: TypeStyle;
  tone?: Tone;
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
}

export function T({ variant = 'body', tone = 'primary', weight, align, style, ...rest }: TProps) {
  const colors = useColors();
  return (
    <RNText
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={[
        type[variant],
        { color: toneColor(colors, tone) },
        weight ? { fontWeight: weight } : null,
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}
