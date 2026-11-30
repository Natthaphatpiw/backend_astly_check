import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { summarize, type InspectionReport } from '@astly/shared';

import { useLanguage, useT } from '../i18n/language';
import { listReports } from '../storage/reports';
import { deviceTitle, formatDateTime } from '../ui/format';
import { Card, Divider, Screen, Text } from '../ui/kit';
import { useColors } from '../ui/theme';

export default function HistoryScreen() {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const router = useRouter();
  const [reports, setReports] = useState<InspectionReport[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      void listReports().then(setReports);
    }, [])
  );

  if (reports == null) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }
  return (
    <Screen>
      {reports.length === 0 ? <Text muted>{t('history_empty')}</Text> : null}
      {reports.length ? (
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          {reports.map((report, i) => {
            const s = summarize(report.results);
            return (
              <View key={report.id}>
                {i > 0 ? <Divider /> : null}
                <Pressable style={styles.row} onPress={() => router.push({ pathname: '/report/[id]', params: { id: report.id } })}>
                  <View style={[styles.grade, { borderColor: colors.text }]}>
                    <Text variant="heading">{s.grade ?? '-'}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="heading">{deviceTitle(report)}</Text>
                    <Text variant="small" muted>
                      {formatDateTime(report.finishedAt ?? report.createdAt, language)}
                      {report.referenceId ? ` · ${report.referenceId}` : ''}
                    </Text>
                    <Text variant="small">{t('report_counts', { p: s.passed, w: s.warnings, f: s.failed })}</Text>
                  </View>
                  <ChevronRight size={18} color={colors.muted} />
                </Pressable>
              </View>
            );
          })}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  grade: { width: 40, height: 40, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
