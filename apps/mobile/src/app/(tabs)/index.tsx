import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowRight, Camera, Cpu, EyeOff, Lock, ShieldCheck, Smartphone, Volume2, WifiOff } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { summarize, type InspectionReport } from '@astly/shared';

import { isDiagnosticsAvailable } from '../../../modules/astly-diagnostics';
import { useT } from '../../i18n/language';
import type { StringKey } from '../../i18n/strings';
import { getSession, startSession } from '../../inspection/session';
import { listReports } from '../../storage/reports';
import { Button, Card, Divider, ListItem, Screen, SectionTitle, Text } from '../../ui/kit';
import { ReportRow } from '../../ui/report';
import { space, useColors } from '../../ui/theme';

const PHASES = [
  { phase: 0, icon: Cpu },
  { phase: 1, icon: Volume2 },
  { phase: 2, icon: Smartphone },
  { phase: 3, icon: ShieldCheck },
] as const;

export default function Home() {
  const t = useT();
  const colors = useColors();
  const router = useRouter();
  const [latest, setLatest] = useState<InspectionReport | null>(null);
  const [resumable, setResumable] = useState(false);
  const available = isDiagnosticsAvailable();

  useFocusEffect(
    useCallback(() => {
      void listReports().then((reports) => setLatest(reports[0] ?? null));
      // An inspection that is still in memory was interrupted (a foldable opening can recreate
      // the screen): go straight back to it.
      const running = getSession();
      setResumable(running?.stepId != null);
      if (running?.stepId != null && running.stepId !== 'finish') router.push('/inspect');
    }, [router])
  );

  const start = () => {
    if (!resumable) startSession(null);
    router.push('/inspect');
  };

  const summary = latest ? summarize(latest.results) : null;
  return (
    <Screen topInset>
      <View style={styles.brand}>
        <Image source={require('../../../assets/images/astly-wordmark.png')} style={styles.wordmark} resizeMode="contain" accessibilityLabel="Astly" />
        <Text variant="title" style={{ marginTop: 6 }}>
          Check
        </Text>
      </View>

      <Card tone="brand" style={{ gap: space.md }}>
        <Text variant="display">{t('home_tagline')}</Text>
        <Text>{t('home_body')}</Text>
        <Button
          label={t(resumable ? 'home_resume' : 'home_start')}
          disabled={!available}
          icon={<ArrowRight size={20} color={colors.onBrand} />}
          onPress={start}
        />
        <Text variant="small" muted style={{ textAlign: 'center' }}>
          {t('home_duration')}
        </Text>
      </Card>

      {!available ? (
        <Card tone="fail">
          <Text color={colors.fail}>{t('home_no_module')}</Text>
        </Card>
      ) : null}

      {latest && summary ? (
        <>
          <SectionTitle
            action={
              <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.push('/history')}>
                <Text variant="label" color={colors.brandStrong}>
                  {t('home_see_all')}
                </Text>
              </Pressable>
            }>
            {t('home_latest')}
          </SectionTitle>
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/report/[id]', params: { id: latest.id } })}>
            <Card>
              <ReportRow report={latest} summary={summary} />
            </Card>
          </Pressable>
        </>
      ) : null}

      <SectionTitle>{t('home_steps')}</SectionTitle>
      <Card style={{ gap: 0, paddingVertical: 6 }}>
        {PHASES.map(({ phase, icon }, i) => (
          <View key={phase}>
            {i > 0 ? <Divider /> : null}
            <ListItem icon={icon} tone={phase === 3 ? 'pass' : 'brand'} title={t(`phase_${phase}` as StringKey)} subtitle={t(`phase_${phase}_body` as StringKey)} />
          </View>
        ))}
      </Card>

      <SectionTitle>{t('home_privacy')}</SectionTitle>
      <Card tone="pass" style={{ gap: space.md }}>
        {(
          [
            [EyeOff, 'home_privacy_1'],
            [Lock, 'home_privacy_2'],
            [WifiOff, 'home_privacy_3'],
          ] as const
        ).map(([Icon, key]) => (
          <View key={key} style={styles.privacy}>
            <Icon size={18} color={colors.pass} style={{ marginTop: 3 }} />
            <Text variant="small" style={{ flex: 1 }}>
              {t(key)}
            </Text>
          </View>
        ))}
        <View style={styles.privacy}>
          <Camera size={18} color={colors.pass} style={{ marginTop: 3 }} />
          <Text variant="small" style={{ flex: 1 }}>
            {t('intro_privacy_camera')}
          </Text>
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 2, marginBottom: -4 },
  wordmark: { width: 92, height: 48, marginLeft: -6 },
  privacy: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
});
