import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { supabaseServerEnv } from "./env";

let cached: { key: string; client: SupabaseClient } | null = null;

/**
 * Supabase client with the secret key, which bypasses row level security: server only.
 * It never holds a user session, so every query runs as the server no matter whose token a
 * request carried. Null when the server is not configured.
 */
export function getSupabase(): SupabaseClient | null {
  const env = supabaseServerEnv();
  if (!env) return null;
  const key = `${env.url}\n${env.secretKey}`;
  if (cached?.key !== key) {
    cached = {
      key,
      client: createClient(env.url, env.secretKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      }),
    };
  }
  return cached.client;
}
