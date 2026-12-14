import { Text, type TextProps } from 'react-native';
import { fonts, type FontWeightName } from '../theme/fonts';
import { useTheme } from '../theme/ThemeProvider';

interface Props extends TextProps {
  weight?: FontWeightName;
  size?: number;
  color?: string;
}

/** Text with Faro's typography: Manrope by weight, JetBrains Mono for numbers and codes. */
export function AppText({ weight = 'regular', size = 15, color, style, ...rest }: Props) {
  const { colors } = useTheme();
  return <Text {...rest} style={[{ fontFamily: fonts[weight], fontSize: size, color: color ?? colors.text }, style]} />;
}
