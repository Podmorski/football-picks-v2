import { NextRequest, NextResponse } from 'next/server';

import { GENERIC_LOGIN_ERROR, SIGN_IN_NOT_CONFIGURED, SESSION_COOKIE } from '@/lib/auth/constants';
import { authConfig, validateCredentials } from '@/lib/auth/credentials';
import { safeNextPath } from '@/lib/auth/next-path';
import { createSessionToken, sessionCookieOptions } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const config = authConfig();
  if (!config) {
    return NextResponse.json(
      { error: SIGN_IN_NOT_CONFIGURED },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const length = Number(request.headers.get('content-length') ?? 0);
  if (!Number.isFinite(length) || length > 4096) {
    return NextResponse.json(
      { error: GENERIC_LOGIN_ERROR },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: GENERIC_LOGIN_ERROR },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (!validateCredentials(body.username, body.password)) {
    return NextResponse.json(
      { error: GENERIC_LOGIN_ERROR },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const token = await createSessionToken(config.sessionSecret);
  const response = NextResponse.json(
    { ok: true, next: safeNextPath(body.next) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  response.cookies.set(
    SESSION_COOKIE,
    token,
    sessionCookieOptions(process.env.NODE_ENV === 'production'),
  );
  return response;
}
