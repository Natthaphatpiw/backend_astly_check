import type { ExpoConfig } from 'expo/config';
import { withAndroidManifest, type ConfigPlugin } from 'expo/config-plugins';

// Apps that lock or manage phones (packages/shared/src/lock-apps.json). Android 11 and later
// only tell an app whether another package is installed when the manifest names it in <queries>.
const lockApps: { apps: { packageName: string }[] } = require('../../packages/shared/src/lock-apps.json');

const withLockAppQueries: ConfigPlugin = (config) =>
  withAndroidManifest(config, (manifestConfig) => {
    const manifest = manifestConfig.modResults.manifest as typeof manifestConfig.modResults.manifest & {
      queries?: { package?: { $: { 'android:name': string } }[] }[];
    };
    const queries = manifest.queries ?? [];
    const block = queries[0] ?? {};
    const existing = new Set((block.package ?? []).map((entry) => entry.$['android:name']));
    block.package = [
      ...(block.package ?? []),
      ...lockApps.apps.filter((app) => !existing.has(app.packageName)).map((app) => ({ $: { 'android:name': app.packageName } })),
    ];
    queries[0] = block;
    manifest.queries = queries;
    return manifestConfig;
  });

// The ios/ and android/ folders are generated from this file by `expo prebuild`.
// Every permission, usage string and entitlement belongs here, never in the native projects.
// "Astly Check" and com.astly.check are working names; change them before the first store upload.

const fonts = '../../node_modules/@expo-google-fonts';
const plexThai = (weight: string) => `${fonts}/ibm-plex-sans-thai/${weight}/IBMPlexSansThai_${weight}.ttf`;
const plexMono = (weight: string) => `${fonts}/ibm-plex-mono/${weight}/IBMPlexMono_${weight}.ttf`;

const config: ExpoConfig = {
  name: 'Astly Check',
  slug: 'astly-check',
  version: '0.3.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'astlycheck',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'com.astly.check',
    supportsTablet: true,
    icon: './assets/expo.icon',
    infoPlist: {
      NSMicrophoneUsageDescription:
        'ใช้ไมโครโฟนวัดเสียงจากลำโพงและการสั่นของเครื่องระหว่างตรวจ เสียงที่อัดถูกลบทันทีหลังวิเคราะห์',
      NSCameraUsageDescription: 'ใช้กล้องตรวจว่าแต่ละเลนส์ส่งภาพ โฟกัสได้ และไม่มีจุดมืด และใช้ทดสอบไฟฉาย',
      NSLocationWhenInUseUsageDescription:
        'ใช้ตรวจว่าตัวรับสัญญาณตำแหน่งทำงาน แอพไม่บันทึกและไม่ส่งพิกัดของคุณ',
      NSBluetoothAlwaysUsageDescription: 'ใช้ตรวจว่า Bluetooth ค้นหาอุปกรณ์รอบตัวได้ แอพไม่เชื่อมต่อกับอุปกรณ์ใด',
      NFCReaderUsageDescription: 'ใช้ตรวจว่า NFC อ่านบัตรหรือแท็กที่คุณแตะได้',
      NSMotionUsageDescription: 'ใช้ตรวจเซ็นเซอร์วัดความเคลื่อนไหวและความกดอากาศ',
    },
    entitlements: {
      'com.apple.developer.nfc.readersession.formats': ['TAG'],
    },
  },
  android: {
    package: 'com.astly.check',
    versionCode: 3,
    adaptiveIcon: {
      backgroundColor: '#FFFFFF',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Each one is requested at the step that needs it, with a one-line reason (docs/plan.md, 9).
    permissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.CAMERA',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.BLUETOOTH_SCAN',
      'android.permission.NEARBY_WIFI_DEVICES',
      'android.permission.ACCESS_WIFI_STATE',
      'android.permission.CHANGE_WIFI_STATE',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.CHANGE_NETWORK_STATE',
      'android.permission.NFC',
      'android.permission.VIBRATE',
      'android.permission.HIGH_SAMPLING_RATE_SENSORS',
      'android.permission.USE_BIOMETRIC',
    ],
    // Added by the Expo template but never used by this app (docs/plan.md, M10).
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#FFFFFF',
        image: './assets/images/splash-icon.png',
        imageWidth: 76,
      },
    ],
    'expo-sharing',
    [
      'expo-local-authentication',
      { faceIDPermission: 'ใช้ Face ID เพื่อตรวจว่าระบบสแกนใบหน้าทำงาน แอพไม่เก็บข้อมูลใบหน้า' },
    ],
    [
      'expo-font',
      {
        android: {
          fonts: [
            {
              fontFamily: 'PlexThai',
              fontDefinitions: [
                { path: plexThai('400Regular'), weight: 400 },
                { path: plexThai('600SemiBold'), weight: 600 },
              ],
            },
            {
              fontFamily: 'PlexMono',
              fontDefinitions: [
                { path: plexMono('400Regular'), weight: 400 },
                { path: plexMono('500Medium'), weight: 500 },
              ],
            },
          ],
        },
        ios: {
          fonts: [plexThai('400Regular'), plexThai('600SemiBold'), plexMono('400Regular'), plexMono('500Medium')],
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default withLockAppQueries(config);
