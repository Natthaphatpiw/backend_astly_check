import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';

import { RULESET_VERSION } from '@astly/shared';

import { useLanguage, useT } from '../i18n/language';
import { deleteAllReports } from '../storage/reports';
import { Button, Card, Row, Screen, Text } from '../ui/kit';
import { API_BASE_URL } from '../config';

export default function SettingsScreen() {
  const t = useT();
  const { language, setLanguage } = useLanguage();
  const router = useRouter();
  return (
    <Screen>
      <Card>
        <Text variant="heading">{t('settings_language')}</Text>
        <View style={styles.pair}>
          <Button label="ไทย" kind={language === 'th' ? 'primary' : 'ghost'} style={styles.flex} onPress={() => setLanguage('th')} />
          <Button label="English" kind={language === 'en' ? 'primary' : 'ghost'} style={styles.flex} onPress={() => setLanguage('en')} />
        </View>
      </Card>
      <Card>
        <Text variant="heading">{t('settings_about')}</Text>
        <Row label="Astly Check" value={t('settings_version', { v: Constants.expoConfig?.version ?? '-' })} mono />
        <Row label="Ruleset" value={RULESET_VERSION} mono />
        <Row label="Server" value={API_BASE_URL.replace('https://', '')} mono />
      </Card>
      <Button label={t('settings_lab')} kind="ghost" onPress={() => router.push('/lab')} />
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
