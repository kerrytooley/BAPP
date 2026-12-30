/**
 * Join-code generation. Codes are how admins resume a survey and surveyors join
 * one, so their format and casing are domain policy — owned here, never invented
 * by a repository backend.
 *
 * Format: fixed-length lowercase alphanumeric. Lookups normalize input to
 * lowercase (and trim), so generating lowercase keeps stored and queried codes
 * consistent across backends. Uniqueness is enforced by the caller (the service)
 * against the backend, since a pure generator can't see existing codes.
 *
 * Codes are credentials, so they come from the platform CSPRNG
 * (`crypto.getRandomValues`: built into Node, installed by the mobile app at
 * startup). There is deliberately no Math.random fallback.
 */

const CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const CODE_LENGTH = 6;
/** Largest multiple of the alphabet size below 256: bytes at or above it are
 *  redrawn so every character is equally likely. */
const UNBIASED_LIMIT = 256 - (256 % CODE_ALPHABET.length);

function randomBytes(count: number): Uint8Array {
  const source = (globalThis as { crypto?: Pick<Crypto, 'getRandomValues'> }).crypto;
  if (!source?.getRandomValues) throw new Error('No secure random number generator is available');
  return source.getRandomValues(new Uint8Array(count));
}

/** Generate a random 6-character lowercase alphanumeric join code. */
export function generateSurveyCode(): string {
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const byte of randomBytes(CODE_LENGTH * 2)) {
      if (byte < UNBIASED_LIMIT && code.length < CODE_LENGTH) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    }
  }
  return code;
}

/** `count` random bytes as lowercase hex (e.g. a survey id nonce). */
export function randomHex(count: number): string {
  return Array.from(randomBytes(count), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Normalize a code entered by a user for comparison against a stored code. */
export function normalizeSurveyCode(code: string): string {
  return code.trim().toLowerCase();
}
