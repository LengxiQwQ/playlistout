/**
 * Pure WebCrypto NetEase `weapi` payload cipher and per-isolate anonymous session manager.
 *
 * Uses zero Node-specific or third-party dependencies so it runs natively on
 * Cloudflare Workers as well as Node 22 test environments.
 */

import { discardResponseBody, fetchControlledUpstream } from '../outbound-http';

const NETEASE_WEAPI_HOSTS: ReadonlySet<string> = new Set(['music.163.com']);

const WEAPI_MODULUS = BigInt(
  '0x00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7',
);
const WEAPI_EXPONENT = 0x10001n;
const WEAPI_PRESET_KEY = '0CoJUm6Qyw8W8jud';
const WEAPI_IV = new TextEncoder().encode('0102030405060708');
const BASE62_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const DEVICE_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ANON_XOR_KEY = '3go8&$8*3*3h0k(2)2';

const SESSION_TTL_MS = 30 * 60 * 1000;
const ANON_FAILURE_COOLDOWN_MS = 60 * 1000;

export interface NeteaseAnonymousSession {
  cookieHeader: string;
  csrfToken: string;
  obtainedAt: number;
}

let cachedSession: NeteaseAnonymousSession | null = null;
let inflightSessionPromise: Promise<NeteaseAnonymousSession | null> | null = null;
let lastHandshakeFailureAt = 0;

function randomAlphabetString(length: number, alphabet: string): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Compact RFC 1321 MD5 digest for NetEase anonymous visitor ID derivation.
 */
function md5Bytes(inputBytes: Uint8Array): Uint8Array {
  const origLenBits = inputBytes.length * 8;
  const paddedLen = (((inputBytes.length + 8) >> 6) + 1) << 6;
  const msg = new Uint8Array(paddedLen);
  msg.set(inputBytes);
  msg[inputBytes.length] = 0x80;

  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, origLenBits >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(origLenBits / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const k = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
  ];

  const m = new Uint32Array(16);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      m[j] = view.getUint32(offset + j * 4, true);
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f = 0;
      let g = 0;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) & 15;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) & 15;
      }
      const temp = d;
      d = c;
      c = b;
      const sum = (a + f + k[i] + m[g]) | 0;
      const shift = s[i];
      const rot = (sum << shift) | (sum >>> (32 - shift));
      b = (b + rot) | 0;
      a = temp;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0 >>> 0, true);
  outView.setUint32(4, b0 >>> 0, true);
  outView.setUint32(8, c0 >>> 0, true);
  outView.setUint32(12, d0 >>> 0, true);
  return out;
}

async function aes128CbcBase64(plaintext: string, keyAscii: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(keyAscii),
    { name: 'AES-CBC' },
    false,
    ['encrypt'],
  );
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: WEAPI_IV },
    cryptoKey,
    encoder.encode(plaintext),
  );
  return uint8ToBase64(new Uint8Array(cipherBuffer));
}

function rsaEncryptReversedKey(secretKeyAscii: string): string {
  const bytes = new TextEncoder().encode(secretKeyAscii);
  let hex = '';
  for (let i = bytes.length - 1; i >= 0; i--) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  const m = BigInt('0x' + hex) % WEAPI_MODULUS;
  let result = 1n;
  let base = m;
  let exp = WEAPI_EXPONENT;
  while (exp > 0n) {
    if ((exp & 1n) === 1n) {
      result = (result * base) % WEAPI_MODULUS;
    }
    exp >>= 1n;
    base = (base * base) % WEAPI_MODULUS;
  }
  return result.toString(16).padStart(256, '0');
}

/**
 * Encrypts a NetEase JSON request object into `params` + `encSecKey` form body.
 */
export async function encryptWeapiPayload(payload: Record<string, unknown>): Promise<string> {
  const jsonText = JSON.stringify(payload);
  const secKey = randomAlphabetString(16, BASE62_ALPHABET);
  const firstPass = await aes128CbcBase64(jsonText, WEAPI_PRESET_KEY);
  const params = await aes128CbcBase64(firstPass, secKey);
  const encSecKey = rsaEncryptReversedKey(secKey);
  return new URLSearchParams({ params, encSecKey }).toString();
}

export function buildAnonymousUsername(): string {
  const deviceId = 'S' + randomAlphabetString(63, DEVICE_ID_ALPHABET);
  const xored = new Uint8Array(deviceId.length);
  for (let i = 0; i < deviceId.length; i++) {
    xored[i] = deviceId.charCodeAt(i) ^ ANON_XOR_KEY.charCodeAt(i % ANON_XOR_KEY.length);
  }
  const digestBase64 = uint8ToBase64(md5Bytes(xored));
  return uint8ToBase64(new TextEncoder().encode(`${deviceId} ${digestBase64}`));
}

function extractResponseCookieMap(headers: Headers): Map<string, string> {
  const map = new Map<string, string>();
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList: string[] =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : (() => {
          const single = headers.get('set-cookie');
          return single ? single.split(/,\s*(?=[A-Za-z0-9_.-]+=)/) : [];
        })();

  for (const entry of rawList) {
    const firstPart = entry.split(';', 1)[0]?.trim();
    if (!firstPart) continue;
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = firstPart.slice(0, eqIndex).trim();
    const val = firstPart.slice(eqIndex + 1).trim();
    if (name && val) {
      map.set(name, val);
    }
  }
  return map;
}

export function invalidateNeteaseAnonymousSession(): void {
  cachedSession = null;
}

export function resetNeteaseAnonymousSessionForTest(): void {
  cachedSession = null;
  inflightSessionPromise = null;
  lastHandshakeFailureAt = 0;
}

/**
 * Acquires or returns a cached anonymous NetEase visitor session (`MUSIC_A`, `NMTID`, `__csrf`).
 * Fails soft (returns `null`) so callers can continue with unauthenticated fallbacks.
 */
export async function getNeteaseAnonymousSession(options?: {
  forceRefresh?: boolean;
  userAgent: string;
  timeoutMs?: number;
}): Promise<NeteaseAnonymousSession | null> {
  const now = Date.now();
  if (!options?.forceRefresh) {
    if (cachedSession && now - cachedSession.obtainedAt < SESSION_TTL_MS) {
      return cachedSession;
    }
    if (lastHandshakeFailureAt > 0 && now - lastHandshakeFailureAt < ANON_FAILURE_COOLDOWN_MS) {
      return null;
    }
  }

  if (inflightSessionPromise) {
    return inflightSessionPromise;
  }

  inflightSessionPromise = (async () => {
    try {
      const body = await encryptWeapiPayload({ username: buildAnonymousUsername() });
      const response = await fetchControlledUpstream(
        'https://music.163.com/weapi/register/anonimous',
        {
          method: 'POST',
          headers: {
            'User-Agent': options?.userAgent || 'Mozilla/5.0',
            Referer: 'https://music.163.com/',
            Origin: 'https://music.163.com',
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: 'os=pc',
          },
          body,
        },
        {
          allowedHosts: NETEASE_WEAPI_HOSTS,
          timeoutMs: options?.timeoutMs ?? 8000,
          label: 'NetEase anonymous session',
        },
      );

      const cookieMap = extractResponseCookieMap(response.headers);
      await discardResponseBody(response);
      const musicA = cookieMap.get('MUSIC_A');
      const nmtid = cookieMap.get('NMTID');
      const csrfToken = cookieMap.get('__csrf') || '';

      if (!response.ok || (!musicA && !nmtid)) {
        lastHandshakeFailureAt = Date.now();
        return null;
      }

      const cookiePairs = ['os=pc'];
      for (const name of ['MUSIC_A', 'NMTID', '__csrf', 'MUSIC_A_T', 'MUSIC_R_T'] as const) {
        const value = cookieMap.get(name);
        if (value) {
          cookiePairs.push(`${name}=${value}`);
        }
      }

      const session: NeteaseAnonymousSession = {
        cookieHeader: cookiePairs.join('; '),
        csrfToken,
        obtainedAt: Date.now(),
      };
      cachedSession = session;
      lastHandshakeFailureAt = 0;
      return session;
    } catch {
      lastHandshakeFailureAt = Date.now();
      return null;
    } finally {
      inflightSessionPromise = null;
    }
  })();

  return inflightSessionPromise;
}
