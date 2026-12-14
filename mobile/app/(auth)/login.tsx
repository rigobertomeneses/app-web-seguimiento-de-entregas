// Sign in (faro-app-1, second screen). Errors are shown by code; only drivers may use the app.
import { LoginRequest } from '@faro/contracts';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { toFailure, type ClientErrorCode } from '../../src/core/api/errors';
import { applyPreferences, signIn } from '../../src/core/runtime';
import { actions, useAppDispatch, useAppSelector } from '../../src/core/store';
import type { Language } from '../../src/core/storage/preferences';
import { radius } from '../../src/core/theme/tokens';
import { useTheme } from '../../src/core/theme/ThemeProvider';
import { AppText } from '../../src/core/ui/AppText';
import { BrandRow } from '../../src/core/ui/Brand';
import { Button } from '../../src/core/ui/Button';
import { Icon } from '../../src/core/ui/Icon';
import { StreetHeader } from '../../src/core/ui/StreetHeader';
import { TextField, type TextFieldHandle } from '../../src/core/ui/TextField';

type FieldError = 'email_invalid' | 'password_required' | null;

const KNOWN: readonly string[] = ['invalid_credentials', 'rate_limited', 'validation_failed', 'network_error', 'timeout', 'driver_only', 'service_unavailable'];

export default function LoginScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const notice = useAppSelector((s) => s.session.notice);
  const prefs = useAppSelector((s) => s.preferences);
  const passwordRef = useRef<TextFieldHandle>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientErrorCode | null>(null);
  const [fieldError, setFieldError] = useState<{ email: FieldError; password: FieldError }>({ email: null, password: null });

  const submit = async () => {
    if (busy) return;
    if (notice) dispatch(actions.session.noticeSeen());
    setError(null);
    const parsed = LoginRequest.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((i) => i.path[0]));
      setFieldError({ email: paths.has('email') ? 'email_invalid' : null, password: paths.has('password') ? 'password_required' : null });
      return;
    }
    setFieldError({ email: null, password: null });
    setBusy(true);
    try {
      await signIn(parsed.data);
    } catch (err) {
      setError(toFailure(err).code);
    } finally {
      setBusy(false);
    }
  };

  const setLanguage = (language: Language) => void applyPreferences({ ...prefs, language });
  const message = fieldError.email ?? fieldError.password ?? (error ? (KNOWN.includes(error) ? error : 'default') : null);
  const credentialsWrong = error === 'invalid_credentials';

  return (
    <KeyboardAvoidingView style={[styles.fill, { backgroundColor: colors.header }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StreetHeader>
        <BrandRow />
        <AppText weight="extrabold" size={28} color="#FFFFFF" style={styles.title}>
          {t('login.title')}
        </AppText>
        <AppText weight="medium" size={15} color={colors.headerMuted}>
          {t('login.subtitle')}
        </AppText>
      </StreetHeader>
      <ScrollView
        style={[styles.sheet, { backgroundColor: colors.bg }]}
        contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        {notice === 'session_expired' && (
          <View style={[styles.notice, { backgroundColor: colors.warningSoft }]}>
            <Icon name="clock" color={colors.warning} size={18} />
            <AppText weight="semibold" size={14} style={styles.flex}>
              {t('login.sessionExpired')}
            </AppText>
          </View>
        )}
        <TextField
          testID="login-email"
          label={t('login.email')}
          icon="mail"
          value={email}
          onChangeText={setEmail}
          placeholder={t('login.emailPlaceholder')}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          invalid={!!fieldError.email}
        />
        <TextField
          ref={passwordRef}
          testID="login-password"
          label={t('login.passwordLabel')}
          icon="lock"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoComplete="password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          invalid={!!fieldError.password || credentialsWrong}
          trailing={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? t('login.hidePassword') : t('login.showPassword')}
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={10}
            >
              <Icon name={showPassword ? 'eyeOff' : 'eye'} color={colors.muted} size={19} />
            </Pressable>
          }
        />
        {message && (
          <View style={styles.error} accessibilityLiveRegion="polite" testID="login-error">
            <Icon name="alert" color={colors.danger} size={17} />
            <AppText weight="semibold" size={14} color={colors.danger} style={styles.flex}>
              {t(`errors.${message}`)}
            </AppText>
          </View>
        )}
        <View style={styles.submit}>
          <Button testID="login-submit" label={busy ? t('login.submitting') : t('login.submit')} onPress={() => void submit()} loading={busy} />
        </View>
        <View style={styles.languages}>
          {(['es', 'en'] as const).map((lang, i) => (
            <View key={lang} style={styles.languageItem}>
              {i > 0 && <AppText color={colors.faint}> · </AppText>}
              <Pressable accessibilityRole="button" accessibilityState={{ selected: prefs.language === lang }} onPress={() => setLanguage(lang)} hitSlop={8}>
                <AppText weight={prefs.language === lang ? 'bold' : 'medium'} size={14} color={prefs.language === lang ? colors.text : colors.faint}>
                  {t(`languageNames.${lang}`)}
                </AppText>
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  title: { marginTop: 26, marginBottom: 4, letterSpacing: -0.4 },
  sheet: { flex: 1, marginTop: -2, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  form: { padding: 22, paddingTop: 28, gap: 18 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.sm },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -6 },
  submit: { marginTop: 4 },
  languages: { flexDirection: 'row', justifyContent: 'center', marginTop: 4 },
  languageItem: { flexDirection: 'row', alignItems: 'center' },
});
