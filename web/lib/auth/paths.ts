const PUBLIC_EXACT = new Set([
  '/login',
  '/api/login',
  '/api/logout',
  '/favicon.ico',
  '/icon.svg',
  '/robots.txt',
  '/manifest.webmanifest',
]);

const PUBLIC_PREFIXES = ['/_next/static/', '/_next/image/'];

function normalized(pathname: string): string {
  if (pathname === '/') return pathname;
  return pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

export function isPublicPath(pathname: string): boolean {
  const path = normalized(pathname);
  if (PUBLIC_EXACT.has(path)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isProtectedPath(pathname: string): boolean {
  return !isPublicPath(pathname);
}
