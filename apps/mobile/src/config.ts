/**
 * Public settings baked into the app at build time. Nothing secret belongs here: anything an app
 * contains can be read out of the APK.
 */
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://astlyserver.vercel.app').replace(/\/$/, '');

/** Target of the Wi-Fi and cellular tests (apps/server/app/api/v1/ping). */
export const PING_URL = `${API_BASE_URL}/api/v1/ping`;
