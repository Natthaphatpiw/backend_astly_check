import { useFocusEffect, useRouter } from 'expo-router';
import { ClipboardList } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { summarize, type InspectionReport } from '@astly/shared';

import { useT } from '../../i18n/language';
import { startSession } from '../../inspection/session';
import { listReports } from '../../storage/reports';
import { Button, Card, IconCircle, Screen, Text } from '../../ui/kit';
import { ReportRow } from '../../ui/report';
import { space, useColors } from '../../ui/theme';

export default function HistoryScreen() {
  const t = useT();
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
        <ActivityIndicator color={colors.brand} />
      </Screen>
    );
  }
  if (reports.length === 0) {
    // An empty list says what will appear here and offers the way to fill it.
    return (
      <Screen>
        <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xxl }}>
          <IconCircle icon={ClipboardList} tone="neutral" size={64} />
          <Text variant="heading">{t('history_empty')}</Text>
          <Text muted style={{ textAlign: 'center' }}>
            {t('history_empty_body')}
          </Text>
        </View>
        <Button
          label={t('home_start')}
          onPress={() => {
            startSession(null);
            router.push('/inspect');
          }}
        />
      </Screen>
    );
  }
  return (
    <Screen>
      {reports.map((report) => (
        <Pressable key={report.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/report/[id]', params: { id: report.id } })}>
          <Card>
            <ReportRow report={report} summary={summarize(report.results)} />
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
