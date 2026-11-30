import { z } from 'zod';

import { InspectionReportSchema } from './report';

/**
 * GET /api/v1/ping. Also the target of the Wi-Fi and cellular connectivity tests,
 * so the body stays tiny and carries nothing sensitive.
 */
export const PingResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal('astly-check'),
  time: z.iso.datetime(),
});
export type PingResponse = z.infer<typeof PingResponseSchema>;

/** Every error response of the API has this body. `code` is stable; `message` is for logs. */
export const API_ERROR_CODES = [
  'unauthorized',
  'forbidden',
  'invalid_request',
  'not_found',
  'rate_limited',
  'server_not_configured',
  'server_error',
] as const;
export const ApiErrorSchema = z.object({
  error: z.object({ code: z.enum(API_ERROR_CODES), message: z.string() }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/**
 * GET /api/v1/config. What the app needs to sign in anonymously with Supabase Auth. Both values
 * are public by design (the publishable key only opens what row level security allows, which is
 * nothing); they come from the server so a project can be changed without a new app build.
 */
export const PublicConfigSchema = z.object({
  uploadEnabled: z.boolean(),
  supabaseUrl: z.string().nullable(),
  supabasePublishableKey: z.string().nullable(),
});
export type PublicConfig = z.infer<typeof PublicConfigSchema>;

/**
 * POST /api/v1/inspections, with `Authorization: Bearer <Supabase access token>`.
 * Sends a finished report. The report id is chosen by the app, so sending the same report
 * again returns the copy the server already has instead of creating a second one.
 */
export const UploadReportRequestSchema = z.object({
  report: InspectionReportSchema,
  /** The language the uploader used, for the default language of the public page. */
  language: z.enum(['th', 'en']).default('th'),
});
export type UploadReportRequest = z.infer<typeof UploadReportRequestSchema>;

export const UploadReportResponseSchema = z.object({
  id: z.string(),
  code: z.string(),
  url: z.string(),
  uploadedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  /** Only in the response that created the report. */
  deleteCode: z.string().nullable(),
  trustTier: z.enum(['unverified', 'attested']),
  /** Results the server changed or dropped while checking the upload, as "testId:reason". */
  adjusted: z.array(z.string()),
  /**
   * Earlier reports of the same device on this server, found by a keyed hash of the IMEI.
   * Null when no IMEI was sent or the server has no hashing key.
   */
  imeiHistory: z.object({ earlierReports: z.number().int().min(0), lastAt: z.iso.datetime().nullable() }).nullable(),
});
export type UploadReportResponse = z.infer<typeof UploadReportResponseSchema>;
