import { requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';

import NativeModule from './src/AstlyDiagnosticsModule';

export * from './src/AstlyDiagnostics.types';

/** Thrown when the running binary does not contain the native module. */
export class DiagnosticsUnavailableError extends Error {
  constructor() {
    super(
      'AstlyDiagnostics native module is not in this build. Rebuild the app with ' +
        '`npx expo run:android` or `npm run apk --workspace apps/mobile`.'
    );
    this.name = 'DiagnosticsUnavailableError';
  }
}

export function isDiagnosticsAvailable(): boolean {
  return NativeModule != null;
}

/** The native module, or an error that explains why it is missing. */
export function diagnostics(): NonNullable<typeof NativeModule> {
  if (NativeModule == null) {
    throw new DiagnosticsUnavailableError();
  }
  return NativeModule;
}

/** Reads little-endian float32 samples that a probe returned as bytes. */
export function toFloat32(bytes: Uint8Array | null | undefined): Float32Array {
  if (bytes == null || bytes.byteLength === 0) {
    return new Float32Array(0);
  }
  if (bytes.byteOffset % 4 === 0) {
    return new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
  }
  return new Float32Array(bytes.slice().buffer, 0, Math.floor(bytes.byteLength / 4));
}

/** Encodes mono samples for `runAudioCapture` and `playSignal`. */
export function fromFloat32(samples: Float32Array): Uint8Array {
  return new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
}

let cachedPreview: ComponentType<ViewProps> | null = null;

/**
 * Shows what the lens opened by `cameraOpen` sees. Mount it before calling cameraOpen; the
 * native side attaches the camera to the most recently mounted preview.
 */
export function getCameraPreview(): ComponentType<ViewProps> | null {
  if (NativeModule == null) {
    return null;
  }
  if (cachedPreview == null) {
    cachedPreview = requireNativeView<ViewProps>('AstlyDiagnostics');
  }
  return cachedPreview;
}
