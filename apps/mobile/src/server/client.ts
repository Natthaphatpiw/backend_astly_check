import { File, Paths } from 'expo-file-system';

import {
  ApiErrorSchema,
  PublicConfigSchema,
  UploadReportResponseSchema,
  type InspectionReport,
  type Language,
  type PublicConfig,
  type RemoteReport,
} from '@astly/shared';

import { API_BASE_URL } from '../config';
import { saveReport } from '../storage/reports';

/**
 * Sending a finished report to the server. The app has no account: it signs in anonymously with
 * Supabase Auth to get a token the API can verify, then talks to the API only. It never touches
 * a database table.
 */

/** Why an upload did not happen, as something the screen can explain. */
export type UploadFailure =
  | 'offline'
  | 'not_configured'
  | 'sign_in_disabled'
  | 'sign_in_failed'
  | 'rate_limited'
  | 'rejected'
  | 'server_error';

export class UploadError extends Error {
  constructor(
    readonly reason: UploadFailure,
    detail?: string
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.name = 'UploadError';
  }
}

type AuthSession = { supabaseUrl: string; accessToken: string; refreshToken: string; expiresAtMs: number };

const sessionFile = () => new File(Paths.document, 'auth.json');

function loadSession(): AuthSession | null {
  try {
    const file = sessionFile();
    if (!file.exists) return null;
    const parsed = JSON.parse(file.textSync()) as Partial<AuthSession>;
    if (!parsed.supabaseUrl || !parsed.accessToken || !parsed.refreshToken || typeof parsed.expiresAtMs !== 'number') return null;
    return parsed as AuthSession;
  } catch {
    return null;
  }
}

function saveSession(session: AuthSession | null): void {
  try {
    const file = sessionFile();
    if (session == null) {
      if (file.exists) file.delete();
      return;
    }
    if (!file.exists) file.create();
    file.writeSync(JSON.stringify(session));
  } catch {
    // Losing the session only means signing in anonymously again.
  }
}

async function request(url: string, init: RequestInit, timeoutMs = 20_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    throw new UploadError('offline', error instanceof Error ? error.message : undefined);
  } finally {
    clearTimeout(timer);
  }
}

export async function getServerConfig(): Promise<PublicConfig> {
  const response = await request(`${API_BASE_URL}/api/v1/config`, { headers: { Accept: 'application/json' } }, 10_000);
  if (!response.ok) throw new UploadError(response.status === 404 ? 'not_configured' : 'server_error', `config ${response.status}`);
  const parsed = PublicConfigSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new UploadError('server_error', 'config shape');
  return parsed.data;
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; error_code?: string; msg?: string };

/** Supabase Auth over its REST API: two calls do not justify the whole client library in the app. */
async function authCall(config: { supabaseUrl: string; supabasePublishableKey: string }, path: string, body: unknown): Promise<AuthSession> {
  const response = await request(`${config.supabaseUrl}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabasePublishableKey,
      Authorization: `Bearer ${config.supabasePublishableKey}`,
    },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as TokenResponse;
  if (!response.ok || !json.access_token || !json.refresh_token) {
    const disabled = json.error_code === 'anonymous_provider_disabled' || /anonymous sign-?ins are disabled/i.test(json.msg ?? '');
    throw new UploadError(disabled ? 'sign_in_disabled' : 'sign_in_failed', json.error_code ?? json.msg ?? String(response.status));
  }
  return {
    supabaseUrl: config.supabaseUrl,
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAtMs: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
}

async function accessToken(config: PublicConfig, forceNew = false): Promise<string> {
  if (!config.uploadEnabled || !config.supabaseUrl || !config.supabasePublishableKey) throw new UploadError('not_configured');
  const keys = { supabaseUrl: config.supabaseUrl, supabasePublishableKey: config.supabasePublishableKey };
  const saved = forceNew ? null : loadSession();
  // A session from another project is useless after the server moved.
  const current = saved && saved.supabaseUrl === config.supabaseUrl ? saved : null;
  if (current && current.expiresAtMs - Date.now() > 60_000) return current.accessToken;
  let next: AuthSession;
  if (current) {
    next = await authCall(keys, 'token?grant_type=refresh_token', { refresh_token: current.refreshToken }).catch(() =>
      authCall(keys, 'signup', { data: {}, gotrue_meta_security: {} })
    );
  } else {
    next = await authCall(keys, 'signup', { data: {}, gotrue_meta_security: {} });
  }
  saveSession(next);
  return next.accessToken;
}

async function failure(response: Response): Promise<UploadError> {
  const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));
  const code = parsed.success ? parsed.data.error.code : null;
  const detail = parsed.success ? parsed.data.error.message : String(response.status);
  if (code === 'rate_limited' || response.status === 429) return new UploadError('rate_limited', detail);
  if (code === 'server_not_configured') return new UploadError('not_configured', detail);
  if (code === 'invalid_request' || code === 'forbidden') return new UploadError('rejected', detail);
  if (response.status === 404) return new UploadError('not_configured', 'endpoint missing');
  return new UploadError('server_error', detail);
}

/**
 * Sends the report and saves the link the server answered with next to the local copy.
 * Sending the same report twice is safe: the server returns the copy it already has.
 */
export async function uploadReport(report: InspectionReport, language: Language): Promise<InspectionReport> {
  const config = await getServerConfig();
  // Apple forbids sending storage figures off the device (required-reason API 85F4.1).
  const results = report.device.platform === 'ios' ? report.results.map((r) => (r.testId === 'storage' ? { ...r, metrics: {} } : r)) : report.results;
  const body = JSON.stringify({ report: { ...report, results, remote: null }, language });

  const send = async (token: string) =>
    request(`${API_BASE_URL}/api/v1/inspections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
      body,
    });

  let response = await send(await accessToken(config));
  if (response.status === 401) {
    // The saved session was revoked or belongs to a deleted user: start over once.
    response = await send(await accessToken(config, true));
  }
  if (!response.ok) throw await failure(response);
  const parsed = UploadReportResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new UploadError('server_error', 'response shape');

  const remote: RemoteReport = {
    code: parsed.data.code,
    url: parsed.data.url,
    uploadedAt: parsed.data.uploadedAt,
    expiresAt: parsed.data.expiresAt,
    // A repeat upload does not return the delete code again; keep the one from the first answer.
    deleteCode: parsed.data.deleteCode ?? report.remote?.deleteCode ?? null,
    trustTier: parsed.data.trustTier,
  };
  const updated: InspectionReport = { ...report, remote };
  await saveReport(updated);
  return updated;
}

/** Removes the server copy. The local report stays, without its link. */
export async function deleteRemoteReport(report: InspectionReport): Promise<InspectionReport> {
  if (!report.remote) return report;
  const config = await getServerConfig();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (report.remote.deleteCode) headers['x-delete-code'] = report.remote.deleteCode;
  else headers.Authorization = `Bearer ${await accessToken(config)}`;
  const response = await request(`${API_BASE_URL}/api/v1/inspections/${report.id}`, { method: 'DELETE', headers });
  if (!response.ok && response.status !== 404) throw await failure(response);
  const updated: InspectionReport = { ...report, remote: null };
  await saveReport(updated);
  return updated;
}
