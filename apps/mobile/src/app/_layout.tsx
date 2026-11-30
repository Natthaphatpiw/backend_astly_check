import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { LanguageProvider, useT } from '../i18n/language';
import { fonts } from '../ui/theme';

function Navigator() {
  const t = useT();
  const isDark = useColorScheme() === 'dark';
  const base = isDark ? DarkTheme : DefaultTheme;
  return (
    // Without a theme the header stays white in dark mode, and without <StatusBar> the clock and
    // battery icons stay white on that white header. Both follow the system setting here.
    <ThemeProvider
      value={{
        ...base,
        colors: { ...base.colors, primary: isDark ? '#2DD4BF' : '#0F766E', background: isDark ? '#0B0F14' : '#FFFFFF' },
      }}>
      <Stack screenOptions={{ headerTitleStyle: { ...fonts.semibold, fontSize: 17 }, headerShadowVisible: false }}>
        <Stack.Screen name="index" options={{ title: t('app_name') }} />
        <Stack.Screen name="inspect" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="report/[id]" options={{ title: t('report_title') }} />
        <Stack.Screen name="history" options={{ title: t('history_title') }} />
        <Stack.Screen name="settings" options={{ title: t('settings_title') }} />
        <Stack.Screen name="lab" options={{ title: t('lab_title') }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <LanguageProvider>
      <Navigator />
    </LanguageProvider>
  );
}
