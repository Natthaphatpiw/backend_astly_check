import { ApiErrorSchema } from "@astly/shared";
import { describe, expect, it } from "vitest";

import { apiError, bearerToken, clientIp, json, noContent, readJsonBody } from "./http";

function post(body: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request("https://check.example/api/v1/inspections", { method: "POST", body, headers });
}

describe("responses", () => {
  it("builds the one error body of the API, never cached", async () => {
    const response = apiError("rate_limited", "Too many uploads.", 429, { "Retry-After": "60" });
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("retry-after")).toBe("60");
    expect(ApiErrorSchema.parse(await response.json())).toEqual({ error: { code: "rate_limited", message: "Too many uploads." } });
  });

  it("never lets a success be cached either", () => {
    expect(json({ ok: true }, 201).headers.get("cache-control")).toBe("no-store");
    const empty = noContent();
    expect(empty.status).toBe(204);
    expect(empty.body).toBeNull();
    expect(empty.headers.get("cache-control")).toBe("no-store");
  });
});

describe("request helpers", () => {
  it("reads a bearer token", () => {
    expect(bearerToken(post("{}", { authorization: "Bearer abc.def.ghi" }))).toBe("abc.def.ghi");
    expect(bearerToken(post("{}", { authorization: "bearer abc" }))).toBe("abc");
    expect(bearerToken(post("{}", { authorization: "Basic abc" }))).toBeNull();
    expect(bearerToken(post("{}", { authorization: "Bearer " }))).toBeNull();
    expect(bearerToken(post("{}"))).toBeNull();
  });

  it("takes the first forwarded address", () => {
    expect(clientIp(post("{}", { "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(post("{}", { "x-real-ip": "203.0.113.8" }))).toBe("203.0.113.8");
    expect(clientIp(post("{}"))).toBe("unknown");
  });

  it("parses a JSON body within the limit", async () => {
    expect(await readJsonBody(post(JSON.stringify({ a: "ทดสอบ" })), 1024)).toEqual({ ok: true, value: { a: "ทดสอบ" } });
  });

  it("refuses a body over the limit, whether or not its length was declared", async () => {
    const big = JSON.stringify({ a: "x".repeat(2000) });
    expect(await readJsonBody(post(big, { "content-length": String(big.length) }), 1024)).toEqual({ ok: false, reason: "too_large" });

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 4; i++) controller.enqueue(new TextEncoder().encode("x".repeat(500)));
        controller.close();
      },
    });
    const streamed = new Request("https://check.example/api", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readJsonBody(streamed, 1024)).toEqual({ ok: false, reason: "too_large" });
  });

  it("reports a body that is not JSON, and a missing body", async () => {
    expect(await readJsonBody(post("{not json"), 1024)).toEqual({ ok: false, reason: "invalid_json" });
    expect(await readJsonBody(new Request("https://check.example/api", { method: "POST" }), 1024)).toEqual({ ok: false, reason: "invalid_json" });
  });
});
