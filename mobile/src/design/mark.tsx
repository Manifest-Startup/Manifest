import Svg, { Path, Rect } from 'react-native-svg';

import { useColors } from './tokens';

/** The rising M: `M25 78V35L50 60L75 26V78` in a 100 × 100 box, stroke 11, mitred joins. */
export const RISING_M = 'M25 78V35L50 60L75 26V78';

interface Props {
  size?: number;
  /** The app-icon tile, or the bare glyph. */
  tile?: boolean;
  color?: string;
}

export function ManifestMark({ size = 44, tile = true, color }: Props) {
  const colors = useColors();
  const stroke = color ?? (tile ? colors.background : colors.ink);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Manifest" accessibilityRole="image">
      {tile ? <Rect x={0} y={0} width={100} height={100} rx={23} fill={colors.ink} /> : null}
      <Path d={RISING_M} stroke={stroke} strokeWidth={11} strokeLinejoin="miter" strokeMiterlimit={10} fill="none" />
    </Svg>
  );
}
