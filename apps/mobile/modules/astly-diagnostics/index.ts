import type { HardwareFacts } from './src/AstlyDiagnostics.types';
import NativeModule from './src/AstlyDiagnosticsModule';

export type { HardwareFacts } from './src/AstlyDiagnostics.types';

/** Thrown when the running binary does not contain the native module. */
export class DiagnosticsUnavailableError extends Error {
  constructor() {
    super(
      'AstlyDiagnostics native module is not in this build. Rebuild the development build ' +
        'with `npx expo run:ios` or `npx expo run:android`.'
    );
    this.name = 'DiagnosticsUnavailableError';
  }
}

export function isDiagnosticsAvailable(): boolean {
  return NativeModule != null;
}

export async function getHardwareFacts(): Promise<HardwareFacts> {
  if (NativeModule == null) {
    throw new DiagnosticsUnavailableError();
  }
  const raw = await NativeModule.getHardwareFacts();
  return {
    modelIdentifier: raw.modelIdentifier,
    processorCount: raw.processorCount,
    totalMemoryBytes: raw.totalMemoryBytes,
    totalStorageBytes: raw.totalStorageBytes ?? null,
    socManufacturer: raw.socManufacturer ?? null,
    socModel: raw.socModel ?? null,
    securityPatch: raw.securityPatch ?? null,
    isEmulator: raw.isEmulator,
  };
}
