# Astly Check

Inspection app for used phones and tablets (iOS, iPadOS, Android) and its backend.
The approved plan, with the test method for every item and milestones M0–M10, is in `docs/plan.md` (Thai). Read the relevant section before starting a milestone.

## Layout

- `apps/mobile` — Expo SDK 58 app. Screens are routes in `src/app/`. See `apps/mobile/AGENTS.md`.
- `apps/mobile/modules/astly-diagnostics` — the only native code: Swift and Kotlin probes behind one TypeScript contract.
- `apps/server` — Next.js 16 on Vercel: API under `app/api/v1/`, public report page, second-device capture page. See `apps/server/AGENTS.md`.
- `packages/shared` — zod schemas, the test catalogue, the scoring rules (`rules.ts`, the only place a status is decided), the API contract (`api.ts`), the catalogue of lock and management apps (`lock-apps.json`), report wording in Thai and English, and the report HTML, used by both apps.
- `packages/analysis` — signal and image analysis of raw probe recordings (FFT, sweep correlation, distortion, sharpness, dark spots, motion consistency). Runs in Hermes on the phone and in vitest on Node.
- `supabase/migrations` — Postgres schema. RLS denies everything; only the server talks to the database.

## Rules

- Never edit or commit `apps/mobile/ios` or `apps/mobile/android`. `expo prebuild` generates them. Permissions, usage strings and entitlements go in `apps/mobile/app.config.ts`.
- Probes measure and return raw values. No thresholds, scores or pass/fail decisions in Swift or Kotlin; those live in TypeScript and are versioned as rulesets.
- Every probe function exists on both platforms with the same shape, declared in `apps/mobile/modules/astly-diagnostics/src/AstlyDiagnostics.types.ts`. Change the types first, then both implementations.
- `packages/*` must not import React, React Native or Node built-ins. That code runs in Hermes and on the server.
- Add mobile dependencies with `npx expo install <pkg>` from `apps/mobile` so versions match the SDK. Keep `react` at the version pinned in the root `overrides`.
- An inspection must complete with no network. Work that needs the server (LLM, IMEI lookups) runs afterwards and fills the report in later.
- The LLM never decides a measured test. It may add a WARNING; it never grants PASS.
- A result that could not be measured is NOT_TESTED, NOT_SUPPORTED or INCONCLUSIVE. Never a guessed PASS, and never a hardware FAIL for an environmental cause.
- A PASS that depends on what is normal for the model (benchmark speed, spec match, battery capacity, audio quality score) needs a reference profile for that model. Without one, report the raw values with reason `no_reference`. Functional checks against a physical reference (signal detected, gravity, checksum, a tag read) may PASS without one.
- Finding no lock or tampering signal on the device is never a PASS. In the locks group a PASS comes only from the inspector's confirmation or an IMEI provider, and only "ready" is shown in green.
- A package name in `lock-apps.json` must have been seen in a source (Play listing, AOSP, vendor documentation). `apps/mobile/app.config.ts` lists the same file in the manifest `<queries>`; without that entry Android reports the package as not installed.
- The app says what is about to happen before a loud sound, a recording or a camera opening, and offers a way to skip it.
- A report leaves the phone only when the user sends it, or has turned on automatic sending in Settings. Audio and images never leave it.
- Secrets stay on the server. Nothing secret in `EXPO_PUBLIC_*`; the OpenAI key is never in the app.
- Every server environment variable is listed in `apps/server/.env.example`; add it there when code starts reading one. Real values live in `apps/server/.env.local` and in Vercel, never in git.
- The app never queries Supabase tables directly. It signs in anonymously and calls the API.
- No emoji in UI text.
- Expo, React Native and Next.js here are newer than most training data. Check the versioned docs before using an API; both `AGENTS.md` files say where.

## Commands

Run from the repo root.

- `npm install` — install every workspace
- `npm run typecheck` — typecheck every workspace
- `npm test` — unit tests
- `npm run server` — Next.js dev server
- `npm run mobile` — Metro dev server for the development build
- `npm run ios --workspace apps/mobile`, `npm run android --workspace apps/mobile` — build and install the development build (needs Xcode or the Android SDK)
- `npm run apk --workspace apps/mobile` — release APK for sideloading on Android phones, written to `builds/` (needs JDK 17 and the Android SDK)

## Verifying changes

- Pure logic: unit tests, using recorded fixtures where a signal is involved.
- Probes: the Lab screen of a development build on a real device. Simulators have no usable hardware.
- Say plainly what was not verified on a device.
