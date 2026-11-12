/**
 * The probe contract. Every function declared here exists on both platforms with the same
 * shape. Probes return what they measured and nothing else: no thresholds, no scores, no
 * pass/fail. Change this file first, then the Swift and Kotlin implementations.
 */

/**
 * Hardware facts the OS reports that `expo-device` does not expose.
 *
 * iOS note: `totalStorageBytes` comes from a required-reason API declared under reason 85F4.1
 * (display to the person using the device). Apple forbids sending that value, or anything
 * derived from it, off the device. Show it in the app; never put it in an upload.
 */
export type HardwareFacts = {
  /** Raw model code: `hw.machine` on iOS ("iPhone14,2"), `Build.MODEL` on Android ("V2514"). */
  modelIdentifier: string;
  processorCount: number;
  totalMemoryBytes: number;
  /** iOS: the data volume. Android: the /data partition, which is smaller than the advertised size. */
  totalStorageBytes: number | null;
  /** Android 12+ only (`Build.SOC_MANUFACTURER`). */
  socManufacturer: string | null;
  /** Android 12+ only (`Build.SOC_MODEL`). */
  socModel: string | null;
  /** Android only (`Build.VERSION.SECURITY_PATCH`), for example "2026-09-01". */
  securityPatch: string | null;
  /** True on the iOS Simulator or an Android emulator, where hardware readings mean nothing. */
  isEmulator: boolean;
};
