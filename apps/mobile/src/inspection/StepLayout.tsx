import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '../i18n/language';
import type { StringKey } from '../i18n/strings';
import { ProgressBar, Screen, Text } from '../ui/kit';
import { useColors } from '../ui/theme';

export type StepChrome = { index: number; total: number; phase: 0 | 1 | 2 | 3 };

/** Header with the phase and progress, a scrolling body and pinned buttons. */
export function StepLayout({
  chrome,
  title,
  body,
  children,
  footer,
}: {
  chrome: StepChrome;
  title: string;
  body?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const t = useT();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text variant="label" color={colors.accent}>
            {t(`phase_${chrome.phase}` as StringKey)}
          </Text>
          <Text variant="small" muted>
            {t('step_of', { n: chrome.index + 1, total: chrome.total })}
          </Text>
        </View>
        <ProgressBar value={(chrome.index + 1) / chrome.total} />
      </View>
      <Screen footer={footer}>
        <Text variant="title">{title}</Text>
        {body ? <Text muted>{body}</Text> : null}
        {children}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 8 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
