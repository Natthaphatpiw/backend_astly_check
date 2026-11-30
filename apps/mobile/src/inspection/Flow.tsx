import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, BackHandler } from 'react-native';

import { useT } from '../i18n/language';
import { diagnostics } from '../../modules/astly-diagnostics';
import type { Fallback } from './phase1';
import { endSession, type InspectionSession } from './session';
import type { StepChrome } from './StepLayout';
import { BiometricStep, ButtonsStep, IntroStep, PermissionsStep, VolumeStep } from './steps/basic';
import { CamerasStep } from './steps/cameras';
import { FinishStep, OptionalStep } from './steps/optional';
import { MotionStep, ProximityStep } from './steps/sensors';
import { FallbackStep, TableStep } from './steps/table';
import { DisplayStep, TouchStep } from './steps/touch';

type StepId =
  | 'intro'
  | 'permissions'
  | 'volume'
  | 'table'
  | 'fallbacks'
  | 'touch'
  | 'buttons'
  | 'proximity'
  | 'motion'
  | 'biometric'
  | 'cameras'
  | 'display'
  | 'optional'
  | 'finish';

const STEPS: { id: StepId; phase: StepChrome['phase'] }[] = [
  { id: 'intro', phase: 0 },
  { id: 'permissions', phase: 0 },
  { id: 'volume', phase: 1 },
  { id: 'table', phase: 1 },
  { id: 'fallbacks', phase: 1 },
  { id: 'touch', phase: 2 },
  { id: 'buttons', phase: 2 },
  { id: 'proximity', phase: 2 },
  { id: 'motion', phase: 2 },
  { id: 'biometric', phase: 2 },
  { id: 'cameras', phase: 2 },
  { id: 'display', phase: 2 },
  { id: 'optional', phase: 3 },
  { id: 'finish', phase: 3 },
];

/** Walks through the steps in order. Every step can be skipped; leaving asks first. */
export function InspectionFlow({ session }: { session: InspectionSession }) {
  useKeepAwake();
  const t = useT();
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [permissions, setPermissions] = useState({ microphone: false, camera: false });
  // Null until phase 1 has run; the fallback step is dropped when phase 1 needed none.
  const [fallbacks, setFallbacks] = useState<Fallback[] | null>(null);

  const steps = STEPS.filter((s) => s.id !== 'fallbacks' || fallbacks == null || fallbacks.length > 0);
  const step = steps[Math.min(index, steps.length - 1)];
  const chrome: StepChrome = { index, total: steps.length, phase: step.phase };
  const next = () => setIndex((i) => Math.min(i + 1, steps.length - 1));

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step.id === 'finish') return true;
      Alert.alert(t('inspect_exit_title'), t('inspect_exit_body'), [
        { text: t('common_cancel'), style: 'cancel' },
        {
          text: t('inspect_exit_confirm'),
          style: 'destructive',
          onPress: () => {
            void diagnostics().stopButtonMonitor().catch(() => undefined);
            void diagnostics().cameraClose().catch(() => undefined);
            endSession();
            router.back();
          },
        },
      ]);
      return true;
    });
    return () => sub.remove();
  }, [step.id, router, t]);

  const props = { session, chrome, onDone: next };
  switch (step.id) {
    case 'intro':
      return <IntroStep {...props} />;
    case 'permissions':
      return <PermissionsStep {...props} />;
    case 'volume':
      return <VolumeStep {...props} onPermissions={setPermissions} />;
    case 'table':
      return (
        <TableStep
          {...props}
          permissions={permissions}
          onFallbacks={(f) => {
            setFallbacks(f);
          }}
        />
      );
    case 'fallbacks':
      return <FallbackStep {...props} fallbacks={fallbacks ?? []} />;
    case 'touch':
      return <TouchStep {...props} />;
    case 'buttons':
      return <ButtonsStep {...props} />;
    case 'proximity':
      return <ProximityStep {...props} />;
    case 'motion':
      return <MotionStep {...props} />;
    case 'biometric':
      return <BiometricStep {...props} />;
    case 'cameras':
      return <CamerasStep {...props} />;
    case 'display':
      return <DisplayStep {...props} />;
    case 'optional':
      return <OptionalStep {...props} />;
    case 'finish':
      return <FinishStep {...props} />;
  }
}
