import { Check, Flashlight, Mic, Vibrate, Volume2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { evaluateGhostTouch } from '@astly/shared';

import { useT } from '../../i18n/language';
import type { StringKey } from '../../i18n/strings';
import { Button, Card, Divider, Notice, StatusBadge, Text } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import {
  applyCountChallenge,
  applySpeechTest,
  applyTorchAnswer,
  flashTorchForUser,
  measureSpeech,
  playBeeps,
  runTableTests,
  vibrateCount,
  type Fallback,
  type TableItem,
} from '../phase1';
import { resultFrom, useSessionSnapshot } from '../session';
import { StepLayout } from '../StepLayout';
import type { StepProps } from './basic';

const ITEMS: { id: TableItem; label: StringKey; testId: string | null }[] = [
  { id: 'sensors', label: 'table_item_sensors', testId: null },
  { id: 'speaker', label: 'table_item_speaker', testId: 'speaker' },
  { id: 'earpiece', label: 'table_item_earpiece', testId: 'earpiece' },
  { id: 'vibration', label: 'table_item_vibration', testId: 'vibration' },
  { id: 'flashlight', label: 'table_item_flashlight', testId: 'flashlight' },
  { id: 'analysis', label: 'table_item_analysis', testId: null },
];

/** Phase 1: the phone lies face up and nobody touches it. Touches during the run are ghost touches. */
export function TableStep({
  session,
  chrome,
  onDone,
  permissions,
  onFallbacks,
}: StepProps & { permissions: { microphone: boolean; camera: boolean }; onFallbacks: (f: Fallback[]) => void }) {
  const t = useT();
  const colors = useColors();
  const [phase, setPhase] = useState<'ready' | 'countdown' | 'running' | 'done'>('ready');
  const [count, setCount] = useState(3);
  const [items, setItems] = useState<Partial<Record<TableItem, 'running' | 'done'>>>({});
  const touches = useRef(0);
  const measuring = useRef(false);
  const snapshot = useSessionSnapshot(session);

  // Runs from the button press rather than an effect, so a re-render can never start it twice.
  const start = async () => {
    for (let n = 3; n > 0; n--) {
      setCount(n);
      setPhase('countdown');
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    setPhase('running');
    touches.current = 0;
    measuring.current = true;
    const started = Date.now();
    const fallbacks = await runTableTests(session, permissions, (item, state) => {
      setItems((prev) => ({ ...prev, [item]: state }));
    }).catch((error) => {
      console.warn('[inspection] table tests failed', error);
      return [] as Fallback[];
    });
    measuring.current = false;
    session.setResult('ghost_touch', evaluateGhostTouch({ durationMs: Date.now() - started, touches: touches.current, interrupted: false }));
    onFallbacks(fallbacks);
    setPhase('done');
  };

  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={() => {
        if (measuring.current) touches.current++;
      }}>
      <StepLayout
        chrome={chrome}
        icon={Volume2}
        title={t('table_title')}
        body={t('table_body')}
        footer={
          phase === 'ready' ? (
            <>
              <Button label={t('table_start')} icon={<Volume2 size={20} color={colors.onBrand} />} onPress={start} />
              <Button label={t('table_skip')} kind="ghost" onPress={onDone} />
            </>
          ) : phase === 'done' ? (
            <Button label={t('common_continue')} onPress={onDone} />
          ) : null
        }>
        {phase === 'ready' ? (
          <Notice
            icon={Volume2}
            tone="warning"
            title={t('table_notice_title')}
            body={t('table_notice_body')}
            points={[
              { icon: Volume2, text: t('table_notice_sound') },
              { icon: Mic, text: t('table_notice_mic') },
              { icon: Vibrate, text: t('table_notice_vibrate') },
              { icon: Flashlight, text: t('table_notice_torch') },
            ]}
          />
        ) : null}
        {phase === 'countdown' ? (
          <Card tone="warning" style={styles.center}>
            <Text variant="display">{count}</Text>
            <Text variant="heading">{t('table_countdown')}</Text>
          </Card>
        ) : null}
        {phase === 'running' ? (
          <Card tone="brand">
            <Text variant="heading" color={colors.brandStrong}>
              {t('table_running')}
            </Text>
          </Card>
        ) : null}
        {phase !== 'ready' ? (
          <Card style={{ gap: 0, paddingVertical: 6 }}>
            {ITEMS.map((item, i) => {
              const state = items[item.id];
              const result = item.testId ? resultFrom(snapshot, item.testId) : undefined;
              return (
                <View key={item.id}>
                  {i > 0 ? <Divider /> : null}
                  <View style={styles.item}>
                    <Text style={{ flex: 1 }} muted={state == null}>
                      {t(item.label)}
                    </Text>
                    {state === 'running' ? <ActivityIndicator color={colors.brand} /> : null}
                    {state === 'done' && phase === 'done' && result ? <StatusBadge result={result} compact /> : null}
                    {state === 'done' && (phase !== 'done' || !result) ? <Check size={18} color={colors.pass} /> : null}
                  </View>
                </View>
              );
            })}
          </Card>
        ) : null}
      </StepLayout>
    </View>
  );
}

function randomCount(previous?: number): number {
  let n = 2 + Math.floor(Math.random() * 4);
  if (n === previous) n = n === 5 ? 2 : n + 1;
  return n;
}

/** Listen-and-count: the answer cannot be guessed reliably, unlike "did you hear it?". */
function CountChallenge({
  title,
  body,
  playLabel,
  question,
  noneLabel,
  play,
  onAnswer,
  onSkip,
  chrome,
}: {
  title: string;
  body: string;
  playLabel: string;
  question: string;
  noneLabel: string;
  play: (count: number) => Promise<void>;
  onAnswer: (correct: boolean, attempts: number) => void;
  onSkip: () => void;
  chrome: StepProps['chrome'];
}) {
  const t = useT();
  const [target, setTarget] = useState(() => randomCount());
  const [attempts, setAttempts] = useState(0);
  const [played, setPlayed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);

  const answer = (value: number) => {
    const next = attempts + 1;
    setAttempts(next);
    if (value === target) {
      onAnswer(true, next);
    } else if (next >= 2) {
      onAnswer(false, next);
    } else {
      setWrong(true);
      setPlayed(false);
      setTarget((p) => randomCount(p));
    }
  };

  return (
    <StepLayout
      chrome={chrome}
      title={title}
      body={body}
      footer={<Button label={t('common_skip')} kind="ghost" onPress={onSkip} />}>
      {wrong ? <Text>{t('beep_wrong')}</Text> : null}
      <Button
        label={playLabel}
        busy={busy}
        onPress={async () => {
          setBusy(true);
          await play(target).catch(() => undefined);
          setBusy(false);
          setPlayed(true);
        }}
      />
      {played ? (
        <>
          <Text variant="heading">{question}</Text>
          <View style={styles.choices}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <Button key={n} label={String(n)} kind="secondary" style={styles.choice} onPress={() => answer(n)} />
            ))}
          </View>
          <Button label={noneLabel} kind="ghost" onPress={() => answer(0)} />
        </>
      ) : null}
    </StepLayout>
  );
}

function SpeakTest({ onDone, chrome, session }: { onDone: () => void; chrome: StepProps['chrome']; session: StepProps['session'] }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <StepLayout
      chrome={chrome}
      icon={Mic}
      title={t('speak_title')}
      body={t('speak_body')}
      footer={
        <>
          <Button
            label={busy ? t('speak_recording') : t('common_start')}
            busy={busy}
            onPress={async () => {
              setBusy(true);
              const result = await measureSpeech().catch(() => ({ error: 'failed' }));
              setBusy(false);
              if ('deltas' in result) applySpeechTest(session, result.deltas);
              onDone();
            }}
          />
          <Button label={t('common_skip')} kind="ghost" disabled={busy} onPress={onDone} />
        </>
      }>
      <Notice icon={Mic} tone="warning" title={t('speak_notice_title')} body={t('speak_notice_body')} />
    </StepLayout>
  );
}

function TorchConfirm({ onDone, chrome, session }: { onDone: () => void; chrome: StepProps['chrome']; session: StepProps['session'] }) {
  const t = useT();
  const [state, setState] = useState<'ready' | 'on' | 'ask'>('ready');
  return (
    <StepLayout
      chrome={chrome}
      icon={Flashlight}
      title={t('torch_title')}
      body={t('torch_body')}
      footer={
        state === 'ask' ? (
          <>
            <Button
              label={t('common_yes')}
              onPress={() => {
                applyTorchAnswer(session, true);
                onDone();
              }}
            />
            <Button
              label={t('common_no')}
              kind="ghost"
              onPress={() => {
                applyTorchAnswer(session, false);
                onDone();
              }}
            />
          </>
        ) : (
          <>
            <Button
              label={t('common_start')}
              busy={state === 'on'}
              onPress={async () => {
                setState('on');
                await flashTorchForUser().catch(() => undefined);
                setState('ask');
              }}
            />
            <Button label={t('common_skip')} kind="ghost" disabled={state === 'on'} onPress={onDone} />
          </>
        )
      }>
      {state === 'ask' ? <Text variant="heading">{t('torch_question')}</Text> : null}
    </StepLayout>
  );
}

/** Runs only the fallbacks phase 1 asked for, in a fixed order. */
export function FallbackStep({ session, chrome, onDone, fallbacks }: StepProps & { fallbacks: Fallback[] }) {
  const t = useT();
  const order: Fallback[] = ['speaker', 'microphone', 'earpiece', 'vibration', 'flashlight'];
  const queue = order.filter((f) => fallbacks.includes(f));
  const [index, setIndex] = useState(0);
  const next = () => (index + 1 >= queue.length ? onDone() : setIndex(index + 1));
  const current = queue[index];
  // The flow drops this step when phase 1 needed no fallback. Should it be reached with nothing
  // to do anyway, move on rather than leave an empty screen.
  useEffect(() => {
    if (!current) onDone();
  }, [current, onDone]);
  if (!current) return null;

  if (current === 'speaker' || current === 'earpiece') {
    return (
      <CountChallenge
        key={current}
        chrome={chrome}
        title={current === 'speaker' ? t('beep_title_speaker') : t('beep_title_earpiece')}
        body={t('beep_body')}
        playLabel={t('beep_play')}
        question={t('beep_question')}
        noneLabel={t('beep_none')}
        play={(count) => playBeeps(current, count)}
        onAnswer={(correct, attempts) => {
          applyCountChallenge(session, current, { kind: 'count', correct, attempts });
          next();
        }}
        onSkip={next}
      />
    );
  }
  if (current === 'vibration') {
    return (
      <CountChallenge
        key={current}
        chrome={chrome}
        title={t('vib_title')}
        body={t('vib_body')}
        playLabel={t('vib_play')}
        question={t('vib_question')}
        noneLabel={t('vib_none')}
        play={async (count) => {
          await vibrateCount(count);
          await new Promise((r) => setTimeout(r, count * 800 + 300));
        }}
        onAnswer={(correct, attempts) => {
          applyCountChallenge(session, 'vibration', { kind: 'count', correct, attempts });
          next();
        }}
        onSkip={next}
      />
    );
  }
  if (current === 'microphone') return <SpeakTest key={current} chrome={chrome} session={session} onDone={next} />;
  return <TorchConfirm key={current} chrome={chrome} session={session} onDone={next} />;
}

const styles = StyleSheet.create({
  center: { alignItems: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: { width: 64 },
});
