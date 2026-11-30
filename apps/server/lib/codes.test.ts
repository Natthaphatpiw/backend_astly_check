import { describe, expect, it } from "vitest";

import {
  DELETE_CODE_LENGTH,
  SHORT_CODE_LENGTH,
  hashDeleteCode,
  hashImei,
  isDeleteCode,
  isShortCode,
  newDeleteCode,
  newShortCode,
  normalizeCode,
  sameHash,
  sha256Hex,
} from "./codes";

describe("report and delete codes", () => {
  it("makes short codes of 12 unambiguous characters", () => {
    for (let i = 0; i < 200; i++) {
      const code = newShortCode();
      expect(code).toHaveLength(SHORT_CODE_LENGTH);
      expect(code).toMatch(/^[2-9A-HJ-NP-Z]{12}$/);
      expect(isShortCode(code)).toBe(true);
    }
  });

  it("makes delete codes of 24 characters", () => {
    const code = newDeleteCode();
    expect(code).toHaveLength(DELETE_CODE_LENGTH);
    expect(isDeleteCode(code)).toBe(true);
    expect(isShortCode(code)).toBe(false);
  });

  it("does not repeat and uses the whole alphabet", () => {
    const codes = Array.from({ length: 2000 }, newShortCode);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(codes.join("")).size).toBe(32);
  });

  it("accepts a code typed in lower case with spaces or dashes", () => {
    expect(normalizeCode(" abcd-efgh jkmn ")).toBe("ABCDEFGHJKMN");
    expect(isShortCode(normalizeCode("abcd-efgh-jkmn"))).toBe(true);
  });

  it("rejects characters outside the alphabet and wrong lengths", () => {
    expect(isShortCode("ABCDEFGH0KMN")).toBe(false);
    expect(isShortCode("ABCDEFGHIKMN")).toBe(false);
    expect(isShortCode("ABCDEFGHJKM")).toBe(false);
    expect(isShortCode("doesnotexist1")).toBe(false);
  });
});

describe("hashing", () => {
  it("computes SHA-256 as lower-case hex", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("hashes a delete code the same however it was typed", async () => {
    const code = newDeleteCode();
    const hash = await hashDeleteCode(code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(code);
    expect(await hashDeleteCode(` ${code.toLowerCase().replace(/(.{4})/g, "$1-")} `)).toBe(hash);
    expect(await hashDeleteCode(newDeleteCode())).not.toBe(hash);
  });

  it("computes HMAC-SHA-256 for an IMEI (RFC 4231, test case 2)", async () => {
    expect(await hashImei("what do ya want for nothing?", "Jefe")).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  });

  it("gives one device one hash per key, and nothing that contains the IMEI", async () => {
    const imei = "356938035643809";
    const hash = await hashImei(imei, "key-one");
    expect(await hashImei(imei, "key-one")).toBe(hash);
    expect(await hashImei(imei, "key-two")).not.toBe(hash);
    expect(await hashImei("356938035643817", "key-one")).not.toBe(hash);
    expect(hash).not.toBe(await sha256Hex(imei));
    expect(hash).not.toContain(imei);
  });

  it("compares hashes by value", () => {
    expect(sameHash("abcd", "abcd")).toBe(true);
    expect(sameHash("abcd", "abce")).toBe(false);
    expect(sameHash("abcd", "abc")).toBe(false);
  });
});
