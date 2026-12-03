import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { haptics } from './haptics';
import { ManifestMark, RISING_M } from './mark';
import { gradientFor, hexOr, radius, space, useColors } from './tokens';
import { T } from './typography';

export const glassAvailable = isLiquidGlassAvailable();

// MARK: Pressable with a soft spring

interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  scaleTo?: number;
  haptic?: boolean;
}

export function PressableScale({ style, children, scaleTo = 0.97, haptic = true, onPress, ...rest }: PressableScaleProps) {
  const scale = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      onPressIn={(e) => {
        if (!reduceMotion) scale.set(withSpring(scaleTo, { damping: 18, stiffness: 320 }));
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, { damping: 14, stiffness: 260 }));
        rest.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) haptics.tap();
        onPress?.(e);
      }}>
      <Animated.View style={[animated, style]}>{children}</Animated.View>
    </Pressable>
  );
}

// MARK: Symbols

export function Icon({ name, size = 20, color, weight = 'semibold' }: { name: SFSymbol; size?: number; color?: string; weight?: 'regular' | 'medium' | 'semibold' | 'bold' }) {
  const colors = useColors();
  // Decorative: the surrounding control carries the accessible label.
  return (
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SymbolView name={name} size={size} tintColor={color ?? colors.text} weight={weight} resizeMode="scaleAspectFit" />
    </View>
  );
}

// MARK: Surfaces

export function Card({ children, style, padding = space.l }: { children: ReactNode; style?: StyleProp<ViewStyle>; padding?: number }) {
  const colors = useColors();
  return (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderRadius: radius.card,
          borderCurve: 'continuous',
          padding,
          boxShadow: `0 1px 2px ${colors.shadow}, 0 8px 24px ${colors.shadow}`,
        },
        style,
      ]}>
      {children}
    </View>
  );
}

/** Liquid Glass where the OS has it, a frosted fill elsewhere. */
export function Glass({ children, style, interactive, tint }: { children: ReactNode; style?: StyleProp<ViewStyle>; interactive?: boolean; tint?: string }) {
  const colors = useColors();
  if (glassAvailable) {
    return (
      <GlassView glassEffectStyle="regular" isInteractive={interactive} tintColor={tint} style={[{ borderRadius: radius.pill, overflow: 'hidden' }, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[{ borderRadius: radius.pill, backgroundColor: tint ?? colors.surfaceRaised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline }, style]}>
      {children}
    </View>
  );
}

// MARK: Buttons

type ButtonKind = 'primary' | 'secondary' | 'plain' | 'destructive';

export function Button({
  title,
  onPress,
  kind = 'primary',
  symbol,
  loading,
  disabled,
  style,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  symbol?: SFSymbol;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  const background =
    kind === 'primary' ? colors.accent : kind === 'secondary' ? colors.fill : kind === 'destructive' ? 'rgba(255,59,48,0.12)' : 'transparent';
  const foreground = kind === 'primary' ? colors.onAccent : kind === 'destructive' ? colors.danger : colors.accent;
  const inactive = disabled || loading;
  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      style={[
        {
          minHeight: 50,
          borderRadius: radius.small,
          borderCurve: 'continuous',
          backgroundColor: background,
          paddingHorizontal: space.xl,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: space.s,
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <>
          {symbol ? <Icon name={symbol} size={17} color={foreground} /> : null}
          <T variant="headline" style={{ color: foreground }}>
            {title}
          </T>
        </>
      )}
    </PressableScale>
  );
}

export function CircleButton({ symbol, onPress, label, size = 44, tint }: { symbol: SFSymbol; onPress: () => void; label: string; size?: number; tint?: string }) {
  const colors = useColors();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} scaleTo={0.9}>
      <Glass interactive style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={symbol} size={size * 0.42} color={tint ?? colors.text} />
      </Glass>
    </PressableScale>
  );
}

// MARK: Labels

export function Pill({ label, symbol, tone = 'neutral' }: { label: string; symbol?: SFSymbol; tone?: 'neutral' | 'accent' | 'success' | 'warning' }) {
  const colors = useColors();
  const fg = { neutral: colors.secondaryText, accent: colors.accent, success: colors.success, warning: colors.warning }[tone];
  const bg = { neutral: colors.fill, accent: colors.accentSoft, success: 'rgba(52,199,89,0.14)', warning: 'rgba(255,159,10,0.16)' }[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, alignSelf: 'flex-start' }}>
      {symbol ? <Icon name={symbol} size={11} color={fg} /> : null}
      <T variant="caption" weight="600" style={{ color: fg }}>
        {label}
      </T>
    </View>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.m, marginTop: space.s }}>
      <T variant="title3" accessibilityRole="header">
        {title}
      </T>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <T variant="subhead" tone="accent" weight="600">
            {action}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

// MARK: Art

/** An idea's own artwork: its gradient with the rising M as a watermark. */
export function IdeaArt({ seed, size = 56, rounded = radius.small, style, from, to }: { seed: string; size?: number | '100%'; rounded?: number; style?: StyleProp<ViewStyle>; from?: string | null; to?: string | null }) {
  const [a, b] = gradientFor(seed);
  const start = hexOr(from, a);
  const end = hexOr(to, b);
  return (
    <LinearGradient
      colors={[start, end]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ width: size, height: size === '100%' ? undefined : size, borderRadius: rounded, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      <Svg width="62%" height="62%" viewBox="0 0 100 100" style={{ opacity: 0.32 }}>
        <Path d={RISING_M} stroke="#FFFFFF" strokeWidth={11} strokeLinejoin="miter" fill="none" />
      </Svg>
    </LinearGradient>
  );
}

export function Avatar({ uri, name, size = 40, color }: { uri?: string | null; name: string; size?: number; color?: string | null }) {
  const [a] = gradientFor(name);
  const initials = initialsOf(name);
  if (uri) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" transition={150} accessibilityLabel={name} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hexOr(color, a), alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={name}>
      <T style={{ color: '#FFFFFF', fontSize: size * 0.38, lineHeight: size * 0.46, fontWeight: '600' }}>{initials}</T>
    </View>
  );
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return letters.toUpperCase();
}

// MARK: Progress

export function ProgressRing({ progress, size = 44, stroke = 5, color, children }: { progress: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const colors = useColors();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, progress));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.fill} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color ?? colors.accent}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - clamped)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {children}
    </View>
  );
}

// MARK: States

export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const opacity = useSharedValue(0.5);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion) return;
    opacity.set(withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.5, { duration: 700 })), -1));
  }, [opacity, reduceMotion]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[{ height, width, borderRadius: 8, backgroundColor: colors.fill }, animated, style]} />;
}

export function EmptyState({ symbol, title, message, action, onAction }: { symbol?: SFSymbol; title: string; message: string; action?: string; onAction?: () => void }) {
  const colors = useColors();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: space.xxl, gap: space.m }}>
      {symbol ? (
        <View style={{ width: 72, height: 72, borderRadius: 22, borderCurve: 'continuous', backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.s }}>
          <Icon name={symbol} size={30} color={colors.accent} />
        </View>
      ) : (
        <ManifestMark size={56} />
      )}
      <T variant="title3" align="center">
        {title}
      </T>
      <T variant="subhead" tone="secondary" align="center" style={{ maxWidth: 300 }}>
        {message}
      </T>
      {action && onAction ? <Button title={action} onPress={onAction} style={{ marginTop: space.s, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const colors = useColors();
  if (!message) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.small, borderCurve: 'continuous', backgroundColor: 'rgba(255,69,58,0.12)' }}>
      <Icon name="exclamationmark.triangle.fill" size={16} color={colors.danger} />
      <T variant="footnote" style={{ flex: 1, color: colors.danger }}>
        {message}
      </T>
      {onRetry ? (
        <Pressable onPress={onRetry} hitSlop={8} accessibilityRole="button">
          <T variant="footnote" weight="600" tone="accent">
            Retry
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline, marginLeft: inset }} />;
}

/** A grouped-list row in the style of Settings. */
export function Row({ title, subtitle, symbol, symbolColor, value, onPress, destructive, chevron = true }: { title: string; subtitle?: string; symbol?: SFSymbol; symbolColor?: string; value?: string; onPress?: () => void; destructive?: boolean; chevron?: boolean }) {
  const colors = useColors();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: 12, paddingHorizontal: space.l, minHeight: 52 }}>
      {symbol ? (
        <View style={{ width: 30, height: 30, borderRadius: 8, borderCurve: 'continuous', backgroundColor: symbolColor ?? colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={symbol} size={15} color="#FFFFFF" />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <T variant="body" tone={destructive ? 'danger' : 'primary'}>
          {title}
        </T>
        {subtitle ? (
          <T variant="footnote" tone="secondary" numberOfLines={2}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {value ? (
        <T variant="body" tone="secondary" numberOfLines={1} style={{ maxWidth: 160 }}>
          {value}
        </T>
      ) : null}
      {onPress && chevron ? <Icon name="chevron.right" size={13} color={colors.tertiaryText} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ backgroundColor: pressed ? colors.fill : 'transparent' })}>
      {content}
    </Pressable>
  );
}

export function Group({ children, footer, header }: { children: ReactNode; footer?: string; header?: string }) {
  const colors = useColors();
  return (
    <View style={{ gap: 6 }}>
      {header ? (
        <T variant="footnote" tone="secondary" style={{ textTransform: 'uppercase', marginLeft: space.l }}>
          {header}
        </T>
      ) : null}
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.small + 4, borderCurve: 'continuous', overflow: 'hidden' }}>{children}</View>
      {footer ? (
        <T variant="footnote" tone="secondary" style={{ marginHorizontal: space.l }}>
          {footer}
        </T>
      ) : null}
    </View>
  );
}
