import { z } from 'zod';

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
