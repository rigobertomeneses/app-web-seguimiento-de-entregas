// Line icons drawn for Faro on a 24-unit grid (stroke 1.9, round caps), as in the mock-ups.
import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

const paths = {
  signal: (
    <>
      <Circle cx={12} cy={12} r={2} />
      <Path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2" />
    </>
  ),
  mail: (
    <>
      <Rect x={3} y={5} width={18} height={14} rx={2.5} />
      <Path d="M3.5 7l8.5 6 8.5-6" />
    </>
  ),
  lock: (
    <>
      <Rect x={5} y={10.5} width={14} height={10} rx={2.5} />
      <Path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  alert: <Path d="M12 4L2.8 19.5h18.4L12 4zM12 10v4.2M12 17v.01" />,
  navigation: <Path d="M20.5 3.5L3.5 10.6l7.1 2.8 2.8 7.1 7.1-17z" />,
  clock: (
    <>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M12 7.5V12l3 2" />
    </>
  ),
  shield: <Path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6L12 3zM9 12l2.2 2.2L15.2 10" />,
  x: <Path d="M6 6l12 12M18 6L6 18" />,
  wifi: <Path d="M2.5 9a14 14 0 0 1 19 0M5.8 12.5a9 9 0 0 1 12.4 0M9 16a4.3 4.3 0 0 1 6 0M12 19.5v.01" />,
  wifiOff: <Path d="M3 3l18 18M9 16a4.3 4.3 0 0 1 6 0M12 19.5v.01M5.8 12.5a9 9 0 0 1 4.3-2.3M14.5 10.4a9 9 0 0 1 3.7 2.1M2.5 9a14 14 0 0 1 4.2-2.8M11 5.6a14 14 0 0 1 10.5 3.4" />,
  list: <Path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5v.01M4.5 12v.01M4.5 17.5v.01" />,
  logout: <Path d="M14.5 4.5h3a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3M10 16.5L5.5 12 10 7.5M5.5 12H15" />,
  eye: (
    <>
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <Circle cx={12} cy={12} r={2.8} />
    </>
  ),
  eyeOff: <Path d="M3 3l18 18M10.6 6a9.6 9.6 0 0 1 1.4-.1c6 0 9.5 6.1 9.5 6.1a17 17 0 0 1-2.6 3.3M6.6 6.9C4 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.5-1.2M9.9 10a2.8 2.8 0 0 0 4 4" />,
  check: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  refresh: <Path d="M20 11a8 8 0 0 0-14.6-4.5M4 4.5v4h4M4 13a8 8 0 0 0 14.6 4.5M20 19.5v-4h-4" />,
  power: <Path d="M12 3.5v8M7 6.5a7.5 7.5 0 1 0 10 0" />,
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18, color, strokeWidth = 1.9 }: { name: IconName; size?: number; color: ColorValue; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </Svg>
  );
}
