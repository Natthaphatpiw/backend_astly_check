import { connection } from "next/server";

import type { PingResponse } from "@astly/shared";

// Target of the app's Wi-Fi and cellular connectivity tests. It has to be answered by the
// server on every request: a response served from a cache would report a link that is down as up.
export async function GET() {
  await connection();

  const body: PingResponse = {
    ok: true,
    service: "astly-check",
    time: new Date().toISOString(),
  };

  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
