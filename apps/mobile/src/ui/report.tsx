import { CloudCheck, ShieldAlert, ShieldCheck, ShieldQuestion, Smartphone, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { GRADE_TEXT, LOCK_SUMMARY_TEXT, type Grade, type InspectionReport, type LockSummary, type ReportSummary } from '@astly/shared';

import { useLanguage, useT } from '../i18n/language';
import { deviceTitle, formatDateTime } from './format';
import { Text, unbreakable } from './kit';
import { fonts, radius, toneColors, useColors, type Tone } from './theme';

/** Parts of a report shown in more than one place: the grade, the lock status, a report row. */

export function gradeTone(grade: Grade | null): Tone {
  if (grade === 'A' || grade === 'B') return 'pass';
  if (grade === 'C') return 'warning';
  if (grade === 'D') return 'fail';
  return 'neutral';
}

/** The condition grade as a letter in a filled circle. Always shown next to its meaning in words. */
export function GradeCircle({ grade, size = 56 }: { grade: Grade | null; size?: number }) {
  const colors = useColors();
  const tone = toneColors(colors, gradeTone(grade));
  return (
    <View
      accessibilityLabel={grade ? `Grade ${grade}` : 'No grade'}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tone.fg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={[fonts.semibold, { fontSize: size * 0.46, lineHeight: size * 0.62 }]} color={colors.background}>
        {grade ?? '-'}
      </Text>
    </View>
  );
}

/** Only "ready" is green: the inspector's word without an IMEI check is still an unfinished check. */
export function lockTone(locks: LockSummary): Tone {
  if (locks === 'not_ready') return 'warning';
  if (locks === 'ready') return 'pass';
  return 'neutral';
}

const LOCK_ICONS: Record<LockSummary, LucideIcon> = {
  not_ready: ShieldAlert,
  ready: ShieldCheck,
  partial: ShieldCheck,
  incomplete: ShieldQuestion,
};

export function lockIcon(locks: LockSummary): LucideIcon {
  return LOCK_ICONS[locks];
}

/** Lock status as a pill: icon, colour and words. */
export function LockPill({ locks }: { locks: LockSummary }) {
  const colors = useColors();
  const { language } = useLanguage();
  const tone = toneColors(colors, lockTone(locks));
  const Icon = LOCK_ICONS[locks];
  return (
    <View style={[styles.pill, { backgroundColor: tone.bg }]}>
      <Icon size={14} color={tone.fg} strokeWidth={2.2} />
      <Text variant="caption" style={[fonts.semibold, { flexShrink: 1 }]} color={tone.fg} numberOfLines={1}>
        {unbreakable(LOCK_SUMMARY_TEXT[locks][language])}
      </Text>
    </View>
  );
}

/** One report in a list: grade, device, date, lock status, and whether it is on the server. */
export function ReportRow({ report, summary }: { report: InspectionReport; summary: ReportSummary }) {
  const t = useT();
  const colors = useColors();
  const { language } = useLanguage();
  return (
    <View style={styles.row}>
      <GradeCircle grade={summary.grade} size={48} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text variant="heading" numberOfLines={1}>
          {deviceTitle(report)}
        </Text>
        <Text variant="small" muted numberOfLines={1}>
          {formatDateTime(report.finishedAt ?? report.createdAt, language)}
          {report.referenceId ? ` · ${report.referenceId}` : ''}
        </Text>
        <Text variant="small" numberOfLines={1}>
          {summary.grade ? GRADE_TEXT[summary.grade][language] : t('report_no_grade')}
        </Text>
        <View style={styles.pills}>
          <LockPill locks={summary.locks} />
          <View style={[styles.pill, { backgroundColor: colors.neutralSoft }]}>
            {report.remote ? <CloudCheck size={14} color={colors.pass} /> : <Smartphone size={14} color={colors.muted} />}
            <Text variant="caption" muted numberOfLines={1}>
              {unbreakable(t(report.remote ? 'history_uploaded' : 'history_local'))}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, flexShrink: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
});
