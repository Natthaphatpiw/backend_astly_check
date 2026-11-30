import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { ChevronRight, Share2, Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import {
  GRADE_TEXT,
  GROUP_TEXT,
  LOCK_SUMMARY_TEXT,
  SOURCE_TEXT,
  formatMetric,
  headline as headlineText,
  maskImei,
  reasonText,
  renderReportHtml,
  resultsByGroup,
  summarize,
  testHow,
  testName,
  type InspectionReport,
  type TestResult,
} from '@astly/shared';

import { useLensLabel } from '../../inspection/steps/cameras';
import { useLanguage, useT } from '../../i18n/language';
import type { StringKey } from '../../i18n/strings';
import { deleteReport, loadReport } from '../../storage/reports';
import { deviceTitle, formatDateTime } from '../../ui/format';
import { Button, Card, Divider, Row, Screen, StatusBadge, Text } from '../../ui/kit';
import { useColors } from '../../ui/theme';

function ResultRow({ result }: { result: TestResult }) {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const lensLabel = useLensLabel();
  const [open, setOpen] = useState(false);
  const metrics = Object.entries(result.metrics).filter(([, v]) => v != null && v !== '');
  const headline = result.status === 'NOT_SUPPORTED' ? '' : headlineText(result.testId, result.metrics, language);
  return (
    <View>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={styles.resultRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading">
            {testName(result.testId, language)}
            {result.subject ? (
              <Text variant="small" muted>
                {'  '}
                {lensLabel(result.subject)}
              </Text>
            ) : null}
          </Text>
          <StatusBadge result={result} compact />
          {headline ? (
            <Text variant="mono" muted numberOfLines={1}>
              {headline}
            </Text>
          ) : null}
        </View>
        <ChevronRight size={18} color={colors.muted} style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
      </Pressable>
      {open ? (
        <View style={[styles.detail, { backgroundColor: colors.surfaceStrong }]}>
          <Text variant="label">{t('report_how')}</Text>
          <Text variant="small">{testHow(result.testId, language)}</Text>
          {result.reasons.length ? (
            <Text variant="small" color={colors.text}>
              {result.reasons.map((code) => reasonText(code, language)).join(' ')}
            </Text>
          ) : null}
          {metrics.length ? <Text variant="label">{t('report_values')}</Text> : null}
          {metrics.map(([k, v]) => {
            const m = formatMetric(k, v, language);
            return <Row key={k} label={m.label} value={m.value} mono />;
          })}
          {result.score != null ? <Row label={t('report_score')} value={String(result.score)} mono /> : null}
          <Row label={t('report_source')} value={SOURCE_TEXT[result.source][language]} />
          <Row label={t('report_confidence')} value={t(`conf_${result.confidence}` as StringKey)} />
        </View>
      ) : null}
    </View>
  );
}

export default function ReportScreen() {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [report, setReport] = useState<InspectionReport | null | undefined>(undefined);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    void loadReport(id).then(setReport);
  }, [id]);

  if (report === undefined) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} />
      </Screen>
    );
  }
  if (report === null) {
    return (
      <Screen>
        <Text>{t('report_not_found')}</Text>
      </Screen>
    );
  }

  const summary = summarize(report.results);
  const sharePdf = async () => {
    setSharing(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: renderReportHtml(report, language) });
      // Give the file a name people recognise in the share sheet and in their downloads.
      const stamp = (report.finishedAt ?? report.createdAt).slice(0, 16).replace(/[-:T]/g, '');
      const name = `AstlyCheck_${deviceTitle(report).replace(/[^A-Za-z0-9]+/g, '-')}_${stamp}.pdf`;
      const named = new File(Paths.cache, name);
      if (named.exists) named.delete();
      new File(uri).copySync(named);
      await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: deviceTitle(report) });
    } catch (error) {
      console.warn('[report] pdf failed', error);
      Alert.alert(t('report_pdf_failed'));
    } finally {
      setSharing(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert(t('report_delete_confirm'), t('report_delete_body'), [
      { text: t('common_cancel'), style: 'cancel' },
      {
        text: t('report_delete'),
        style: 'destructive',
        onPress: () => {
          deleteReport(report.id);
          router.back();
        },
      },
    ]);
  };

  return (
    <Screen
      footer={
        <View style={styles.pair}>
          <Button label={t('report_share_pdf')} busy={sharing} style={{ flex: 2 }} icon={<Share2 size={18} color={colors.accentText} />} onPress={sharePdf} />
          <Button label={t('report_delete_short')} kind="danger" style={{ flex: 1 }} icon={<Trash2 size={18} color={colors.fail} />} onPress={confirmDelete} />
        </View>
      }>
      <Stack.Screen options={{ title: t('report_title') }} />
      <Card>
        <Text variant="label" muted>
          {t('report_inspected')}
        </Text>
        <Text variant="title">{formatDateTime(report.finishedAt ?? report.createdAt, language)}</Text>
        <Text variant="heading">{deviceTitle(report)}</Text>
        <Text variant="mono" muted>
          {report.device.model} · {report.device.osName} {report.device.osVersion}
        </Text>
        {report.referenceId ? <Row label="Reference ID" value={report.referenceId} mono /> : null}
        {report.imei ? <Row label="IMEI" value={maskImei(report.imei) ?? ''} mono /> : null}
        <Row label="Inspection ID" value={report.id.slice(0, 8)} mono />
      </Card>

      <Card>
        <View style={styles.gradeRow}>
          <View style={[styles.grade, { borderColor: colors.text }]}>
            <Text variant="title">{summary.grade ?? '-'}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="heading">{summary.grade ? GRADE_TEXT[summary.grade][language] : t('report_no_grade')}</Text>
            <Text variant="small">{t('report_counts', { p: summary.passed, w: summary.warnings, f: summary.failed })}</Text>
            <Text variant="small" muted>
              {t('report_coverage', { c: Math.round(summary.coverage * 100) })}
            </Text>
          </View>
        </View>
        <Divider />
        <Row label={t('report_locks')} value={LOCK_SUMMARY_TEXT[summary.locks][language]} />
      </Card>

      <Card style={{ borderColor: colors.warning }}>
        <Text variant="small" color={colors.warning}>
          {t('report_local_only')}
          {report.device.isEmulator ? ` ${t('report_emulator')}` : ''}
        </Text>
      </Card>

      {resultsByGroup(report.results).map(({ group, results }) => (
        <View key={group} style={styles.group}>
          <Text variant="label" muted>
            {GROUP_TEXT[group][language]}
          </Text>
          <Card style={styles.groupCard}>
            {results.map((r, i) => (
              <View key={`${r.testId}-${r.subject ?? ''}`}>
                {i > 0 ? <Divider /> : null}
                <ResultRow result={r} />
              </View>
            ))}
          </Card>
        </View>
      ))}

      <Text variant="small" muted>
        {t('report_disclaimer')}
      </Text>
      <Text variant="mono" muted>
        {t('report_ruleset', { v: report.rulesetVersion })} · {report.appVersion}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  gradeRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  grade: { width: 60, height: 60, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  group: { gap: 6 },
  groupCard: { paddingVertical: 4, gap: 0 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  detail: { borderRadius: 10, padding: 12, gap: 4, marginBottom: 10 },
});
