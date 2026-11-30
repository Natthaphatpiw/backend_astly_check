import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { LanguageProvider, useT } from '../i18n/language';
import { fonts, palette } from '../ui/theme';

function Navigator() {
  const t = useT();
  const isDark = useColorScheme() === 'dark';
  const base = isDark ? DarkTheme : DefaultTheme;
  const colors = isDark ? palette.dark : palette.light;
  return (
    // Without a theme the header stays white in dark mode, and without <StatusBar> the clock and
    // battery icons stay white on that white header. Both follow the system setting here.
    <ThemeProvider
      value={{
        ...base,
        colors: { ...base.colors, primary: colors.brand, background: colors.background, card: colors.background, text: colors.text, border: colors.line },
      }}>
      <Stack
        screenOptions={{
          headerTitleStyle: { ...fonts.semibold, fontSize: 17 },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerBackButtonDisplayMode: 'minimal',
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="inspect" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="report/[id]" options={{ title: t('report_title') }} />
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
