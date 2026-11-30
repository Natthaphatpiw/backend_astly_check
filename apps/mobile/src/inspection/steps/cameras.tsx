import { Camera, EyeOff, ScanLine, ShieldCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { analyzeFlatFieldStack, equivalentFocalLength, frameDifference, frameStats, type LumaFrame } from '@astly/analysis';
import { evaluateCameraLens, notTested, reasonText, resultTitle, type LensMeasurement } from '@astly/shared';

import { diagnostics, getCameraPreview, type CameraDesc, type CameraFrame } from '../../../modules/astly-diagnostics';
import { useLanguage, useT } from '../../i18n/language';
import { Button, Card, Notice, StatusBadge, Text } from '../../ui/kit';
import { radius, useColors } from '../../ui/theme';
import { hasPermission, requestPermissions } from '../permissions';
import { resultFrom, useSessionSnapshot, type InspectionSession } from '../session';
import { StepLayout, type StepChrome } from '../StepLayout';
import type { StepProps } from './basic';

/** The native preview view, looked up once; null when the module is missing from the build. */
const CameraPreview = getCameraPreview();

/**
 * Lenses to test: every standalone camera, plus lenses reachable only through a logical
 * multi-camera. A logical camera itself is skipped when its lenses are listed separately.
 */
export function lensesToTest(cameras: CameraDesc[]): CameraDesc[] {
  const physicalOf = new Set(cameras.filter((c) => c.physicalId != null).map((c) => c.id));
  const order = { back: 0, front: 1, external: 2 } as const;
  return cameras
    .filter((c) => c.physicalId != null || !(c.isLogicalMultiCamera && physicalOf.has(c.id)))
    .map((c, index) => ({ c, index }))
    .sort((a, b) => order[a.c.facing] - order[b.c.facing] || a.index - b.index)
    .map(({ c }) => c);
}

/** Language-neutral label stored as the result subject, for example "back 5.4mm f/1.8 #0". */
export function lensSubject(lens: CameraDesc): string {
  const focal = lens.focalLengthsMm?.[0];
  const aperture = lens.apertures?.[0];
  return [
    lens.facing,
    focal != null ? `${focal.toFixed(1)}mm` : null,
    aperture != null ? `f/${aperture.toFixed(1)}` : null,
    `#${lens.physicalId ?? lens.id}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What the lens is, from its description alone: enough to name it before anything is measured. */
function lensFacts(lens: CameraDesc): { equivFocalMm: number | null; megapixels: number | null } {
  return {
    equivFocalMm: equivalentFocalLength(lens.focalLengthsMm?.[0], lens.sensorWidthMm, lens.sensorHeightMm),
    megapixels: lens.pixelWidth && lens.pixelHeight ? (lens.pixelWidth * lens.pixelHeight) / 1e6 : null,
  };
}

const toFrame = (f: CameraFrame): LumaFrame => ({ width: f.width, height: f.height, luma: f.luma });

function blankMeasurement(openError: string | null, lens: CameraDesc): LensMeasurement {
  return {
    openError,
    framesReceived: 0,
    frameDifference: null,
    meanLuma: null,
    sharpness: null,
    focusSweepSharpness: [],
    focusControllable: false,
    flatField: null,
    skipped: false,
    viaLogicalCamera: lens.physicalId != null,
    ...lensFacts(lens),
  };
}

/**
 * Shown before any camera opens: what will happen, that nothing is saved, and a way to decline.
 * The camera permission is asked only after the user agrees here.
 */
export function CameraNoticeStep({ session, chrome, onDone, onSkipCameras }: StepProps & { onSkipCameras: () => void }) {
  const t = useT();
  const count = lensesToTest(session.cameras).length;
  const skip = () => {
    if (![...session.allResults()].some((r) => r.testId === 'camera_lens')) session.setResult('camera_lens', notTested('AUTOMATIC', 'skipped'));
    onSkipCameras();
  };
  return (
    <StepLayout
      chrome={chrome}
      icon={Camera}
      title={t('camnote_title')}
      body={t('camnote_body', { n: count })}
      footer={
        <>
          <Button label={t('camnote_open')} icon={<Camera size={20} color="#FFFFFF" />} onPress={onDone} />
          <Button label={t('camnote_skip')} kind="ghost" onPress={skip} />
        </>
      }>
      <Notice
        icon={ShieldCheck}
        tone="pass"
        title={t('camnote_privacy_title')}
        points={[
          { icon: EyeOff, text: t('camnote_point_1') },
          { icon: ScanLine, text: t('camnote_point_2') },
          { icon: Camera, text: t('camnote_point_3') },
        ]}
      />
    </StepLayout>
  );
}

export function CamerasStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const lenses = lensesToTest(session.cameras);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [permission, setPermission] = useState<boolean | null>(null);

  useEffect(() => {
    void hasPermission('camera').then(async (granted) => {
      setPermission(granted ? true : (await requestPermissions(['camera'])).camera);
    });
    return () => {
      void diagnostics().cameraClose();
    };
  }, []);

  if (permission === null) return null;
  const lens = lenses[index];
  if (!permission || !lens) {
    return (
      <StepLayout
        chrome={chrome}
        icon={Camera}
        title={t('cam_title', { n: 0, total: 0 })}
        body={!permission ? t('cam_permission') : t('cam_none')}
        footer={<Button label={t('common_continue')} onPress={onDone} />}
      />
    );
  }

  const next = async () => {
    await diagnostics().cameraClose();
    if (index + 1 >= lenses.length) onDone();
    else {
      setAttempt(0);
      setIndex(index + 1);
    }
  };

  return (
    <LensTest
      key={`${index}-${attempt}`}
      session={session}
      chrome={chrome}
      lens={lens}
      position={index + 1}
      total={lenses.length}
      last={index + 1 >= lenses.length}
      onNext={next}
      onRetry={async () => {
        await diagnostics().cameraClose();
        setAttempt((a) => a + 1);
      }}
    />
  );
}

type LensState = 'opening' | 'detail' | 'measuring' | 'flat' | 'capturing' | 'result';

/** One lens: a detailed scene for sharpness and focus, then a plain surface, moving, for dark spots. */
function LensTest({
  session,
  chrome,
  lens,
  position,
  total,
  last,
  onNext,
  onRetry,
}: {
  session: InspectionSession;
  chrome: StepChrome;
  lens: CameraDesc;
  position: number;
  total: number;
  last: boolean;
  onNext: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const subject = lensSubject(lens);
  const [state, setState] = useState<LensState>('opening');
  const [measurement, setMeasurement] = useState<LensMeasurement | null>(null);
  const snapshot = useSessionSnapshot(session);

  const record = (m: LensMeasurement) => session.setResult('camera_lens', evaluateCameraLens(m), subject);

  // Open after the preview view has mounted, so the native side can draw into it.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const opened = await diagnostics()
        .cameraOpen({ id: lens.id, physicalId: lens.physicalId ?? null, width: 640, height: 480 })
        .catch(() => ({ ok: false, previewAttached: false, width: null, height: null, error: 'failed' }));
      if (cancelled) return;
      if (opened.ok) {
        setState('detail');
      } else {
        const failed = blankMeasurement(opened.error ?? 'failed', lens);
        setMeasurement(failed);
        session.setResult('camera_lens', evaluateCameraLens(failed), lensSubject(lens));
        setState('result');
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lens, session]);

  const measureDetail = async () => {
    setState('measuring');
    const d = diagnostics();
    const m = blankMeasurement(null, lens);
    // Let exposure and focus settle, then three frames of the detailed scene.
    await new Promise((r) => setTimeout(r, 1200));
    const grab = await d.cameraGrab({ count: 3, intervalMs: 150, focusDiopters: null, downscale: 2 });
    const frames = grab.frames ?? [];
    m.framesReceived = frames.length;
    if (frames.length) {
      const stats = frames.map((f) => frameStats(toFrame(f)));
      const best = stats.reduce((a, b) => (b.sharpness > a.sharpness ? b : a));
      m.meanLuma = best.meanLuma;
      m.sharpness = best.sharpness;
      m.frameDifference = frames.length >= 2 ? frameDifference(toFrame(frames[0]), toFrame(frames[frames.length - 1])) : null;
    }
    const minFocus = lens.minFocusDistanceDiopters ?? 0;
    if (frames.length && minFocus > 0) {
      // Focus sweep from infinity to the closest distance: sharpness has to change.
      m.focusControllable = lens.capabilities.includes('manual_sensor');
      for (const diopters of [0, minFocus / 2, minFocus]) {
        const sweep = await d.cameraGrab({ count: 1, intervalMs: 0, focusDiopters: diopters, downscale: 2 });
        const f = sweep.frames?.[0];
        m.focusSweepSharpness.push(f ? frameStats(toFrame(f)).sharpness : 0);
      }
      await d.cameraGrab({ count: 1, intervalMs: 0, focusDiopters: null, downscale: 8 });
    }
    setMeasurement(m);
    if (frames.length) {
      setState('flat');
    } else {
      record(m);
      setState('result');
    }
  };

  const measureFlat = async () => {
    if (!measurement) return;
    setState('capturing');
    // Five frames over about a second while the user moves the phone: what stays at the same
    // pixels is in the camera, what moves is on the wall.
    const grab = await diagnostics().cameraGrab({ count: 5, intervalMs: 250, focusDiopters: null, downscale: 2 });
    const frames = (grab.frames ?? []).map(toFrame);
    const stack = frames.length ? analyzeFlatFieldStack(frames) : null;
    const m: LensMeasurement = {
      ...measurement,
      flatField: stack
        ? {
            meanLuma: stack.meanLuma,
            backgroundVariation: stack.backgroundVariation,
            frames: stack.frames,
            moved: stack.moved,
            persistentSpots: stack.persistentSpots,
            transientSpots: stack.transientSpots,
            largestSpotPx: stack.largestSpotPx,
          }
        : null,
    };
    setMeasurement(m);
    record(m);
    setState('result');
  };

  /** The plain-surface part is optional: without it the lens is judged on the first part alone. */
  const finishWithoutFlat = () => {
    if (measurement) record(measurement);
    setState('result');
  };

  const skip = () => {
    if (!session.getResult('camera_lens', subject)) record({ ...(measurement ?? blankMeasurement(null, lens)), skipped: true });
    onNext();
  };

  const result = resultFrom(snapshot, 'camera_lens', subject);
  const busy = state === 'measuring' || state === 'capturing' || state === 'opening';
  const flatPhase = state === 'flat' || state === 'capturing';
  const body = flatPhase ? t('cam_flat') : state === 'result' ? undefined : t('cam_detail');
  const name = resultTitle({ testId: 'camera_lens', subject, metrics: lensFacts(lens) }, language);
  return (
    <StepLayout
      chrome={chrome}
      title={name}
      body={body}
      footer={
        <>
          {state === 'opening' || state === 'detail' || state === 'measuring' ? (
            <Button label={t('cam_measure')} busy={state !== 'detail'} onPress={measureDetail} />
          ) : null}
          {flatPhase ? <Button label={t('cam_capture')} busy={state === 'capturing'} onPress={measureFlat} /> : null}
          {state === 'result' ? <Button label={last ? t('common_continue') : t('cam_next')} onPress={onNext} /> : null}
          <View style={styles.pair}>
            {state === 'result' ? <Button label={t('common_retry')} kind="secondary" style={styles.flex} onPress={onRetry} /> : null}
            {state === 'flat' ? <Button label={t('cam_skip_flat')} kind="ghost" style={styles.flex} onPress={finishWithoutFlat} /> : null}
            {state !== 'flat' ? <Button label={t('cam_skip_lens')} kind="ghost" style={styles.flex} disabled={busy && state !== 'opening'} onPress={skip} /> : null}
          </View>
        </>
      }>
      <Text variant="label" muted>
        {t('cam_title', { n: position, total })} · {t(flatPhase ? 'cam_part_2' : state === 'result' ? 'cam_part_done' : 'cam_part_1')}
      </Text>
      {state === 'result' && result ? (
        <Card>
          <StatusBadge result={result} />
          {result.reasons.length ? <Text variant="small">{result.reasons.map((code) => reasonText(code, language)).join(' ')}</Text> : null}
        </Card>
      ) : null}
      {state === 'measuring' || state === 'capturing' ? (
        <Text variant="label" color={colors.brandStrong}>
          {t(state === 'capturing' ? 'cam_capturing' : 'cam_measuring')}
        </Text>
      ) : null}
      <View style={[styles.preview, { backgroundColor: colors.surfaceStrong }]}>
        {CameraPreview ? <CameraPreview style={StyleSheet.absoluteFill} /> : null}
      </View>
      <Text variant="caption" muted>
        {t('cam_not_saved')}
      </Text>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md, overflow: 'hidden' },
  pair: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
