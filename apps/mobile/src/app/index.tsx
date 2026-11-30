import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, History, Settings } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GRADE_TEXT, summarize, type InspectionReport } from '@astly/shared';

import { isDiagnosticsAvailable } from '../../modules/astly-diagnostics';
import { useLanguage, useT } from '../i18n/language';
import type { StringKey } from '../i18n/strings';
import { startSession } from '../inspection/session';
import { listReports } from '../storage/reports';
import { deviceTitle, formatDateTime } from '../ui/format';
import { Button, Card, Screen, Text } from '../ui/kit';
import { useColors } from '../ui/theme';

export default function Home() {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const router = useRouter();
  const [latest, setLatest] = useState<InspectionReport | null>(null);
  const available = isDiagnosticsAvailable();

  useFocusEffect(
    useCallback(() => {
      void listReports().then((reports) => setLatest(reports[0] ?? null));
    }, [])
  );

  const summary = latest ? summarize(latest.results) : null;
  return (
    <Screen
      footer={
        <Button
          label={t('home_start')}
          disabled={!available}
          onPress={() => {
            startSession(null);
            router.push('/inspect');
          }}
        />
      }>
      <Text variant="title">{t('home_title')}</Text>
      <Text muted>{t('home_body')}</Text>
      {!available ? (
        <Card style={{ borderColor: colors.fail }}>
          <Text color={colors.fail}>{t('home_no_module')}</Text>
        </Card>
      ) : null}
      <Card>
        {([0, 1, 2, 3] as const).map((phase) => (
          <View key={phase} style={styles.phase}>
            <Text variant="label" color={colors.accent}>
              {t(`phase_${phase}` as StringKey)}
            </Text>
            <Text variant="small" muted>
              {t(`phase_${phase}_body` as StringKey)}
            </Text>
          </View>
        ))}
      </Card>
      {latest && summary ? (
        <Pressable onPress={() => router.push({ pathname: '/report/[id]', params: { id: latest.id } })}>
          <Card>
            <Text variant="label" muted>
              {t('home_latest')}
            </Text>
            <View style={styles.latest}>
              <View style={[styles.grade, { borderColor: colors.text }]}>
                <Text variant="title">{summary.grade ?? '-'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="heading">{deviceTitle(latest)}</Text>
                <Text variant="small" muted>
                  {formatDateTime(latest.finishedAt ?? latest.createdAt, language)}
                </Text>
                <Text variant="small">{summary.grade ? GRADE_TEXT[summary.grade][language] : t('report_no_grade')}</Text>
              </View>
              <ChevronRight color={colors.muted} size={20} />
            </View>
          </Card>
        </Pressable>
      ) : null}
      <View style={styles.links}>
        <Button label={t('home_history')} kind="ghost" style={styles.flex} icon={<History size={18} color={colors.text} />} onPress={() => router.push('/history')} />
        <Button label={t('home_settings')} kind="ghost" style={styles.flex} icon={<Settings size={18} color={colors.text} />} onPress={() => router.push('/settings')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  phase: { gap: 2 },
  latest: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  grade: { width: 52, height: 52, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  links: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
