import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, AuditPageDto, AuthConfigDto, MeDto } from '@kotel/shared';
import { sanitizeReturnTo } from '../src/auth/auth-service.ts';
import type { AuthProvider, AuthenticatedIdentity } from '../src/auth/provider.ts';
import { readClaimPath, resolveRole } from '../src/auth/roles.ts';
import { sessions, users } from '../src/db/schema.ts';
import { TestClient, createTestApp, type TestApp } from './helpers.ts';

let ctx: TestApp;
let client: TestClient;

beforeEach(async () => {
  ctx = await createTestApp();
  client = new TestClient(ctx.app);
});
afterEach(async () => {
  await ctx.close();
});

function errorCode(body: string): string {
  return (JSON.parse(body) as ApiErrorBody).error.code;
}

describe('גישה בלי התחברות', () => {
  it('נתיב מוגן מחזיר 401', async () => {
    const response = await client.get('/api/me');
    expect(response.statusCode).toBe(401);
    expect(errorCode(response.body)).toBe('UNAUTHENTICATED');
  });

  it('נתיב API שלא קיים סגור כברירת מחדל ולא חושף מידע', async () => {
    const response = await client.get('/api/not-a-real-route');
    expect(response.statusCode).toBe(401);
  });

  it('נקודות הבדיקה והגדרות ההזדהות פתוחות', async () => {
    expect((await client.get('/api/health/live')).statusCode).toBe(200);
    expect((await client.get('/api/health/ready')).statusCode).toBe(200);
    const config = (await client.get('/api/auth/config')).json<AuthConfigDto>();
    expect(config.mode).toBe('dev');
    expect(config.devPersonas.map((persona) => persona.id)).toContain('noa');
    expect(config.temporaryStorage).toBe(true);
  });

  it('disables sign-in and reports setup status when auth is not configured', async () => {
    const setupApp = await createTestApp({ env: { AUTH_MODE: 'setup' } });
    try {
      const setupClient = new TestClient(setupApp.app);
      const config = (await setupClient.get('/api/auth/config')).json<AuthConfigDto>();
      expect(config.mode).toBe('setup');
      expect(config.devPersonas).toEqual([]);
      expect((await setupClient.get('/api/auth/login')).headers.location).toBe('/login?error=setup_required');
    } finally {
      await setupApp.close();
    }
  });

  it('מחזיר כותרות אבטחה, כולל CSP בלי מקורות חיצוניים', async () => {
    const response = await client.get('/api/health/live');
    const csp = response.headers['content-security-policy'] as string;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('http');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('התחברות', () => {
  it('משתמש חדש מתחבר ומקבל דרגה ראשונה', async () => {
    const { me, landedOn } = await client.loginAs('dana');
    expect(landedOn).toBe('/');
    expect(me.realName).toBe('דנה לוי');
    expect(me.role).toBe('user');
    expect(me.needsOnboarding).toBe(true);
    expect(me.nickname).toBeNull();
    expect(me.points).toBe(0);
    expect(me.rank).toEqual({ level: 1, name: 'אבן קטנה', minPoints: 0 });
    expect(me.nextRank?.name).toBe('חוצב מתחיל');
    expect(me.pointsToNextRank).toBe(20);
  });

  it('ה-Cookie הוא httpOnly ו-SameSite, והטוקן לא נשמר בבסיס הנתונים', async () => {
    const start = await client.get('/api/auth/login');
    const state = new URL(start.headers.location as string, 'http://localhost').searchParams.get('state')!;
    const callback = await client.get(`/api/auth/callback?state=${state}&persona=dana`);
    const cookie = callback.cookies.find((candidate) => candidate.name === 'kotel_sid')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
    expect(cookie.path).toBe('/');

    const rows = await ctx.database.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toBe(cookie.value);
    expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('חבר בקבוצת המנהלים מקבל תפקיד מנהל', async () => {
    const { me } = await client.loginAs('noa');
    expect(me.role).toBe('admin');
  });

  it('התחברות חוזרת מעדכנת את אותו משתמש ולא יוצרת כפילות', async () => {
    const first = await client.loginAs('dana');
    const second = await new TestClient(ctx.app).loginAs('dana');
    expect(second.me.id).toBe(first.me.id);
    expect(await ctx.database.db.select().from(users)).toHaveLength(1);
  });

  it('אחרי התחברות חוזרים לעמוד המבוקש, אבל רק לנתיב פנימי', async () => {
    expect((await client.loginAs('dana', '/admin/audit')).landedOn).toBe('/admin/audit');
    expect((await new TestClient(ctx.app).loginAs('yoav', 'https://evil.example/steal')).landedOn).toBe('/');
    expect((await new TestClient(ctx.app).loginAs('yoav', '//evil.example')).landedOn).toBe('/');
  });

  it('state שגוי נדחה ולא נוצר Session', async () => {
    await client.get('/api/auth/login');
    const callback = await client.get('/api/auth/callback?state=forged&persona=noa');
    expect(callback.headers.location).toBe('/login?error=login_failed');
    expect((await client.get('/api/me')).statusCode).toBe(401);
    expect(await ctx.database.db.select().from(sessions)).toHaveLength(0);
  });

  it('אי אפשר להשתמש באותה חזרה מספק ההזדהות פעמיים', async () => {
    const start = await client.get('/api/auth/login');
    const loginCookie = client.cookies.get('kotel_login')!;
    const state = new URL(start.headers.location as string, 'http://localhost').searchParams.get('state')!;
    const url = `/api/auth/callback?state=${state}&persona=dana`;
    expect((await client.get(url)).headers.location).toBe('/');

    const replay = new TestClient(ctx.app);
    replay.cookies.set('kotel_login', loginCookie);
    expect((await replay.get(url)).headers.location).toBe('/login?error=login_failed');
  });

  it('חזרה בלי תהליך התחברות פתוח נדחית', async () => {
    const callback = await client.get('/api/auth/callback?state=anything&persona=dana');
    expect(callback.headers.location).toBe('/login?error=login_failed');
  });

  it('מגביל את קצב ניסיונות ההתחברות', async () => {
    let last = 0;
    for (let attempt = 0; attempt < 31; attempt += 1) {
      last = (await client.get('/api/auth/login')).statusCode;
    }
    expect(last).toBe(429);
  });
});

describe('CSRF ועדכון פרופיל', () => {
  const profile = { nickname: 'סותת 7', avatarKey: 'stone-03' };

  it('בקשה שמשנה נתונים בלי טוקן CSRF נחסמת', async () => {
    await client.loginAs('dana');
    const missing = await client.request({ method: 'PATCH', url: '/api/me/profile', payload: profile, csrf: false });
    expect(missing.statusCode).toBe(403);
    expect(errorCode(missing.body)).toBe('CSRF_INVALID');

    const wrong = await client.request({ method: 'PATCH', url: '/api/me/profile', payload: profile, csrf: 'forged' });
    expect(wrong.statusCode).toBe(403);
  });

  it('טוקן CSRF של משתמש אחר לא מתקבל', async () => {
    await client.loginAs('dana');
    const other = new TestClient(ctx.app);
    await other.loginAs('yoav');
    const response = await client.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: profile,
      csrf: other.csrfToken!,
    });
    expect(response.statusCode).toBe(403);
  });

  it('בחירת כינוי ואווטאר מסיימת את ההרשמה', async () => {
    await client.loginAs('dana');
    const response = await client.request({ method: 'PATCH', url: '/api/me/profile', payload: profile });
    expect(response.statusCode).toBe(200);
    const me = response.json<MeDto>();
    expect(me.nickname).toBe('סותת 7');
    expect(me.avatarKey).toBe('stone-03');
    expect(me.needsOnboarding).toBe(false);
  });

  it('מחזיר שגיאות לפי שדה כשהקלט לא תקין', async () => {
    await client.loginAs('dana');
    const response = await client.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: { nickname: '<b>x</b>', avatarKey: 'not-an-avatar' },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json<ApiErrorBody>();
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.fields).toHaveProperty('nickname');
    expect(body.error.fields).toHaveProperty('avatarKey');
  });

  it('כינוי תפוס נדחה גם באותיות אחרות', async () => {
    await client.loginAs('dana');
    await client.request({ method: 'PATCH', url: '/api/me/profile', payload: { nickname: 'Builder', avatarKey: 'stone-01' } });

    const other = new TestClient(ctx.app);
    await other.loginAs('yoav');
    const response = await other.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: { nickname: 'BUILDER', avatarKey: 'stone-02' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json<ApiErrorBody>().error.fields).toHaveProperty('nickname');
  });

  it('משתמש יכול לשמור שוב את הכינוי של עצמו', async () => {
    await client.loginAs('dana');
    await client.request({ method: 'PATCH', url: '/api/me/profile', payload: profile });
    const again = await client.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: { ...profile, avatarKey: 'stone-05' },
    });
    expect(again.statusCode).toBe(200);
  });
});

describe('הרשאות מנהל ויומן פעולות', () => {
  it('משתמש רגיל לא יכול לראות את יומן הפעולות', async () => {
    await client.loginAs('dana');
    const response = await client.get('/api/admin/audit');
    expect(response.statusCode).toBe(403);
    expect(errorCode(response.body)).toBe('FORBIDDEN');
  });

  it('מנהל רואה את היומן, כולל התחברויות ועדכוני פרופיל', async () => {
    await client.loginAs('dana');
    await client.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: { nickname: 'בנאי', avatarKey: 'stone-01' },
    });
    const admin = new TestClient(ctx.app);
    await admin.loginAs('noa');

    const page = (await admin.get('/api/admin/audit')).json<AuditPageDto>();
    const actions = page.items.map((item) => item.action);
    expect(actions).toContain('auth.login');
    expect(actions).toContain('profile.updated');
    expect(page.items[0]!.actorRealName).toBe('נועה ברק');
    expect(page.items[0]!.actorRole).toBe('admin');
  });

  it('היומן מחולק לעמודים', async () => {
    const admin = new TestClient(ctx.app);
    await admin.loginAs('noa');
    await new TestClient(ctx.app).loginAs('dana');
    await new TestClient(ctx.app).loginAs('yoav');

    const first = (await admin.get('/api/admin/audit?limit=2')).json<AuditPageDto>();
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = (await admin.get(`/api/admin/audit?limit=2&before=${first.nextCursor}`)).json<AuditPageDto>();
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('התחברות שנכשלה נרשמת ביומן', async () => {
    await client.get('/api/auth/login');
    await client.get('/api/auth/callback?state=forged&persona=noa');
    const admin = new TestClient(ctx.app);
    await admin.loginAs('noa');
    const page = (await admin.get('/api/admin/audit')).json<AuditPageDto>();
    expect(page.items.map((item) => item.action)).toContain('auth.login_failed');
  });
});

describe('התנתקות ותפוגה', () => {
  it('אחרי התנתקות הטוקן הישן לא עובד', async () => {
    await client.loginAs('dana');
    const oldToken = client.cookies.get('kotel_sid')!;
    const logout = await client.request({ method: 'POST', url: '/api/auth/logout' });
    expect(logout.statusCode).toBe(200);
    expect(client.cookies.has('kotel_sid')).toBe(false);

    const stale = new TestClient(ctx.app);
    stale.cookies.set('kotel_sid', oldToken);
    const response = await stale.get('/api/me');
    expect(response.statusCode).toBe(401);
    expect(errorCode(response.body)).toBe('SESSION_EXPIRED');
  });

  it('התנתקות דורשת טוקן CSRF', async () => {
    await client.loginAs('dana');
    const response = await client.request({ method: 'POST', url: '/api/auth/logout', csrf: false });
    expect(response.statusCode).toBe(403);
  });

  it('חשבון שהושבת מנותק מיד ולא יכול להתחבר שוב', async () => {
    const { me } = await client.loginAs('dana');
    await ctx.database.db.update(users).set({ isActive: false }).where(eq(users.id, me.id));

    expect((await client.get('/api/me')).statusCode).toBe(401);

    const again = new TestClient(ctx.app);
    const start = await again.get('/api/auth/login');
    const state = new URL(start.headers.location as string, 'http://localhost').searchParams.get('state')!;
    const callback = await again.get(`/api/auth/callback?state=${state}&persona=dana`);
    expect(callback.headers.location).toBe('/login?error=account_disabled');
  });
});

describe('תפוגת Session לפי זמן', () => {
  it('פג אחרי זמן בלי פעילות, ונשאר פעיל כשיש פעילות', async () => {
    await ctx.close();
    let clock = new Date('2026-11-15T08:00:00Z');
    ctx = await createTestApp({ now: () => clock, env: { SESSION_IDLE_MINUTES: '60', SESSION_TTL_HOURS: '8' } });
    client = new TestClient(ctx.app);
    await client.loginAs('dana');

    clock = new Date('2026-11-15T08:50:00Z');
    expect((await client.get('/api/me')).statusCode).toBe(200);
    clock = new Date('2026-11-15T09:40:00Z');
    expect((await client.get('/api/me')).statusCode).toBe(200);

    clock = new Date('2026-11-15T10:45:00Z');
    const idle = await client.get('/api/me');
    expect(idle.statusCode).toBe(401);
    expect(errorCode(idle.body)).toBe('SESSION_EXPIRED');
  });

  it('פג אחרי הזמן המרבי גם כשיש פעילות רצופה', async () => {
    await ctx.close();
    let clock = new Date('2026-11-15T08:00:00Z');
    ctx = await createTestApp({ now: () => clock, env: { SESSION_IDLE_MINUTES: '60', SESSION_TTL_HOURS: '2' } });
    client = new TestClient(ctx.app);
    await client.loginAs('dana');

    for (const time of ['08:45', '09:30', '09:59']) {
      clock = new Date(`2026-11-15T${time}:00Z`);
      expect((await client.get('/api/me')).statusCode).toBe(200);
    }
    clock = new Date('2026-11-15T10:01:00Z');
    expect((await client.get('/api/me')).statusCode).toBe(401);
  });
});

describe('סנכרון תפקיד מספק ההזדהות', () => {
  it('הסרה מקבוצת המנהלים מבטלת את ההרשאה בהתחברות הבאה ונרשמת ביומן', async () => {
    await ctx.close();
    let groups = ['/Flow-Admins'];
    const provider: AuthProvider = {
      kind: 'oidc',
      async startLogin() {
        return { redirectUrl: '/idp', transient: { state: 's', nonce: null, codeVerifier: null } };
      },
      async completeLogin(): Promise<AuthenticatedIdentity> {
        return { subject: 'u-1', displayName: 'רון', email: null, groups, idToken: null };
      },
      async buildLogoutUrl() {
        return null;
      },
    };
    ctx = await createTestApp({ authProvider: provider });

    const login = async (): Promise<TestClient> => {
      const browser = new TestClient(ctx.app);
      await browser.get('/api/auth/login');
      await browser.get('/api/auth/callback?state=s');
      return browser;
    };

    const asAdmin = await login();
    expect((await asAdmin.me()).role).toBe('admin');

    groups = ['some-other-group'];
    const asUser = await login();
    expect((await asUser.me()).role).toBe('user');
    expect((await asUser.get('/api/admin/audit')).statusCode).toBe(403);

    groups = ['flow-admins'];
    const adminAgain = await login();
    const page = (await adminAgain.get('/api/admin/audit')).json<AuditPageDto>();
    const roleChanges = page.items.filter((item) => item.action === 'auth.role_changed');
    expect(roleChanges).toHaveLength(2);
  });
});

describe('הגבלת קצב למשתמש', () => {
  it('משתמש שחורג מהמכסה נחסם, ומשתמש אחר מאותה כתובת ממשיך לעבוד', async () => {
    await ctx.close();
    ctx = await createTestApp({ env: { USER_RATE_LIMIT_MAX: '10' } });
    const busy = new TestClient(ctx.app);
    await busy.loginAs('dana');
    const other = new TestClient(ctx.app);
    await other.loginAs('yoav');

    let last = 200;
    for (let index = 0; index < 12; index += 1) {
      last = (await busy.get('/api/me')).statusCode;
    }
    expect(last).toBe(429);
    expect((await other.get('/api/me')).statusCode).toBe(200);
    // נקודות הבדיקה של התשתית לא נספרות ולא נחסמות.
    expect((await busy.get('/api/health/ready')).statusCode).toBe(200);
  });
});

describe('פונקציות עזר', () => {
  it('sanitizeReturnTo מקבל רק נתיבים פנימיים', () => {
    expect(sanitizeReturnTo('/requests/12?tab=votes')).toBe('/requests/12?tab=votes');
    expect(sanitizeReturnTo(undefined)).toBe('/');
    expect(sanitizeReturnTo('https://evil.example')).toBe('/');
    expect(sanitizeReturnTo('//evil.example')).toBe('/');
    expect(sanitizeReturnTo('/\\evil.example')).toBe('/');
    expect(sanitizeReturnTo('javascript:alert(1)')).toBe('/');
    expect(sanitizeReturnTo('/api/auth/logout')).toBe('/');
  });

  it('resolveRole מתעלם מלוכסן מוביל ומאותיות גדולות', () => {
    expect(resolveRole(['/Flow-Admins'], ['flow-admins'])).toBe('admin');
    expect(resolveRole(['flow-users'], ['flow-admins'])).toBe('user');
    expect(resolveRole([], ['flow-admins'])).toBe('user');
  });

  it('readClaimPath קורא נתיב מקונן בטוקן', () => {
    const claims = { groups: ['a', 'b'], realm_access: { roles: ['r1'] }, single: 'x', bad: 5 };
    expect(readClaimPath(claims, 'groups')).toEqual(['a', 'b']);
    expect(readClaimPath(claims, 'realm_access.roles')).toEqual(['r1']);
    expect(readClaimPath(claims, 'single')).toEqual(['x']);
    expect(readClaimPath(claims, 'bad')).toEqual([]);
    expect(readClaimPath(claims, 'missing.path')).toEqual([]);
  });
});
