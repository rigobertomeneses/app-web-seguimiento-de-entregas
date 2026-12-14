import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { fonts } from '../theme/fonts';
import { radius } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

export type TextFieldHandle = ComponentRef<typeof TextInput>;

interface Props extends Omit<TextInputProps, 'ref'> {
  ref?: Ref<TextFieldHandle>;
  label: string;
  icon: IconName;
  invalid?: boolean;
  trailing?: ReactNode;
}

export function TextField({ ref, label, icon, invalid, trailing, ...input }: Props) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const border = invalid ? colors.danger : focused ? colors.signal : colors.line;
  return (
    <View style={styles.wrap}>
      <AppText weight="semibold" size={14}>
        {label}
      </AppText>
      <View style={[styles.box, { borderColor: border, backgroundColor: colors.surface }, (focused || invalid) && { borderWidth: 2 }]}>
        <Icon name={icon} color={colors.muted} size={19} />
        <TextInput
          ref={ref}
          {...input}
          accessibilityLabel={label}
          placeholderTextColor={colors.faint}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[styles.input, { color: colors.text, fontFamily: fonts.medium }]}
        />
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  box: { height: 54, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 },
  input: { flex: 1, fontSize: 16, paddingVertical: 0 },
});
