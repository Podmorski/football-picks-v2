"""Server-side app authentication contracts."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
SESSION_TS = (ROOT / "web" / "lib" / "auth" / "session.ts").resolve().as_uri()
PATHS_TS = (ROOT / "web" / "lib" / "auth" / "paths.ts").resolve().as_uri()
CREDS_TS = (ROOT / "web" / "lib" / "auth" / "credentials.ts").resolve().as_uri()
NEXT_TS = (ROOT / "web" / "lib" / "auth" / "next-path.ts").resolve().as_uri()
NODE_SCRIPT = r"""
import crypto from 'node:crypto';
const session = await import(process.env.AUTH_SESSION_TS);
const paths = await import(process.env.AUTH_PATHS_TS);
const creds = await import(process.env.AUTH_CREDS_TS);
const nextPath = await import(process.env.AUTH_NEXT_TS);
const secret = crypto.randomBytes(32).toString('hex');
const token = await session.createSessionToken(secret, 1000);
const cookie = session.sessionCookieOptions(false, 1000);
const secureCookie = session.sessionCookieOptions(true, 1000);
const cleared = session.clearedSessionCookieOptions(true);
const env = {
  APP_USERNAME: 'synthetic-user',
  APP_PASSWORD: 'synthetic-password',
  APP_SESSION_SECRET: secret,
};
const safe = ['/v3', '/v3/markets?band=all', '/explore/?x=1', '/', '/v3#card'];
const unsafe = ['https://evil.example', '//evil.example', '/\\\\evil.example', 'v3', '/login', '/login/?next=/x', '/api/login', '', 'x'.repeat(2049), '/v3\nInjected'];
console.log(JSON.stringify({
  valid: Boolean(await session.verifySessionToken(token, secret, 1000)),
  expired: await session.verifySessionToken(token, secret, 1000 + session.SESSION_TTL_SECONDS),
  wrongSecret: await session.verifySessionToken(token, crypto.randomBytes(32).toString('hex'), 1000),
  tampered: await session.verifySessionToken((() => { const parts = token.split('.'); const sig = (parts[1][0] === 'A' ? 'B' : 'A') + parts[1].slice(1); return parts[0] + '.' + sig; })(), secret, 1000),
  malformed: await session.verifySessionToken('not-a-token', secret, 1000),
  cookie,
  secureCookie,
  cleared,
  safe: safe.map((value) => nextPath.safeNextPath(value)),
  unsafe: unsafe.map((value) => nextPath.safeNextPath(value)),
  publicPaths: ['/login', '/login/', '/api/login', '/api/logout', '/favicon.ico', '/_next/static/a.js', '/_next/image/a.png'].map((path) => paths.isPublicPath(path)),
  protectedPaths: ['/', '/v3', '/v3/', '/data/mozzart-prices.json', '/rounds', '/api/private'].map((path) => paths.isProtectedPath(path)),
  credentialsOk: creds.validateCredentials('synthetic-user', 'synthetic-password', env),
  wrongUser: creds.validateCredentials('wrong', 'synthetic-password', env),
  wrongPassword: creds.validateCredentials('synthetic-user', 'wrong', env),
  missingEnv: creds.validateCredentials('synthetic-user', 'synthetic-password', {}),
  shortSecret: creds.authConfig({ APP_USERNAME: 'u', APP_PASSWORD: 'p', APP_SESSION_SECRET: 'short' }),
}));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def auth_runtime() -> dict:
    if NODE is None:
        pytest.skip("node is required for auth runtime contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(
            os.environ,
            AUTH_SESSION_TS=SESSION_TS,
            AUTH_PATHS_TS=PATHS_TS,
            AUTH_CREDS_TS=CREDS_TS,
            AUTH_NEXT_TS=NEXT_TS,
        ),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_credentials_are_server_checked_and_errors_are_generic() -> None:
    out = auth_runtime()
    assert out["credentialsOk"] is True
    assert out["wrongUser"] is False
    assert out["wrongPassword"] is False
    assert out["missingEnv"] is False
    assert out["shortSecret"] is None
    creds = read("web/lib/auth/credentials.ts")
    assert "timingSafeEqual" in creds
    assert "createHash('sha256')" in creds
    route = read("web/app/api/login/route.ts")
    assert route.count("GENERIC_LOGIN_ERROR") >= 3
    assert "console." not in route and "password" not in route.lower().replace("body.password", "")


def test_signed_session_expiry_tamper_and_cookie_flags() -> None:
    out = auth_runtime()
    assert out["valid"] is True
    assert out["expired"] is None
    assert out["wrongSecret"] is None
    assert out["tampered"] is None
    assert out["malformed"] is None
    assert out["cookie"] == {
        "httpOnly": True, "secure": False, "sameSite": "lax", "path": "/",
        "maxAge": 604800, "expires": "1970-01-08T00:16:40.000Z",
    }
    assert out["secureCookie"]["secure"] is True
    assert out["cleared"]["maxAge"] == 0
    assert out["cleared"]["expires"] == "1970-01-01T00:00:00.000Z"


def test_safe_next_paths_reject_open_redirects() -> None:
    out = auth_runtime()
    assert out["safe"] == ["/v3", "/v3/markets?band=all", "/explore/?x=1", "/", "/v3#card"]
    assert out["unsafe"] == ["/v3"] * len(out["unsafe"])


def test_public_and_protected_route_coverage() -> None:
    out = auth_runtime()
    assert out["publicPaths"] == [True] * 7
    assert out["protectedPaths"] == [True] * 6
    proxy = read("web/proxy.ts")
    assert "verifySessionToken" in proxy and "SESSION_COOKIE" in proxy
    assert "login.searchParams.set('next'" in proxy
    assert "matcher:" in proxy and "_next/static" in proxy and "api/login" in proxy
    assert "data" not in proxy.split("matcher:", 1)[1]
    assert "Cache-Control" in proxy and "private, no-store" in proxy


def test_logout_clears_cookie_and_login_hides_app_chrome() -> None:
    route = read("web/app/api/logout/route.ts")
    assert "clearedSessionCookieOptions" in route
    assert "', ''" in route or "SESSION_COOKIE,\n    ''" in route
    assert "303" in route and "'/login/'" in route
    header = read("web/components/SiteHeader.tsx")
    footer = read("web/components/SiteFooter.tsx")
    assert "pathname === '/login'" in header and "return null" in header
    assert "pathname === '/login'" in footer and "return null" in footer
    assert 'action="/api/logout/"' in header and 'method="post"' in header


def test_splash_copy_and_server_mode_boundary() -> None:
    page = read("web/app/login/page.tsx")
    form = read("web/app/login/LoginForm.tsx")
    assert "Football stats app" in page
    assert "Model-based football probabilities" not in page
    assert "Predictions are probabilities, not certainties" not in page
    assert "Data: football-data.co.uk" not in page
    assert 'autoComplete="username"' in form and 'autoComplete="current-password"' in form
    assert 'role="alert"' in form and "aria-live" in form
    assert "Signing in…" in form
    config = read("web/next.config.ts")
    assert "output: 'export'" not in config
    assert "trailingSlash: true" in config


def test_screenshot_flow_uses_server_mode_without_committed_credentials() -> None:
    workflow = read(".github/workflows/screens.yml")
    script = read("web/scripts/screens.mjs")
    assert "npm run start -- -p 4173" in workflow
    assert "python3 -m http.server" not in workflow
    assert "openssl rand -hex" in workflow
    assert "SCREENS_USERNAME" in workflow and "SCREENS_PASSWORD" in workflow
    assert "signIn" in script and "/login/" in script
    assert "admin/admin" not in workflow and "admin/admin" not in script


def test_no_committed_credentials_or_session_secret() -> None:
    tracked = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files"], capture_output=True, text=True, encoding="utf-8", check=True,
    ).stdout.splitlines()
    names = {"web/proxy.ts", "web/lib/auth/credentials.ts", "web/lib/auth/session.ts"}
    scanned = [
        Path(ROOT / name) for name in tracked
        if name.startswith(("web/", "tests/")) and (ROOT / name).suffix in {".ts", ".tsx", ".mjs", ".js"}
    ] + [Path(ROOT / name) for name in names]
    combined = "\n".join(path.read_text(encoding="utf-8", errors="ignore") for path in scanned if path.exists())
    assert "admin/admin" not in combined.lower()
    assert "APP_PASSWORD=admin" not in combined
    assert "APP_SESSION_SECRET=admin" not in combined
