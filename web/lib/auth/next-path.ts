export const DEFAULT_AUTH_DESTINATION = '/v3';

// Only same-origin application paths are accepted after login. Login, API and
// encoded/backslash variants fall back to the default app page.
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return DEFAULT_AUTH_DESTINATION;
  if (!raw.startsWith('/') || raw.startsWith('//')) return DEFAULT_AUTH_DESTINATION;
  if (raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) return DEFAULT_AUTH_DESTINATION;
  let url: URL;
  try {
    url = new URL(raw, 'https://football-picks.invalid');
  } catch {
    return DEFAULT_AUTH_DESTINATION;
  }
  if (url.origin !== 'https://football-picks.invalid') return DEFAULT_AUTH_DESTINATION;
  if (url.pathname === '/login' || url.pathname.startsWith('/login/')) return DEFAULT_AUTH_DESTINATION;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return DEFAULT_AUTH_DESTINATION;
  return raw;
}
