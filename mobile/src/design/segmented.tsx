import { Pressable, View } from 'react-native';

import { haptics } from './haptics';
import { radius, useColors } from './tokens';
import { T } from './typography';

/** A compact segmented control in the style of UISegmentedControl. */
export function Segmented<V extends string>({ options, value, onChange, label }: { options: { value: V; label: string }[]; value: V; onChange: (value: V) => void; label: string }) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: 'row', backgroundColor: colors.fill, borderRadius: radius.small - 4, padding: 2 }}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              if (!selected) haptics.tap();
              onChange(option.value);
            }}
            style={{
              flex: 1,
              paddingVertical: 7,
              alignItems: 'center',
              borderRadius: radius.small - 6,
              backgroundColor: selected ? colors.surfaceRaised : 'transparent',
              boxShadow: selected ? '0 1px 3px rgba(0,0,0,0.12)' : undefined,
            }}>
            <T variant="footnote" weight={selected ? '600' : '500'}>
              {option.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
