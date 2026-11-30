import { File, Paths } from 'expo-file-system';

import type { Language } from '@astly/shared';

export type Settings = {
  language: Language;
  /** Send each finished report to the server without asking. Off by default: uploading is the user's choice. */
  autoUpload: boolean;
};

const DEFAULTS: Settings = { language: 'th', autoUpload: false };

function settingsFile(): File {
  return new File(Paths.document, 'settings.json');
}

/** Synchronous so the first render already has the saved language. */
export function readSettings(): Settings {
  try {
    const file = settingsFile();
    if (!file.exists) return DEFAULTS;
    const parsed = JSON.parse(file.textSync()) as Partial<Settings>;
    return { language: parsed.language === 'en' ? 'en' : 'th', autoUpload: parsed.autoUpload === true };
  } catch {
    return DEFAULTS;
  }
}

export function writeSettings(settings: Settings): void {
  try {
    const file = settingsFile();
    if (!file.exists) file.create();
    file.writeSync(JSON.stringify(settings));
  } catch {
    // Settings are a convenience; failing to save only loses the language choice.
  }
}
