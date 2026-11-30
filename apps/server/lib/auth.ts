import type { SupabaseClient } from "@supabase/supabase-js";

/** Resolves an access token to the user id it belongs to, or null when the token is not valid. */
export type TokenVerifier = (token: string) => Promise<string | null>;

/**
 * Asks Supabase Auth who the token belongs to. The app signs in anonymously, so the user id is
 * the identity of one installation and the owner of the reports it uploads.
 */
export function supabaseTokenVerifier(client: SupabaseClient): TokenVerifier {
  return async (token) => {
    const { data, error } = await client.auth.getUser(token);
    if (error) {
      // 4xx: the token is bad or expired. Anything else is Supabase being unreachable, which
      // must not be reported to the app as "sign in again".
      if (typeof error.status === "number" && error.status >= 400 && error.status < 500) return null;
      throw new Error(`verifying the access token failed: ${error.message}`);
    }
    return data.user?.id ?? null;
  };
}
