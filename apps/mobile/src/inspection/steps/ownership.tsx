import { ExternalLink, KeyRound, ShieldAlert, ShieldCheck, UserCheck, UserX } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { luhnValid, reasonText, resultTitle, type AccountAnswer } from '@astly/shared';

import { useLanguage, useT } from '../../i18n/language';
import { Button, Card, Divider, Notice, SectionTitle, StatusBadge, Text } from '../../ui/kit';
import { fonts, radius, space, toneColors, useColors } from '../../ui/theme';
import { resultFrom, useSessionSnapshot } from '../session';
import { StepLayout } from '../StepLayout';
import type { StepProps } from './basic';

/** Lock results the app read by itself, in the order they are shown. */
const AUTOMATIC_LOCK_TESTS = ['lock_finance', 'lock_management', 'lock_sim'] as const;

/** Opens the system page that lists the accounts on the phone. */
function openAccounts(): void {
  if (Platform.OS === 'android') {
    void Linking.sendIntent('android.settings.SYNC_SETTINGS').catch(() => Linking.openSettings());
  } else {
    void Linking.openSettings();
  }
}

/**
 * Locks and ownership. Shows what the app found on the phone, then asks the inspector to look
 * at the accounts page and say what is there, and takes the IMEI. The app reads no account and
 * asks for no password.
 */
export function OwnershipStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const { language } = useLanguage();
  const colors = useColors();
  const snapshot = useSessionSnapshot(session);
  const [answer, setAnswer] = useState<AccountAnswer | null>(session.accountAnswer);
  const [imei, setImei] = useState(session.imei ?? '');
  const [imeiError, setImeiError] = useState(false);

  const found = AUTOMATIC_LOCK_TESTS.map((id) => resultFrom(snapshot, id)).filter((r) => r != null);
  const anyWarning = found.some((r) => r.status === 'WARNING' || r.status === 'FAIL');

  const choose = (value: AccountAnswer) => {
    const next = answer === value ? null : value;
    setAnswer(next);
    session.patch({ accountAnswer: next });
  };

  const saveImei = () => {
    const digits = imei.replace(/\D/g, '');
    if (digits.length === 0) {
      session.patch({ imei: null });
      setImeiError(false);
    } else if (digits.length === 15 && luhnValid(digits)) {
      session.patch({ imei: digits });
      setImeiError(false);
    } else {
      setImeiError(true);
    }
  };

  const option = (value: AccountAnswer, label: string, Icon: typeof UserCheck) => {
    const selected = answer === value;
    const tone = toneColors(colors, value === 'signed_out' ? 'pass' : 'warning');
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        onPress={() => choose(value)}
        style={[styles.option, { borderColor: selected ? tone.fg : colors.line, backgroundColor: selected ? tone.bg : colors.card }]}>
        <Icon size={22} color={selected ? tone.fg : colors.muted} />
        <Text variant="heading" style={{ flex: 1 }} color={selected ? tone.fg : colors.text}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <StepLayout
      chrome={chrome}
      icon={anyWarning ? ShieldAlert : ShieldCheck}
      title={t('own_title')}
      body={t('own_body')}
      footer={
        <Button
          label={t('common_continue')}
          onPress={() => {
            saveImei();
            onDone();
          }}
        />
      }>
      {found.length ? (
        <>
          <SectionTitle>{t('own_found')}</SectionTitle>
          <Card style={{ gap: space.md }}>
            {found.map((r, i) => (
              <View key={r.testId} style={{ gap: 6 }}>
                {i > 0 ? <Divider /> : null}
                <Text variant="heading">{resultTitle(r, language)}</Text>
                <StatusBadge result={r} />
                {r.reasons.some((code) => code !== 'no_lock_signal') ? (
                  <Text variant="small" muted={r.status !== 'WARNING' && r.status !== 'FAIL'}>
                    {r.reasons
                      .filter((code) => code !== 'no_lock_signal')
                      .map((code) => reasonText(code, language))
                      .join(' ')}
                  </Text>
                ) : null}
              </View>
            ))}
          </Card>
          {found.some((r) => r.reasons.includes('no_lock_signal')) ? (
            <Text variant="small" muted>
              {reasonText('no_lock_signal', language)}
            </Text>
          ) : null}
        </>
      ) : (
        <Notice icon={ShieldAlert} tone="neutral" title={t('own_not_readable')} body={t('own_not_readable_body')} />
      )}

      <SectionTitle>{t('own_account_section')}</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Text>{t(Platform.OS === 'ios' ? 'own_account_how_ios' : 'own_account_how')}</Text>
        <Button label={t('own_open_accounts')} kind="secondary" compact icon={<ExternalLink size={18} color={colors.text} />} onPress={openAccounts} />
        <View accessibilityRole="radiogroup" style={{ gap: space.sm }}>
          {option('signed_out', t('own_answer_none'), UserCheck)}
          {option('still_signed_in', t('own_answer_some'), UserX)}
        </View>
        {session.deviceSecure ? (
          <Text variant="small" muted>
            {t('own_screen_lock')}
          </Text>
        ) : null}
        <Text variant="caption" muted>
          {t('own_no_password')}
        </Text>
      </Card>

      <SectionTitle>{t('own_imei_section')}</SectionTitle>
      <Card style={{ gap: space.md }}>
        <View style={styles.imeiHeader}>
          <KeyRound size={20} color={colors.muted} />
          <Text style={{ flex: 1 }}>{t('own_imei_hint')}</Text>
        </View>
        {Platform.OS === 'android' ? (
          <Button label={t('opt_imei_dial')} kind="secondary" compact onPress={() => void Linking.openURL('tel:*%2306%23')} />
        ) : null}
        <TextInput
          value={imei}
          onChangeText={(value) => {
            setImei(value.replace(/\D/g, '').slice(0, 15));
            setImeiError(false);
          }}
          onBlur={saveImei}
          onSubmitEditing={saveImei}
          keyboardType="number-pad"
          maxLength={15}
          accessibilityLabel="IMEI"
          placeholder="35xxxxxxxxxxxxx"
          placeholderTextColor={colors.muted}
          style={[styles.input, fonts.mono, { color: colors.text, borderColor: imeiError ? colors.fail : colors.line, backgroundColor: colors.surface }]}
        />
        {imeiError ? <Text color={colors.fail}>{t('opt_imei_invalid')}</Text> : null}
        {snapshot.imei && !imeiError ? <Text color={colors.pass}>{t('opt_imei_saved')}</Text> : null}
        <Text variant="caption" muted>
          {t('own_imei_privacy')}
        </Text>
      </Card>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 },
  imeiHeader: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  input: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, letterSpacing: 1, minHeight: 52 },
});
