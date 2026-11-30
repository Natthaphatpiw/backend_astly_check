import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { FlaskConical } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { RULESET_VERSION } from '@astly/shared';

import { API_BASE_URL } from '../../config';
import { useLanguage, useT } from '../../i18n/language';
import { deleteAllReports } from '../../storage/reports';
import { readSettings, writeSettings } from '../../storage/settings';
import { Button, Card, ListItem, Row, Screen, SectionTitle, Text } from '../../ui/kit';

/** Two options side by side; the chosen one is filled. */
function Choice({ options, value, onChange }: { options: { value: string; label: string }[]; value: string; onChange: (value: string) => void }) {
  return (
    <View style={styles.pair} accessibilityRole="radiogroup">
      {options.map((o) => (
        <Button key={o.value} label={o.label} compact kind={value === o.value ? 'primary' : 'secondary'} style={styles.flex} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}

export default function SettingsScreen() {
  const t = useT();
  const { language, setLanguage } = useLanguage();
  const router = useRouter();
  const [autoUpload, setAutoUpload] = useState(() => readSettings().autoUpload);

  return (
    <Screen>
      <SectionTitle>{t('settings_language')}</SectionTitle>
      <Card>
        <Choice
          options={[
            { value: 'th', label: 'ไทย' },
            { value: 'en', label: 'English' },
          ]}
          value={language}
          onChange={(v) => setLanguage(v === 'en' ? 'en' : 'th')}
        />
      </Card>

      <SectionTitle>{t('settings_reports')}</SectionTitle>
      <Card>
        <Text variant="heading">{t('settings_auto_upload')}</Text>
        <Text variant="small" muted>
          {t('settings_auto_upload_body')}
        </Text>
        <Choice
          options={[
            { value: 'off', label: t('settings_off') },
            { value: 'on', label: t('settings_on') },
          ]}
          value={autoUpload ? 'on' : 'off'}
          onChange={(v) => {
            const next = v === 'on';
            setAutoUpload(next);
            writeSettings({ ...readSettings(), autoUpload: next });
          }}
        />
      </Card>

      <SectionTitle>{t('settings_about')}</SectionTitle>
      <Card>
        <Row label="Astly Check" value={t('settings_version', { v: Constants.expoConfig?.version ?? '-' })} mono />
        <Row label="Ruleset" value={RULESET_VERSION} mono />
        <Row label="Server" value={API_BASE_URL.replace('https://', '')} mono />
      </Card>

      <SectionTitle>{t('settings_advanced')}</SectionTitle>
      <Card style={{ paddingVertical: 6 }}>
        <ListItem icon={FlaskConical} tone="neutral" title={t('settings_lab')} onPress={() => router.push('/lab')} />
      </Card>
      <Button
        label={t('settings_clear')}
        kind="danger"
        onPress={() =>
          Alert.alert(t('settings_clear_confirm'), t('report_delete_body'), [
            { text: t('common_cancel'), style: 'cancel' },
            { text: t('settings_clear'), style: 'destructive', onPress: () => deleteAllReports() },
          ])
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
