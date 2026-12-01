import { createHash, timingSafeEqual } from 'node:crypto';

const MIN_SECRET_LENGTH = 32;

type AuthEnvironment = Record<string, string | undefined>;

export type AuthConfig = { username: string; password: string; sessionSecret: string };

function configuredValue(value: string | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function authConfig(env: AuthEnvironment = process.env): AuthConfig | null {
  const username = configuredValue(env.APP_USERNAME);
  const password = configuredValue(env.APP_PASSWORD);
  const sessionSecret = configuredValue(env.APP_SESSION_SECRET);
  if (!username || !password || !sessionSecret || sessionSecret.length < MIN_SECRET_LENGTH) return null;
  return { username, password, sessionSecret };
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function validateCredentials(
  username: unknown,
  password: unknown,
  env: AuthEnvironment = process.env,
): boolean {
  const config = authConfig(env);
  const suppliedUser = typeof username === 'string' ? username : '';
  const suppliedPassword = typeof password === 'string' ? password : '';
  const userOk = timingSafeEqual(digest(suppliedUser), digest(config?.username ?? ''));
  const passwordOk = timingSafeEqual(digest(suppliedPassword), digest(config?.password ?? ''));
  return Boolean(config) && userOk && passwordOk;
}
