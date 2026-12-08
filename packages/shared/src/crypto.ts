import crypto from 'crypto';

const NONCE_PATTERN = /^[0-9a-fA-F]{64}$/;
const DECIMAL_PATTERN = /^\d+(?:\.\d+)?$/;

/** Generates a cryptographically secure 32-byte hex nonce for replay protection. */
export function generateNonce(): string {
  return crypto.randomBytes(32).toString('hex');
}

/** Computes the SHA-256 hash of a string (used for on-chain origin URL commitments). */
export function hashUrl(url: string): Buffer {
  return crypto.createHash('sha256').update(url.trim()).digest();
}

/**
 * Formats an integer stroop amount as a human-readable decimal string.
 * 1 XLM = 10,000,000 stroops (7 decimals).
 */
export function formatStroops(
  stroops: bigint | string | number,
  decimals: number = 7
): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`Invalid decimals: ${decimals}`);
  }
  const value = toBigInt(stroops);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const factor = 10n ** BigInt(decimals);
  const integerPart = abs / factor;
  const fractionalPart = abs % factor;
  const fractionalStr = fractionalPart
    .toString()
    .padStart(decimals, '0')
    .replace(/0+$/, '');
  const body =
    fractionalStr.length > 0 ? `${integerPart}.${fractionalStr}` : integerPart.toString();
  return negative ? `-${body}` : body;
}

/**
 * Parses a human token amount (e.g. "0.02") into an integer stroop amount.
 * Rejects negative, malformed, or over-precise values instead of silently
 * truncating them.
 */
export function parseStroops(amount: string, decimals: number = 7): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`Invalid decimals: ${decimals}`);
  }
  const trimmed = String(amount).trim();
  if (!DECIMAL_PATTERN.test(trimmed)) {
    throw new Error(`Invalid decimal amount: "${amount}"`);
  }

  const [integerPart, rawFraction = ''] = trimmed.split('.');
  if (rawFraction.length > decimals) {
    throw new Error(
      `Amount "${amount}" has more than ${decimals} decimal places`
    );
  }

  const factor = 10n ** BigInt(decimals);
  const fraction = rawFraction.padEnd(decimals, '0');
  return BigInt(integerPart) * factor + BigInt(fraction || '0');
}

/** Returns true if `nonce` is exactly 32 bytes encoded as 64 hex characters. */
export function isValidNonce(nonce: unknown): nonce is string {
  return typeof nonce === 'string' && NONCE_PATTERN.test(nonce);
}

/** Returns true if `value` looks like a Stellar account (G...) or contract (C...) address. */
export function isStellarAddress(value: unknown): value is string {
  return typeof value === 'string' && /^[GC][A-Z2-7]{55}$/.test(value);
}

/** Decodes a 64-character hex string into a 32-byte Uint8Array. */
export function hexToBytes(hex: string): Uint8Array {
  if (!isValidNonce(hex)) {
    throw new Error('Expected a 64-character hex string');
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Encodes a byte array as a lowercase hex string. */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toBigInt(value: bigint | string | number): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new Error(`Expected an integer amount, received ${value}`);
    }
    return BigInt(value);
  }
  if (!/^-?\d+$/.test(value.trim())) {
    throw new Error(`Expected an integer amount, received "${value}"`);
  }
  return BigInt(value.trim());
}
