import { NextRequest, NextResponse } from 'next/server';

import { SESSION_COOKIE } from '@/lib/auth/constants';
import { clearedSessionCookieOptions } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const response = NextResponse.redirect(new URL('/login/', request.url), 303);
  response.headers.set('Cache-Control', 'no-store');
  response.cookies.set(
    SESSION_COOKIE,
    '',
    clearedSessionCookieOptions(process.env.NODE_ENV === 'production'),
  );
  return response;
}
