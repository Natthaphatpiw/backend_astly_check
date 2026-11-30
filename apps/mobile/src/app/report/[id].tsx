import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { ChevronDown, CloudUpload, FileText, Link2, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, View } from 'react-native';

import {
  GRADE_TEXT,
  GROUP_TEXT,
  LOCK_SUMMARY_DETAIL,
  LOCK_SUMMARY_TEXT,
  SOURCE_TEXT,
  attentionItems,
  formatMetric,
  getTestDefinition,
  headline as headlineText,
  maskImei,
  reasonText,
  renderReportHtml,
  resultTitle,
  resultsByGroup,
  summarize,
  testHow,
  type InspectionReport,
  type TestResult,
} from '@astly/shared';

import { useLanguage, useT } from '../../i18n/language';
import type { StringKey } from '../../i18n/strings';
import { UploadError, deleteRemoteReport, uploadReport, type UploadFailure } from '../../server/client';
import { deleteReport, loadReport } from '../../storage/reports';
import { readSettings } from '../../storage/settings';
import { deviceTitle, formatDateTime } from '../../ui/format';
import { Button, Card, Chip, Divider, IconCircle, ProgressBar, QrCode, Row, Screen, SectionTitle, StatusBadge, Text } from '../../ui/kit';
import { GradeCircle, lockIcon, lockTone } from '../../ui/report';
import { radius, space, toneColors, useColors } from '../../ui/theme';

type Filter = 'all' | 'issues' | 'untested';

function matches(result: TestResult, filter: Filter): boolean {
  if (filter === 'all') return true;
  if (filter === 'issues') return result.status === 'WARNING' || result.status === 'FAIL';
  return result.status === 'NOT_TESTED' || result.status === 'INCONCLUSIVE';
}

/** One result: name, status and the reason in plain words; the measured values open on tap. */
function ResultRow({ result }: { result: TestResult }) {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const metrics = Object.entries(result.metrics).filter(([, v]) => v != null && v !== '');
  const headline = result.status === 'NOT_SUPPORTED' ? '' : headlineText(result.testId, result.metrics, language);
  const flagged = result.status === 'WARNING' || result.status === 'FAIL';
  const title = resultTitle(result, language);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.resultRow}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="heading">{title}</Text>
          <StatusBadge result={result} compact />
          {flagged && result.reasons.length ? (
            <Text variant="small">{result.reasons.map((code) => reasonText(code, language)).join(' ')}</Text>
          ) : headline ? (
            <Text variant="mono" muted numberOfLines={1}>
              {headline}
            </Text>
          ) : null}
        </View>
        <ChevronDown size={20} color={colors.muted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </Pressable>
      {open ? (
        <View style={[styles.detail, { backgroundColor: colors.surface }]}>
          <Text variant="label">{t('report_how')}</Text>
          <Text variant="small">{testHow(result.testId, language)}</Text>
          {result.reasons.length ? <Text variant="small">{result.reasons.map((code) => reasonText(code, language)).join(' ')}</Text> : null}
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

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="title" color={color}>
        {value}
      </Text>
      <Text variant="caption" muted numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** The server copy of the report: an offer to send it, progress, the QR, or why it failed. */
function UploadCard({
  report,
  state,
  failure,
  onUpload,
  onRemove,
}: {
  report: InspectionReport;
  state: 'idle' | 'sending' | 'removing';
  failure: UploadFailure | null;
  onUpload: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const remote = report.remote;
  if (remote) {
    return (
      <Card style={{ gap: space.md }}>
        <View style={styles.cardHeader}>
          <IconCircle icon={Link2} tone="pass" size={36} />
          <View style={{ flex: 1 }}>
            <Text variant="heading">{t('upload_title')}</Text>
            <Text variant="small" color={colors.pass}>
              {t('upload_done')}
            </Text>
          </View>
        </View>
        <View style={[styles.qr, { borderColor: colors.line }]}>
          <QrCode value={remote.url} size={184} />
        </View>
        <Text variant="small" muted style={{ textAlign: 'center' }}>
          {t('upload_scan')}
        </Text>
        <Text variant="mono" selectable style={{ textAlign: 'center' }}>
          {remote.url.replace(/^https?:\/\//, '')}
        </Text>
        <Button
          label={t('upload_share_link')}
          kind="secondary"
          compact
          icon={<Link2 size={18} color={colors.text} />}
          onPress={() => void Share.share({ message: `${deviceTitle(report)} · Astly Check\n${remote.url}` })}
        />
        <Text variant="caption" muted>
          {remote.expiresAt ? `${t('upload_expires', { d: formatDateTime(remote.expiresAt, language) })} · ` : ''}
          {remote.trustTier === 'unverified' ? t('upload_unverified') : ''}
        </Text>
        <Button label={t('upload_remove')} kind="ghost" compact busy={state === 'removing'} onPress={onRemove} />
      </Card>
    );
  }
  return (
    <Card tone={failure ? 'warning' : undefined} style={{ gap: space.md }}>
      <View style={styles.cardHeader}>
        <IconCircle icon={CloudUpload} tone={failure ? 'warning' : 'brand'} size={36} />
        <Text variant="heading" style={{ flex: 1 }}>
          {t('upload_offer_title')}
        </Text>
      </View>
      {failure ? <Text>{t(`upload_fail_${failure}` as StringKey)}</Text> : <Text variant="small">{t('upload_offer_body')}</Text>}
      <Button
        label={state === 'sending' ? t('upload_sending') : failure ? t('upload_retry') : t('upload_send')}
        kind={failure ? 'secondary' : 'primary'}
        busy={state === 'sending'}
        icon={<CloudUpload size={20} color={failure ? colors.text : colors.onBrand} />}
        onPress={onUpload}
      />
    </Card>
  );
}

export default function ReportScreen() {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const router = useRouter();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const [report, setReport] = useState<InspectionReport | null | undefined>(undefined);
  const [sharing, setSharing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [upload, setUpload] = useState<'idle' | 'sending' | 'removing'>('idle');
  const [failure, setFailure] = useState<UploadFailure | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const autoTried = useRef(false);

  const send = async (current: InspectionReport) => {
    setUpload('sending');
    setFailure(null);
    try {
      setReport(await uploadReport(current, language));
    } catch (error) {
      setFailure(error instanceof UploadError ? error.reason : 'server_error');
    } finally {
      setUpload('idle');
    }
  };

  useEffect(() => {
    void loadReport(id).then((loaded) => {
      setReport(loaded);
      // Straight after an inspection, send it without asking only if the user chose that in Settings.
      if (loaded && fresh === '1' && !loaded.remote && !autoTried.current && readSettings().autoUpload) {
        autoTried.current = true;
        void send(loaded);
      }
    });
    // `send` reads only its argument and the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, fresh]);

  if (report === undefined) {
    return (
      <Screen>
        <ActivityIndicator color={colors.brand} />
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
  const attention = attentionItems(report.results);
  const groups = resultsByGroup(report.results)
    .map((g) => ({ ...g, results: g.results.filter((r) => matches(r, filter)) }))
    .filter((g) => g.results.length > 0);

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

  const removeRemote = () => {
    Alert.alert(t('upload_remove_confirm'), t('upload_remove_body'), [
      { text: t('common_cancel'), style: 'cancel' },
      {
        text: t('upload_remove'),
        style: 'destructive',
        onPress: async () => {
          setUpload('removing');
          try {
            setReport(await deleteRemoteReport(report));
          } catch (error) {
            setFailure(error instanceof UploadError ? error.reason : 'server_error');
          } finally {
            setUpload('idle');
          }
        },
      },
    ]);
  };

  const confirmDelete = () => {
    Alert.alert(t('report_delete_confirm'), t(report.remote ? 'report_delete_body_remote' : 'report_delete_body'), [
      { text: t('common_cancel'), style: 'cancel' },
      {
        text: t('report_delete'),
        style: 'destructive',
        onPress: async () => {
          // The local copy goes even when the server cannot be reached; the server copy expires on its own.
          if (report.remote) await deleteRemoteReport(report).catch(() => undefined);
          deleteReport(report.id);
          router.back();
        },
      },
    ]);
  };

  const lock = toneColors(colors, lockTone(summary.locks));
  const lockFindings = report.results.filter((r) => getTestDefinition(r.testId)?.group === 'locks' && (r.status === 'WARNING' || r.status === 'FAIL'));
  return (
    <Screen
      footer={
        <View style={styles.pair}>
          <Button label={t('report_share_pdf')} kind="secondary" busy={sharing} style={{ flex: 2 }} icon={<FileText size={18} color={colors.text} />} onPress={sharePdf} />
          <Button label={t('report_delete_short')} kind="danger" style={{ flex: 1 }} icon={<Trash2 size={18} color={colors.fail} />} onPress={confirmDelete} />
        </View>
      }>
      <Stack.Screen options={{ title: t('report_title') }} />

      <View style={{ gap: 2 }}>
        <Text variant="title">{deviceTitle(report)}</Text>
        <Text muted>
          {t('report_inspected')} {formatDateTime(report.finishedAt ?? report.createdAt, language)}
        </Text>
      </View>

      {report.device.isEmulator ? (
        <Card tone="warning">
          <Text color={colors.warning}>{t('report_emulator')}</Text>
        </Card>
      ) : null}

      {/* The two verdicts are separate on purpose: a phone in perfect condition can still be locked. */}
      <Card style={{ gap: space.md }}>
        <Text variant="label" muted>
          {t('report_condition')}
        </Text>
        <View style={styles.gradeRow}>
          <GradeCircle grade={summary.grade} size={64} />
          <Text variant="heading" style={{ flex: 1 }}>
            {summary.grade ? GRADE_TEXT[summary.grade][language] : t('report_no_grade')}
          </Text>
        </View>
        <View style={styles.stats}>
          <Stat value={summary.passed} label={t('report_stat_pass')} color={colors.pass} />
          <Stat value={summary.warnings} label={t('report_stat_warning')} color={summary.warnings ? colors.warning : colors.muted} />
          <Stat value={summary.failed} label={t('report_stat_fail')} color={summary.failed ? colors.fail : colors.muted} />
        </View>
        <ProgressBar value={summary.coverage} color={colors.green} />
        <Text variant="small" muted>
          {t('report_coverage', { c: Math.round(summary.coverage * 100) })}
          {summary.untested ? ` · ${t('report_untested', { n: summary.untested })}` : ''}
        </Text>
      </Card>

      <Card style={{ gap: space.md, borderColor: summary.locks === 'not_ready' ? lock.fg : colors.line }}>
        <Text variant="label" muted>
          {t('report_locks')}
        </Text>
        <View style={styles.gradeRow}>
          <IconCircle icon={lockIcon(summary.locks)} tone={lockTone(summary.locks)} size={64} />
          <Text variant="heading" style={{ flex: 1 }} color={lock.fg}>
            {LOCK_SUMMARY_TEXT[summary.locks][language]}
          </Text>
        </View>
        <Text variant="small">{LOCK_SUMMARY_DETAIL[summary.locks][language]}</Text>
        {lockFindings.map((r) => (
          <View key={`${r.testId}-${r.subject ?? ''}`} style={[styles.finding, { backgroundColor: lock.bg }]}>
            <Text variant="label">{resultTitle(r, language)}</Text>
            <Text variant="small">{r.reasons.map((code) => reasonText(code, language)).join(' ')}</Text>
          </View>
        ))}
      </Card>

      <UploadCard report={report} state={upload} failure={failure} onUpload={() => void send(report)} onRemove={removeRemote} />

      {attention.filter((r) => getTestDefinition(r.testId)?.group !== 'locks').length ? (
        <>
          <SectionTitle>{t('report_attention')}</SectionTitle>
          <Card style={styles.groupCard}>
            {attention
              .filter((r) => getTestDefinition(r.testId)?.group !== 'locks')
              .map((r, i) => (
                <View key={`${r.testId}-${r.subject ?? ''}`}>
                  {i > 0 ? <Divider /> : null}
                  <ResultRow result={r} />
                </View>
              ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>{t('report_all_results')}</SectionTitle>
      <View style={styles.chips}>
        {(['all', 'issues', 'untested'] as const).map((f) => (
          <Chip key={f} label={t(`report_filter_${f}`)} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {groups.length === 0 ? <Text muted>{t('report_filter_empty')}</Text> : null}
      {groups.map(({ group, results }) => (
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

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showDetails }} onPress={() => setShowDetails(!showDetails)} style={styles.detailsToggle}>
        <Text variant="label" muted style={{ flex: 1 }}>
          {t('report_details')}
        </Text>
        <ChevronDown size={18} color={colors.muted} style={{ transform: [{ rotate: showDetails ? '180deg' : '0deg' }] }} />
      </Pressable>
      {showDetails ? (
        <Card>
          <Row label="Model" value={`${report.device.model} · ${report.device.osName} ${report.device.osVersion}`} mono />
          {report.referenceId ? <Row label="Reference ID" value={report.referenceId} mono /> : null}
          {report.imei ? <Row label="IMEI" value={maskImei(report.imei) ?? ''} mono /> : null}
          <Row label="Inspection ID" value={report.id.slice(0, 8)} mono />
          <Row label={t('report_ruleset', { v: '' }).trim()} value={report.rulesetVersion} mono />
          <Row label="Astly Check" value={report.appVersion} mono />
        </Card>
      ) : null}

      <Text variant="caption" muted>
        {t('report_disclaimer')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  gradeRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, alignItems: 'center' },
  finding: { borderRadius: radius.sm, padding: 12, gap: 2 },
  qr: { alignSelf: 'center', padding: 10, borderRadius: radius.md, borderWidth: 1, backgroundColor: '#FFFFFF' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  group: { gap: 6 },
  groupCard: { paddingVertical: 4, gap: 0 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, minHeight: 56 },
  detail: { borderRadius: radius.sm, padding: 12, gap: 4, marginBottom: 12 },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
});
