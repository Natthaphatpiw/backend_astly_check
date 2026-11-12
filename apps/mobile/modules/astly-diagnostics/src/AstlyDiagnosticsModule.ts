import { NativeModule, requireOptionalNativeModule } from 'expo';

/** What the native side sends before normalisation: optional values may be null or missing. */
export type NativeHardwareFacts = {
  modelIdentifier: string;
  processorCount: number;
  totalMemoryBytes: number;
  totalStorageBytes?: number | null;
  socManufacturer?: string | null;
  socModel?: string | null;
  securityPatch?: string | null;
  isEmulator: boolean;
};

declare class AstlyDiagnosticsNativeModule extends NativeModule {
  getHardwareFacts(): Promise<NativeHardwareFacts>;
}

// Optional lookup: the module is missing from Expo Go and from a development build made
// before the module was added. Importing must not crash the app in those cases.
export default requireOptionalNativeModule<AstlyDiagnosticsNativeModule>('AstlyDiagnostics');
