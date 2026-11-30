/**
 * Report codes, delete codes and IMEI hashing. Web Crypto only, so the same code runs in the
 * Node runtime on Vercel and in tests.
 */

// 32 symbols, so each character carries exactly 5 bits. No 0/O and no 1/I: a code may be read
// off a printed report and typed by hand.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** 12 x 5 bits = 60 bits: the report link cannot be guessed. */
export const SHORT_CODE_LENGTH = 12;
/** 24 x 5 bits = 120 bits: whoever holds it may delete the report without signing in. */
export const DELETE_CODE_LENGTH = 24;

const SHORT_CODE_PATTERN = new RegExp(`^[${ALPHABET}]{${SHORT_CODE_LENGTH}}$`);
const DELETE_CODE_PATTERN = new RegExp(`^[${ALPHABET}]{${DELETE_CODE_LENGTH}}$`);

function randomCode(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let code = "";
  // 256 is a multiple of 32, so masking a byte gives every symbol the same chance.
  for (const byte of bytes) code += ALPHABET[byte & 31];
  return code;
}

export function newShortCode(): string {
  return randomCode(SHORT_CODE_LENGTH);
}

export function newDeleteCode(): string {
  return randomCode(DELETE_CODE_LENGTH);
}

/** Codes are stored in upper case; accept what people type (lower case, spaces, dashes). */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

export function isShortCode(value: string): boolean {
  return SHORT_CODE_PATTERN.test(value);
}

export function isDeleteCode(value: string): boolean {
  return DELETE_CODE_PATTERN.test(value);
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Only this hash is stored, so a copy of the database cannot be used to delete reports. */
export function hashDeleteCode(code: string): Promise<string> {
  return sha256Hex(normalizeCode(code));
}

/**
 * Keyed hash of an IMEI. An IMEI has too few possible values for a plain hash to hide it, so the
 * key stays on the server; the same device still gives the same hash, which links its reports.
 */
export async function hashImei(imei: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(imei)));
}

/** Compares two hashes without stopping at the first different character. */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
