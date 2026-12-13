/**
 * Cryptographic verification module for GLITCH RUNTIME.
 * - SHA-256 integrity hashing for individual files (Web Crypto + pure-JS fallback).
 * - Ed25519 digital signature verification against the embedded trusted public key.
 * - Deterministic canonical JSON serialization for manifest signing & verification.
 */

export function canonicalizeJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalizeJson).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  const parts = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (value[k] === undefined) continue;
    parts.push(JSON.stringify(k) + ':' + canonicalizeJson(value[k]));
  }
  return '{' + parts.join(',') + '}';
}

export function getSignableManifestBytes(manifest) {
  const copy = Object.assign({}, manifest);
  delete copy.signature;
  const canonical = canonicalizeJson(copy);
  return new TextEncoder().encode(canonical);
}

export async function sha256Hex(uint8Array) {
  const bytes = uint8Array instanceof Uint8Array ? uint8Array : new Uint8Array(uint8Array);
  if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return bytesToHex(new Uint8Array(digest));
    } catch (err) {
      // Fall through to pure-JS SHA-256 (e.g. non-secure HTTP Android 6 WebView)
    }
  }
  return pureJsSha256Hex(bytes);
}

export class ReleaseVerifier {
  constructor(trustedPublicKeySpkiBase64, customEd25519Verify = null) {
    this.trustedPublicKeySpkiBase64 = trustedPublicKeySpkiBase64 || '';
    this.customEd25519Verify = customEd25519Verify;
    this._cachedCryptoKey = null;
  }

  async verifyManifestSignature(manifest) {
    if (!manifest || typeof manifest.signature !== 'string' || !manifest.signature) {
      return { valid: false, reason: 'Missing release signature' };
    }
    if (!this.trustedPublicKeySpkiBase64) {
      return { valid: false, reason: 'Trusted public key not configured in runtime' };
    }

    const payloadBytes = getSignableManifestBytes(manifest);
    let sigBytes;
    try {
      sigBytes = base64ToBytes(manifest.signature);
    } catch (err) {
      return { valid: false, reason: 'Malformed base64 signature' };
    }

    if (sigBytes.length !== 64) {
      return { valid: false, reason: 'Invalid Ed25519 signature length' };
    }

    if (typeof this.customEd25519Verify === 'function') {
      try {
        const ok = await this.customEd25519Verify(
          payloadBytes,
          sigBytes,
          this.trustedPublicKeySpkiBase64
        );
        return ok
          ? { valid: true }
          : { valid: false, reason: 'Ed25519 signature verification failed' };
      } catch (err) {
        return { valid: false, reason: 'Signature verifier error: ' + err.message };
      }
    }

    if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.verify) {
      try {
        if (!this._cachedCryptoKey) {
          const spkiBytes = base64ToBytes(this.trustedPublicKeySpkiBase64);
          this._cachedCryptoKey = await crypto.subtle.importKey(
            'spki',
            spkiBytes,
            { name: 'Ed25519' },
            false,
            ['verify']
          );
        }
        const ok = await crypto.subtle.verify(
          { name: 'Ed25519' },
          this._cachedCryptoKey,
          sigBytes,
          payloadBytes
        );
        return ok
          ? { valid: true }
          : { valid: false, reason: 'Ed25519 signature mismatch' };
      } catch (err) {
        return {
          valid: false,
          reason: 'Web Crypto Ed25519 unavailable or verification failed: ' + err.message,
        };
      }
    }

    return { valid: false, reason: 'No Ed25519 verification backend available' };
  }

  async verifyFileIntegrity(bytes, expectedSha256, expectedSize) {
    if (typeof expectedSize === 'number' && bytes.byteLength !== expectedSize) {
      return {
        valid: false,
        reason: `Size mismatch: expected ${expectedSize}, got ${bytes.byteLength}`,
      };
    }
    const actualHash = await sha256Hex(bytes);
    if (actualHash.toLowerCase() !== String(expectedSha256 || '').toLowerCase()) {
      return {
        valid: false,
        reason: `SHA-256 mismatch: expected ${expectedSha256}, got ${actualHash}`,
      };
    }
    return { valid: true, sha256: actualHash };
  }
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    const h = bytes[i].toString(16);
    hex += h.length === 1 ? '0' + h : h;
  }
  return hex;
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

// Compact pure-JS SHA-256 fallback for environments without Web Crypto subtle (e.g. Android 6 HTTP WebView)
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function pureJsSha256Hex(msg) {
  const len = msg.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => outView.setUint32(idx * 4, val, false));
  return bytesToHex(out);
}
