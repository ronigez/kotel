import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LogoutDto } from '@kotel/shared';
import { startFakeIdp, type FakeIdp } from './fake-idp.ts';
import { TestClient, createTestApp, type TestApp } from './helpers.ts';

/**
 * בדיקת תהליך ה-OIDC המלא מול ספק מדומה: אותו קוד שירוץ מול ה-Keycloak
 * ברשת הסגורה, כולל PKCE, אימות חתימה, state ו-nonce.
 */

let idp: FakeIdp;
let ctx: TestApp;
let client: TestClient;

beforeEach(async () => {
  idp = await startFakeIdp();
  ctx = await createTestApp({
    env: {
      AUTH_MODE: 'oidc',
      OIDC_ISSUER_URL: idp.issuer,
      OIDC_CLIENT_ID: idp.clientId,
      OIDC_CLIENT_SECRET: idp.clientSecret,
      OIDC_ALLOW_INSECURE_HTTP: 'true',
      ADMIN_GROUPS: 'flow-admins',
    },
  });
  client = new TestClient(ctx.app);
});
afterEach(async () => {
  await ctx.close();
  await idp.close();
});

async function startLogin(browser: TestClient): Promise<URL> {
  const response = await browser.get('/api/auth/login');
  expect(response.statusCode).toBe(302);
  return new URL(response.headers.location as string);
}

describe('התחברות OIDC', () => {
  it('מפנה לספק עם PKCE, state ו-nonce', async () => {
    const authUrl = await startLogin(client);
    expect(authUrl.href.startsWith(`${idp.issuer}/protocol/openid-connect/auth`)).toBe(true);
    expect(authUrl.searchParams.get('client_id')).toBe('kotel');
    expect(authUrl.searchParams.get('response_type')).toBe('code');
    expect(authUrl.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/callback');
    expect(authUrl.searchParams.get('scope')).toBe('openid profile email');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('code_challenge')).toBeTruthy();
    expect(authUrl.searchParams.get('state')).toBeTruthy();
    expect(authUrl.searchParams.get('nonce')).toBeTruthy();
    // הסוד של הלקוח לעולם לא עובר דרך הדפדפן.
    expect(authUrl.href).not.toContain(idp.clientSecret);
  });

  it('משלים התחברות ויוצר משתמש עם תפקיד מנהל לפי הקבוצה', async () => {
    const authUrl = await startLogin(client);
    const code = idp.issueCode(authUrl.href, {
      sub: 'kc-user-1',
      name: 'מיכל אדמון',
      email: 'michal@example.internal',
      groups: ['/flow-admins', '/everyone'],
    });
    const callback = await client.get(`/api/auth/callback?code=${code}&state=${authUrl.searchParams.get('state')}`);
    expect(callback.headers.location).toBe('/');

    const me = await client.me();
    expect(me.realName).toBe('מיכל אדמון');
    expect(me.role).toBe('admin');
    expect(idp.tokenRequests).toBe(1);
  });

  it('משתמש שאינו בקבוצת המנהלים מקבל תפקיד רגיל', async () => {
    const authUrl = await startLogin(client);
    const code = idp.issueCode(authUrl.href, { sub: 'kc-user-2', name: 'אורי', groups: ['/everyone'] });
    await client.get(`/api/auth/callback?code=${code}&state=${authUrl.searchParams.get('state')}`);
    expect((await client.me()).role).toBe('user');
    expect((await client.get('/api/admin/audit')).statusCode).toBe(403);
  });

  it('דוחה חזרה עם state שגוי בלי לפנות לספק', async () => {
    const authUrl = await startLogin(client);
    const code = idp.issueCode(authUrl.href, { sub: 'kc-user-3', name: 'תוקף' });
    const callback = await client.get(`/api/auth/callback?code=${code}&state=forged-state`);
    expect(callback.headers.location).toBe('/login?error=login_failed');
    expect(idp.tokenRequests).toBe(0);
    expect((await client.get('/api/me')).statusCode).toBe(401);
  });

  it('דוחה טוקן עם nonce שגוי', async () => {
    const authUrl = await startLogin(client);
    const code = idp.issueCode(authUrl.href, { sub: 'kc-user-4', name: 'דן' });
    idp.corruptNextNonce();
    const callback = await client.get(`/api/auth/callback?code=${code}&state=${authUrl.searchParams.get('state')}`);
    expect(callback.headers.location).toBe('/login?error=login_failed');
    expect((await client.get('/api/me')).statusCode).toBe(401);
  });

  it('דוחה קוד שלא הונפק על ידי הספק', async () => {
    const authUrl = await startLogin(client);
    const callback = await client.get(`/api/auth/callback?code=made-up&state=${authUrl.searchParams.get('state')}`);
    expect(callback.headers.location).toBe('/login?error=login_failed');
  });

  it('קוד שנגנב לא עובד בדפדפן אחר, כי ה-PKCE verifier נשאר בשרת', async () => {
    const authUrl = await startLogin(client);
    const code = idp.issueCode(authUrl.href, { sub: 'kc-user-5', name: 'קורבן' });

    const attacker = new TestClient(ctx.app);
    const attackerUrl = await startLogin(attacker);
    const callback = await attacker.get(
      `/api/auth/callback?code=${code}&state=${attackerUrl.searchParams.get('state')}`,
    );
    expect(callback.headers.location).toBe('/login?error=login_failed');
    expect((await attacker.get('/api/me')).statusCode).toBe(401);
  });

  it('התנתקות מחזירה כתובת התנתקות אצל הספק עם id_token_hint', async () => {
    const authUrl = await startLogin(client);
    const code = idp.issueCode(authUrl.href, { sub: 'kc-user-6', name: 'גל' });
    await client.get(`/api/auth/callback?code=${code}&state=${authUrl.searchParams.get('state')}`);
    await client.me();

    const logout = await client.request({ method: 'POST', url: '/api/auth/logout' });
    const logoutUrl = new URL(logout.json<LogoutDto>().redirectUrl!);
    expect(logoutUrl.href.startsWith(`${idp.issuer}/protocol/openid-connect/logout`)).toBe(true);
    expect(logoutUrl.searchParams.get('id_token_hint')).toBeTruthy();
    expect(logoutUrl.searchParams.get('post_logout_redirect_uri')).toBe('http://localhost:3000/login');
    expect((await client.get('/api/me')).statusCode).toBe(401);
  });

  it('כשהספק לא זמין המשתמש מקבל הודעה ולא שגיאת שרת', async () => {
    await idp.close();
    const fresh = await createTestApp({
      env: {
        AUTH_MODE: 'oidc',
        OIDC_ISSUER_URL: idp.issuer,
        OIDC_CLIENT_ID: idp.clientId,
        OIDC_CLIENT_SECRET: idp.clientSecret,
        OIDC_ALLOW_INSECURE_HTTP: 'true',
      },
    });
    try {
      const response = await new TestClient(fresh.app).get('/api/auth/login');
      expect(response.statusCode).toBe(302);
      expect(response.headers.location).toBe('/login?error=provider_unavailable');
      expect((await new TestClient(fresh.app).get('/api/health/ready')).statusCode).toBe(200);
    } finally {
      await fresh.close();
      idp = await startFakeIdp();
    }
  });
});
