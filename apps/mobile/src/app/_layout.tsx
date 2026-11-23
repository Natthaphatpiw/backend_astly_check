import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

export default function RootLayout() {
  const isDark = useColorScheme() === 'dark';

  // Without a theme the header stays white in dark mode, and without <StatusBar> the clock and
  // battery icons stay white on that white header. Both follow the system setting here.
  return (
    <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="index" options={{ title: 'Astly Check' }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
