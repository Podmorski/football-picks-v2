import { SESSION_COOKIE, SESSION_TTL_SECONDS } from './constants.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MIN_SECRET_LENGTH = 32;

export type SessionPayload = { v: 1; sub: 'admin'; iat: number; exp: number };

export type SessionCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  maxAge: number;
  expires: Date;
};

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'],
  );
}

export function sessionCookieOptions(secure: boolean, nowSeconds = Math.floor(Date.now() / 1000)): SessionCookieOptions {
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    expires: new Date((nowSeconds + SESSION_TTL_SECONDS) * 1000),
  };
}

export function clearedSessionCookieOptions(secure: boolean): SessionCookieOptions {
  return {
    ...sessionCookieOptions(secure, 0),
    maxAge: 0,
    expires: new Date(0),
  };
}

export async function createSessionToken(
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (secret.length < MIN_SECRET_LENGTH) throw new Error('session secret is too short');
  const payload: SessionPayload = {
    v: 1,
    sub: 'admin',
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS,
  };
  const encoded = base64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(encoded));
  return `${encoded}.${base64Url(new Uint8Array(signature))}`;
}

export async function verifySessionToken(
  token: string | undefined | null,
  secret: string | undefined | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  if (!token || !secret || secret.length < MIN_SECRET_LENGTH || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const payloadBytes = fromBase64Url(parts[0]);
  const signatureBytes = fromBase64Url(parts[1]);
  if (!payloadBytes || !signatureBytes) return null;
  try {
    const valid = await crypto.subtle.verify(
      'HMAC', await hmacKey(secret), signatureBytes, encoder.encode(parts[0]),
    );
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(payloadBytes)) as Partial<SessionPayload>;
    if (payload.v !== 1 || payload.sub !== 'admin') return null;
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return null;
    if (!Number.isInteger(payload.iat) || !Number.isInteger(payload.exp)) return null;
    if (payload.exp <= nowSeconds || payload.iat > nowSeconds + 60) return null;
    return payload as SessionPayload;
  } catch {
    return null;
  }
}

export { SESSION_COOKIE, SESSION_TTL_SECONDS };
