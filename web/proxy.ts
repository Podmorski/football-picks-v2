import { NextRequest, NextResponse } from 'next/server';

import { SESSION_COOKIE } from './lib/auth/constants';
import { isPublicPath } from './lib/auth/paths';
import { verifySessionToken } from './lib/auth/session';

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const session = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
    process.env.APP_SESSION_SECRET,
  );
  if (session) {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }

  const login = request.nextUrl.clone();
  login.pathname = '/login';
  login.search = '';
  login.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|data(?:/|$)|login(?:/|$)|api/login(?:/|$)|api/logout(?:/|$)).*)'],
};
