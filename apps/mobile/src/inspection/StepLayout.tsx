import { X, type LucideIcon } from 'lucide-react-native';
import { createContext, use, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '../i18n/language';
import type { StringKey } from '../i18n/strings';
import { IconCircle, ProgressBar, Screen, Text } from '../ui/kit';
import { space, useColors } from '../ui/theme';

export type StepChrome = { index: number; total: number; phase: 0 | 1 | 2 | 3 };

/** Asks to leave the inspection; provided by the flow so every step shows the same way out. */
export const StepExitContext = createContext<(() => void) | null>(null);

/**
 * The frame every step shares: where you are, one title, one explanation, the content, and the
 * actions pinned at the bottom where the thumb is. The main action is always the first button.
 */
export function StepLayout({
  chrome,
  title,
  body,
  icon,
  children,
  footer,
}: {
  chrome: StepChrome;
  title: string;
  body?: string;
  icon?: LucideIcon;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const t = useT();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const exit = use(StepExitContext);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          {exit ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('inspect_exit_confirm')} onPress={exit} hitSlop={10} style={styles.exit}>
              <X size={22} color={colors.muted} />
            </Pressable>
          ) : null}
          <Text variant="label" color={colors.brandStrong} style={{ flex: 1 }} numberOfLines={1}>
            {t(`phase_${chrome.phase}` as StringKey)}
          </Text>
          <Text variant="small" muted>
            {t('step_of', { n: chrome.index + 1, total: chrome.total })}
          </Text>
        </View>
        <ProgressBar value={(chrome.index + 1) / chrome.total} />
      </View>
      <Screen footer={footer}>
        {icon ? <IconCircle icon={icon} size={56} /> : null}
        <View style={{ gap: space.sm }}>
          <Text variant="title" accessibilityRole="header">
            {title}
          </Text>
          {body ? <Text muted>{body}</Text> : null}
        </View>
        {children}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm, gap: space.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  exit: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
