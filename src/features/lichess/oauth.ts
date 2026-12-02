import { makeRedirectUri } from 'expo-auth-session';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';

WebBrowser.maybeCompleteAuthSession();

const LICHESS_AUTH_URL = 'https://lichess.org/oauth';
const CLIENT_ID = 'chessvanguard-academy';
const VERIFIER_KEY = 'lichess_pkce_verifier';
const STATE_KEY = 'lichess_pkce_state';
/** Lichess rejects exotic schemes; reverse-domain is required for native apps. */
const NATIVE_REDIRECT_URI = 'com.chessvanguard.mobile://lichess-callback';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64Url(bytes: Uint8Array): string {
  let base64 = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    base64 += BASE64_ALPHABET[(triplet >> 18) & 63];
    base64 += BASE64_ALPHABET[(triplet >> 12) & 63];
    base64 += i + 1 < bytes.length ? BASE64_ALPHABET[(triplet >> 6) & 63] : '';
    base64 += i + 2 < bytes.length ? BASE64_ALPHABET[triplet & 63] : '';
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesToBase64(bytes: Uint8Array): string {
  let base64 = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    base64 += BASE64_ALPHABET[(triplet >> 18) & 63];
    base64 += BASE64_ALPHABET[(triplet >> 12) & 63];
    base64 += i + 1 < bytes.length ? BASE64_ALPHABET[(triplet >> 6) & 63] : '=';
    base64 += i + 2 < bytes.length ? BASE64_ALPHABET[triplet & 63] : '=';
  }
  return base64;
}

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/** Minimal SHA-256 (no native module). Used when Web Crypto / expo-crypto are unavailable. */
function sha256Bytes(message: string): Uint8Array {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
    0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
    0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
    0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
    0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
    0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
    0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
    0xc67178f2,
  ]);

  const encoder = new TextEncoder();
  const data = encoder.encode(message);
  const bitLen = data.length * 8;
  const withPad = new Uint8Array(((data.length + 9 + 63) & ~63));
  withPad.set(data);
  withPad[data.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < withPad.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

async function sha256Base64(message: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(message));
    return bytesToBase64(new Uint8Array(digest));
  }

  try {
    const Crypto = await import('expo-crypto');
    return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, message, {
      encoding: Crypto.CryptoEncoding.BASE64,
    });
  } catch {
    return bytesToBase64(sha256Bytes(message));
  }
}

export async function generateCodeVerifier(): Promise<string> {
  return toBase64Url(getRandomBytes(48));
}

export async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await sha256Base64(verifier);
  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getLichessRedirectUri() {
  // Expo Go → https://auth.expo.io/... (https is allowed by Lichess)
  // Dev/prod build → com.chessvanguard.mobile://lichess-callback
  return makeRedirectUri({
    scheme: 'com.chessvanguard.mobile',
    path: 'lichess-callback',
    native: NATIVE_REDIRECT_URI,
  });
}

export async function startLichessOAuth(): Promise<{
  code: string;
  codeVerifier: string;
  redirectUri: string;
} | null> {
  const redirectUri = getLichessRedirectUri();
  const verifier = await generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  const state = toBase64Url(getRandomBytes(24));

  await SecureStore.setItemAsync(VERIFIER_KEY, verifier);
  await SecureStore.setItemAsync(STATE_KEY, state);

  const url = new URL(LICHESS_AUTH_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('state', state);
  url.searchParams.set('scope', 'email:read');

  const result = await WebBrowser.openAuthSessionAsync(url.toString(), redirectUri);
  if (result.type !== 'success' || !result.url) return null;

  const returned = Linking.parse(result.url);
  const code = typeof returned.queryParams?.code === 'string' ? returned.queryParams.code : null;
  const returnedState =
    typeof returned.queryParams?.state === 'string' ? returned.queryParams.state : null;
  const expectedState = await SecureStore.getItemAsync(STATE_KEY);
  const storedVerifier = await SecureStore.getItemAsync(VERIFIER_KEY);

  await SecureStore.deleteItemAsync(VERIFIER_KEY);
  await SecureStore.deleteItemAsync(STATE_KEY);

  if (!code || !storedVerifier || !returnedState || returnedState !== expectedState) {
    return null;
  }

  return { code, codeVerifier: storedVerifier, redirectUri };
}
