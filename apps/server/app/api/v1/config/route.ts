import { connection } from "next/server";

import type { PublicConfig } from "@astly/shared";

import { supabasePublicEnv, supabaseServerEnv } from "@/lib/env";
import { json } from "@/lib/http";

// What the app needs to sign in anonymously before it uploads a report. Both values are public
// by design. Read per request, so a change in Vercel shows up without a new app build.
export async function GET() {
  // Without this the handler could be prerendered at build time, when nothing is set.
  await connection();

  const pub = supabasePublicEnv();
  // Upload needs both halves: the app signs in with the publishable key, the server stores with the secret key.
  const uploadEnabled = pub !== null && supabaseServerEnv() !== null;

  const body: PublicConfig = {
    uploadEnabled,
    supabaseUrl: uploadEnabled ? pub.url : null,
    supabasePublishableKey: uploadEnabled ? pub.publishableKey : null,
  };

  return json(body);
}
