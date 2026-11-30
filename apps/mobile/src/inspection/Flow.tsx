import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, BackHandler } from 'react-native';

import { useT } from '../i18n/language';
import { diagnostics } from '../../modules/astly-diagnostics';
import type { Fallback } from './phase1';
import { endSession, type FoldScreen, type InspectionSession } from './session';
import { StepExitContext, type StepChrome } from './StepLayout';
import { BiometricStep, ButtonsStep, IntroStep, PermissionsStep, VolumeStep } from './steps/basic';
import { CameraNoticeStep, CamerasStep } from './steps/cameras';
import { FinishStep, OptionalStep } from './steps/optional';
import { OwnershipStep } from './steps/ownership';
import { MotionStep, ProximityStep } from './steps/sensors';
import { FallbackStep, TableStep } from './steps/table';
import { DisplayStep, FoldStep, TouchStep } from './steps/touch';

export type StepId =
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
  | 'camera_notice'
  | 'cameras'
  | 'display'
  | 'fold'
  | 'touch_other'
  | 'display_other'
  | 'ownership'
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
  { id: 'camera_notice', phase: 2 },
  { id: 'cameras', phase: 2 },
  { id: 'display', phase: 2 },
  { id: 'fold', phase: 2 },
  { id: 'touch_other', phase: 2 },
  { id: 'display_other', phase: 2 },
  { id: 'ownership', phase: 3 },
  { id: 'optional', phase: 3 },
  { id: 'finish', phase: 3 },
];

/**
 * Walks through the steps in order. Every step can be skipped; leaving asks first. The current
 * step is kept in the session, so the flow picks up where it was if Android recreates the
 * activity, as it may when a foldable is opened.
 */
export function InspectionFlow({ session }: { session: InspectionSession }) {
  useKeepAwake();
  const t = useT();
  const router = useRouter();
  const [stepId, setStepId] = useState<StepId>(() => (session.stepId as StepId | null) ?? 'intro');
  const [permissions, setPermissions] = useState({ microphone: session.granted.microphone, camera: session.granted.camera });
  // Null until phase 1 has run; the fallback step is dropped when phase 1 needed none.
  const [fallbacks, setFallbacks] = useState<Fallback[] | null>(() => session.fallbacks as Fallback[] | null);
  const [otherScreen, setOtherScreen] = useState<FoldScreen | null>(session.otherScreen);

  const steps = STEPS.filter((s) => {
    if (s.id === 'fallbacks') return fallbacks == null || fallbacks.length > 0;
    if (s.id === 'fold') return session.foldable;
    if (s.id === 'touch_other' || s.id === 'display_other') return session.foldable && otherScreen != null;
    return true;
  });
  const index = Math.max(0, steps.findIndex((s) => s.id === stepId));
  const step = steps[index] ?? steps[0]!;
  const chrome: StepChrome = { index, total: steps.length, phase: step.phase };

  const goTo = (id: StepId) => {
    session.patch({ stepId: id });
    setStepId(id);
  };
  /** The step after `from` in the full list that currently applies. */
  const after = (from: StepId, skipIds: StepId[] = []) => {
    const start = STEPS.findIndex((s) => s.id === from);
    const allowed = new Set(steps.map((s) => s.id));
    const nextStep = STEPS.slice(start + 1).find((s) => allowed.has(s.id) && !skipIds.includes(s.id));
    goTo(nextStep?.id ?? 'finish');
  };
  const next = () => after(step.id);

  const requestExit = () => {
    if (step.id === 'finish') return;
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
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      requestExit();
      return true;
    });
    return () => sub.remove();
    // requestExit only reads the current step and stable helpers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  const props = { session, chrome, onDone: next };
  const body = () => {
    switch (step.id) {
      case 'intro':
        return <IntroStep {...props} />;
      case 'permissions':
        return <PermissionsStep {...props} />;
      case 'volume':
        return (
          <VolumeStep
            {...props}
            onPermissions={(granted) => {
              session.granted = granted;
              setPermissions(granted);
            }}
          />
        );
      case 'table':
        return (
          <TableStep
            {...props}
            permissions={permissions}
            onFallbacks={(f) => {
              session.fallbacks = f;
              setFallbacks(f);
            }}
            // Leaving the table step. Skipping it means nothing was measured, so there is nothing
            // to fall back on either: the fallback step is dropped, as when every test passed.
            onDone={() => {
              if (session.fallbacks == null) {
                session.fallbacks = [];
                setFallbacks([]);
              }
              after('table', session.fallbacks.length === 0 ? ['fallbacks'] : []);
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
      case 'camera_notice':
        return <CameraNoticeStep {...props} onSkipCameras={() => after('cameras')} />;
      case 'cameras':
        return <CamerasStep {...props} />;
      case 'display':
        return <DisplayStep {...props} />;
      case 'fold':
        return (
          <FoldStep
            {...props}
            onOtherScreen={(screen) => {
              session.otherScreen = screen;
              setOtherScreen(screen);
              goTo('touch_other');
            }}
            onDone={() => after('display_other')}
          />
        );
      case 'touch_other':
        return <TouchStep {...props} screen={otherScreen} key="touch-other" />;
      case 'display_other':
        return <DisplayStep {...props} screen={otherScreen} key="display-other" />;
      case 'ownership':
        return <OwnershipStep {...props} />;
      case 'optional':
        return <OptionalStep {...props} />;
      case 'finish':
        return <FinishStep {...props} />;
    }
  };

  return <StepExitContext value={step.id === 'finish' ? null : requestExit}>{body()}</StepExitContext>;
}
