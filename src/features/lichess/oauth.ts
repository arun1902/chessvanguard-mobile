import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';

WebBrowser.maybeCompleteAuthSession();

const LICHESS_AUTH_URL = 'https://lichess.org/oauth';
const CLIENT_ID = 'chessvanguard-academy';
const VERIFIER_KEY = 'lichess_pkce_verifier';
const STATE_KEY = 'lichess_pkce_state';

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
  return base64.replace(/\+/g, '-').replace(/\//g, '_');
}

export async function generateCodeVerifier(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(48);
  return toBase64Url(bytes);
}

export async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }
  );
  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getLichessRedirectUri() {
  return Linking.createURL('lichess-callback');
}

export async function startLichessOAuth(): Promise<{
  code: string;
  codeVerifier: string;
  redirectUri: string;
} | null> {
  const redirectUri = getLichessRedirectUri();
  const verifier = await generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  const stateBytes = await Crypto.getRandomBytesAsync(24);
  const state = toBase64Url(stateBytes);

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
