import type { ExpoConfig } from 'expo/config';

// The ios/ and android/ folders are generated from this file by `expo prebuild`.
// Every permission, usage string and entitlement belongs here, never in the native projects.
// "Astly Check" and com.astly.check are working names; change them before the first store upload.
const config: ExpoConfig = {
  name: 'Astly Check',
  slug: 'astly-check',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'astlycheck',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'com.astly.check',
    supportsTablet: true,
    icon: './assets/expo.icon',
  },
  android: {
    package: 'com.astly.check',
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#208AEF',
        image: './assets/images/splash-icon.png',
        imageWidth: 76,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
