// Dark header with the street pattern and the green glow of the mock-ups (faro.css .hdr).
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Line, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/** `padTop` adds the status bar inset; off when something (a banner) already sits above the header. */
export function StreetHeader({ children, padTop = true }: { children: ReactNode; padTop?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Percent sizes on an absolutely filled Svg are resolved against a stale size on Android: draw with the measured one.
  const [size, setSize] = useState({ width: 0, height: 0 });
  return (
    <View
      style={[styles.wrap, { backgroundColor: colors.header, paddingTop: (padTop ? insets.top : 0) + 12 }]}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <Svg style={StyleSheet.absoluteFill} width={size.width} height={size.height}>
        <Defs>
          <RadialGradient id="glow" cx="100%" cy="0%" r="95%">
            <Stop offset="0" stopColor="#0FA46C" stopOpacity={0.55} />
            <Stop offset="0.6" stopColor="#0FA46C" stopOpacity={0} />
          </RadialGradient>
          <Pattern id="streetsA" width={22} height={22} patternUnits="userSpaceOnUse" patternTransform="rotate(-32)">
            <Line x1={0} y1={0} x2={0} y2={22} stroke="#FFFFFF" strokeOpacity={0.06} strokeWidth={1} />
          </Pattern>
          <Pattern id="streetsB" width={30} height={30} patternUnits="userSpaceOnUse" patternTransform="rotate(58)">
            <Line x1={0} y1={0} x2={0} y2={30} stroke="#FFFFFF" strokeOpacity={0.05} strokeWidth={1} />
          </Pattern>
        </Defs>
        <Rect width={size.width} height={size.height} fill="url(#glow)" />
        <Rect width={size.width} height={size.height} fill="url(#streetsA)" />
        <Rect width={size.width} height={size.height} fill="url(#streetsB)" />
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingBottom: 24, overflow: 'hidden' },
});
