import { Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';

/**
 * Runtime permissions, asked at the step that needs them (docs/plan.md, section 9). On iOS the
 * native probes trigger the system prompts themselves, so these resolve to true there.
 */
const api = Platform.OS === 'android' ? Number(Platform.Version) : 0;

export const PERMISSION_GROUPS = {
  location: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
  bluetooth: api >= 31 ? ['android.permission.BLUETOOTH_SCAN'] : [],
  nearbyWifi: api >= 33 ? ['android.permission.NEARBY_WIFI_DEVICES'] : [],
  microphone: ['android.permission.RECORD_AUDIO'],
  camera: ['android.permission.CAMERA'],
} as const;

export type PermissionGroup = keyof typeof PERMISSION_GROUPS;

/** Requests every permission of the groups at once. Returns which groups were granted. */
export async function requestPermissions(groups: PermissionGroup[]): Promise<Record<PermissionGroup, boolean>> {
  const granted = { location: true, bluetooth: true, nearbyWifi: true, microphone: true, camera: true };
  if (Platform.OS !== 'android') return granted;
  const all = groups.flatMap((g) => PERMISSION_GROUPS[g]) as unknown as Permission[];
  if (all.length === 0) return granted;
  const answers = await PermissionsAndroid.requestMultiple(all);
  for (const group of groups) {
    // Location counts as granted when the precise permission was; coarse alone cannot see satellites.
    const first = PERMISSION_GROUPS[group][0] as Permission | undefined;
    granted[group] = first == null || answers[first] === PermissionsAndroid.RESULTS.GRANTED;
  }
  return granted;
}

export async function hasPermission(group: PermissionGroup): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const first = PERMISSION_GROUPS[group][0] as Permission | undefined;
  return first == null ? true : PermissionsAndroid.check(first);
}

/** Opens a system settings page so the user can switch a radio on. */
export function openSystemSettings(page: 'nfc' | 'bluetooth' | 'wifi' | 'location' | 'app'): void {
  if (Platform.OS !== 'android' || page === 'app') {
    void Linking.openSettings();
    return;
  }
  const actions = {
    nfc: 'android.settings.NFC_SETTINGS',
    bluetooth: 'android.settings.BLUETOOTH_SETTINGS',
    wifi: 'android.settings.WIFI_SETTINGS',
    location: 'android.settings.LOCATION_SOURCE_SETTINGS',
  } as const;
  void Linking.sendIntent(actions[page]).catch(() => Linking.openSettings());
}
