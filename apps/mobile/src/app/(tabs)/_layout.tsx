import { Tabs } from 'expo-router/js-tabs';
import { ClipboardList, House, Settings } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '../../i18n/language';
import { fonts, useColors } from '../../ui/theme';

/** The three places of the app, always one tap away at the bottom of the screen. */
export default function TabsLayout() {
  const t = useT();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerTitleStyle: { ...fonts.semibold, fontSize: 17 },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        tabBarActiveTintColor: colors.brandStrong,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { ...fonts.semibold, fontSize: 12 },
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.line,
          height: 62 + insets.bottom,
          paddingTop: 6,
          paddingBottom: Math.max(insets.bottom, 6),
        },
      }}>
      <Tabs.Screen name="index" options={{ title: t('tab_home'), headerShown: false, tabBarIcon: ({ color }) => <House size={24} color={color} /> }} />
      <Tabs.Screen
        name="history"
        options={{ title: t('tab_history'), headerTitle: t('history_title'), tabBarIcon: ({ color }) => <ClipboardList size={24} color={color} /> }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: t('tab_settings'), headerTitle: t('settings_title'), tabBarIcon: ({ color }) => <Settings size={24} color={color} /> }}
      />
    </Tabs>
  );
}
