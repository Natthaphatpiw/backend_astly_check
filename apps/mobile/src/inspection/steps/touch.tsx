import * as NavigationBar from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { evaluateDisplayPanel, evaluateTouchscreen } from '@astly/shared';

import { Fingerprint, Palette, Smartphone } from 'lucide-react-native';

import { useT } from '../../i18n/language';
import { Button, Card, Notice, Text } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { currentFoldScreen } from '../phase0';
import type { FoldScreen } from '../session';
import { StepLayout } from '../StepLayout';
import type { StepProps } from './basic';

/** A step that tests one screen: on a foldable `screen` says which, and results carry it as subject. */
type ScreenStepProps = StepProps & { screen?: FoldScreen | null };

/**
 * The subject for a display result. On a foldable it is the screen being tested: the one asked
 * for, or the one lit when the step started.
 */
function useScreenSubject(session: StepProps['session'], requested: FoldScreen | null | undefined): { current: FoldScreen | null } {
  const subject = useRef<FoldScreen | null>(requested ?? null);
  useEffect(() => {
    if (requested || !session.foldable) return;
    void currentFoldScreen(session).then((screen) => {
      subject.current = screen;
    });
  }, [session, requested]);
  return subject;
}

/** Hides the status and navigation bars while mounted, so the whole panel can be tested. */
function useImmersive(active: boolean) {
  useEffect(() => {
    if (!active || Platform.OS !== 'android') return;
    void NavigationBar.setVisibilityAsync('hidden').catch(() => undefined);
    return () => {
      void NavigationBar.setVisibilityAsync('visible').catch(() => undefined);
    };
  }, [active]);
}

const CELL_DP = 58;

export function TouchStep({ session, chrome, onDone, screen }: ScreenStepProps) {
  const t = useT();
  const colors = useColors();
  const subject = useScreenSubject(session, screen);
  const [phase, setPhase] = useState<'intro' | 'grid' | 'multi'>('intro');
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [covered, setCovered] = useState<Uint8Array>(new Uint8Array(0));
  const [showControls, setShowControls] = useState(false);
  const [touchCount, setTouchCount] = useState(0);
  const maxTouches = useRef(0);
  const last = useRef(new Map<number, { x: number; y: number }>());
  useImmersive(phase !== 'intro');

  const cols = size ? Math.max(5, Math.round(size.width / CELL_DP)) : 0;
  const rows = size ? Math.max(8, Math.round(size.height / CELL_DP)) : 0;
  const cellW = size ? size.width / cols : 0;
  const cellH = size ? size.height / rows : 0;
  const total = cols * rows;
  const done = covered.reduce((a, v) => a + v, 0);

  useEffect(() => {
    if (phase !== 'grid') return;
    const timer = setTimeout(() => setShowControls(true), 12_000);
    return () => clearTimeout(timer);
  }, [phase]);

  const finish = (userGaveUp: boolean, skipped: boolean, multiTouchSkipped: boolean) => {
    session.setResult(
      'touchscreen',
      evaluateTouchscreen({
        cells: total,
        coveredCells: done,
        maxTouches: maxTouches.current,
        userGaveUp,
        skipped,
        multiTouchSkipped,
      }),
      subject.current
    );
    onDone();
  };

  const paint = (event: GestureResponderEvent) => {
    const touches = event.nativeEvent.touches;
    maxTouches.current = Math.max(maxTouches.current, touches.length);
    setTouchCount(touches.length);
    if (phase !== 'grid' || cols === 0) return;
    const next = covered.slice();
    let changed = false;
    const mark = (x: number, y: number) => {
      const c = Math.min(cols - 1, Math.max(0, Math.floor(x / cellW)));
      const r = Math.min(rows - 1, Math.max(0, Math.floor(y / cellH)));
      if (!next[r * cols + c]) {
        next[r * cols + c] = 1;
        changed = true;
      }
    };
    const seen = new Set<number>();
    for (const touch of touches) {
      const id = Number(touch.identifier);
      seen.add(id);
      const x = touch.pageX;
      const y = touch.pageY;
      const prev = last.current.get(id);
      // Fill the cells between two events of a fast swipe.
      if (prev) {
        const steps = Math.ceil(Math.hypot(x - prev.x, y - prev.y) / (Math.min(cellW, cellH) / 2));
        for (let s = 1; s < steps; s++) mark(prev.x + ((x - prev.x) * s) / steps, prev.y + ((y - prev.y) * s) / steps);
      }
      mark(x, y);
      last.current.set(id, { x, y });
    }
    for (const id of [...last.current.keys()]) if (!seen.has(id)) last.current.delete(id);
    if (changed) {
      setCovered(next);
      const count = next.reduce((a, v) => a + v, 0);
      if (count >= total) setPhase('multi');
      else if (count >= total * 0.8) setShowControls(true);
    }
  };

  const release = () => {
    last.current.clear();
    setTouchCount(0);
  };

  if (phase === 'intro') {
    return (
      <StepLayout
        chrome={chrome}
        icon={Fingerprint}
        title={screen ? `${t('touch_title')} · ${t(screen === 'inner' ? 'fold_inner' : 'fold_cover')}` : t('touch_title')}
        body={t('touch_body')}
        footer={
          <>
            <Button label={t('common_start')} onPress={() => setPhase('grid')} />
            <Button label={t('common_skip')} kind="ghost" onPress={() => finish(false, true, true)} />
          </>
        }
      />
    );
  }

  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: phase === 'multi' ? colors.surface : colors.background }]}
      onLayout={(e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        if (!size || size.width !== width || size.height !== height) {
          setSize({ width, height });
          setCovered(new Uint8Array(Math.max(5, Math.round(width / CELL_DP)) * Math.max(8, Math.round(height / CELL_DP))));
        }
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={paint}
      onResponderMove={paint}
      onResponderRelease={release}
      onResponderTerminate={release}>
      <StatusBar hidden />
      {phase === 'grid' && size
        ? Array.from({ length: total }, (_, i) => (
            <View
              key={i}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: (i % cols) * cellW,
                top: Math.floor(i / cols) * cellH,
                width: cellW,
                height: cellH,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.line,
                backgroundColor: covered[i] ? colors.green : 'transparent',
              }}
            />
          ))
        : null}
      {phase === 'grid' && showControls ? (
        <View style={styles.controls} pointerEvents="box-none">
          <Card style={styles.controlCard}>
            <Text variant="mono">{Math.round((done / Math.max(1, total)) * 100)}%</Text>
            <Pressable onPress={() => finish(true, false, true)} style={styles.controlButton}>
              <Text variant="label" color={colors.fail}>
                {t('touch_give_up')}
              </Text>
            </Pressable>
            <Pressable onPress={() => finish(false, true, true)} style={styles.controlButton}>
              <Text variant="label" muted>
                {t('common_skip')}
              </Text>
            </Pressable>
          </Card>
        </View>
      ) : null}
      {phase === 'multi' ? <MultiTouch count={touchCount} onDone={(skipped) => finish(false, false, skipped)} /> : null}
    </View>
  );
}

function MultiTouch({ count, onDone }: { count: number; onDone: (skipped: boolean) => void }) {
  const t = useT();
  const colors = useColors();
  const reported = useRef(false);
  useEffect(() => {
    if (count >= 3 && !reported.current) {
      reported.current = true;
      const timer = setTimeout(() => onDone(false), 400);
      return () => clearTimeout(timer);
    }
  }, [count, onDone]);
  return (
    <View style={styles.multi} pointerEvents="box-none">
      <Text variant="title" style={{ textAlign: 'center' }}>
        {t('touch_multi')}
      </Text>
      <Text variant="heading" color={colors.brand}>
        {t('touch_multi_count', { n: count })}
      </Text>
      <Pressable onPress={() => onDone(true)} style={styles.controlButton}>
        <Text variant="label" muted>
          {t('touch_multi_skip')}
        </Text>
      </Pressable>
    </View>
  );
}

const PANEL_COLORS = ['#FFFFFF', '#000000', '#FF0000', '#00FF00', '#0000FF', '#808080'];

export function DisplayStep({ session, chrome, onDone, screen }: ScreenStepProps) {
  const t = useT();
  const subject = useScreenSubject(session, screen);
  const [phase, setPhase] = useState<'intro' | 'colors' | 'ask'>('intro');
  const [index, setIndex] = useState(0);
  useImmersive(phase === 'colors');

  const answer = (answered: boolean, defectsSeen: boolean) => {
    session.setResult('display_panel', evaluateDisplayPanel({ answered, defectsSeen }), subject.current);
    onDone();
  };

  if (phase === 'colors') {
    return (
      <Pressable
        accessibilityRole="button"
        style={[StyleSheet.absoluteFill, { backgroundColor: PANEL_COLORS[index] }]}
        onPress={() => (index + 1 >= PANEL_COLORS.length ? setPhase('ask') : setIndex(index + 1))}>
        <StatusBar hidden />
      </Pressable>
    );
  }
  if (phase === 'ask') {
    return (
      <StepLayout
        chrome={chrome}
        title={t('disp_question')}
        footer={
          <>
            <Button label={t('disp_no')} onPress={() => answer(true, false)} />
            <Button label={t('disp_yes')} kind="danger" onPress={() => answer(true, true)} />
            <Button
              label={t('common_retry')}
              kind="ghost"
              onPress={() => {
                setIndex(0);
                setPhase('colors');
              }}
            />
          </>
        }
      />
    );
  }
  return (
    <StepLayout
      chrome={chrome}
      icon={Palette}
      title={screen ? `${t('disp_title')} · ${t(screen === 'inner' ? 'fold_inner' : 'fold_cover')}` : t('disp_title')}
      body={t('disp_body')}
      footer={
        <>
          <Button label={t('common_start')} onPress={() => setPhase('colors')} />
          <Button label={t('common_skip')} kind="ghost" onPress={() => answer(false, false)} />
        </>
      }
    />
  );
}

/**
 * Foldables only: the touch and colour tests ran on the screen that was lit. This step offers
 * to repeat them on the other one, and waits until the phone has actually been opened or shut.
 */
export function FoldStep({ session, chrome, onDone, onOtherScreen }: StepProps & { onOtherScreen: (screen: FoldScreen) => void }) {
  const t = useT();
  const tested: FoldScreen | null = session.getResult('touchscreen', 'inner') || session.getResult('display_panel', 'inner') ? 'inner' : session.getResult('touchscreen', 'cover') || session.getResult('display_panel', 'cover') ? 'cover' : null;
  const [lit, setLit] = useState<FoldScreen | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const screen = await currentFoldScreen(session);
      if (alive) setLit(screen);
    };
    void poll();
    const timer = setInterval(poll, 600);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [session]);

  const other: FoldScreen = tested === 'inner' ? 'cover' : 'inner';
  const ready = lit === other;
  return (
    <StepLayout
      chrome={chrome}
      icon={Smartphone}
      title={t('fold_title')}
      body={t(other === 'inner' ? 'fold_body_open' : 'fold_body_close')}
      footer={
        <>
          <Button label={t(other === 'inner' ? 'fold_test_inner' : 'fold_test_cover')} disabled={!ready} onPress={() => onOtherScreen(other)} />
          <Button label={t('fold_skip')} kind="ghost" onPress={onDone} />
        </>
      }>
      <Notice
        icon={Smartphone}
        tone={ready ? 'pass' : 'brand'}
        title={ready ? t('fold_ready') : t(other === 'inner' ? 'fold_waiting_open' : 'fold_waiting_close')}
        body={t('fold_why')}
      />
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  controls: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  controlCard: { alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 18 },
  controlButton: { paddingVertical: 10, paddingHorizontal: 16 },
  multi: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
});
