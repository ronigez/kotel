import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.ts';
import { BASE_TEST_ENV, MIGRATIONS_DIR } from './helpers.ts';

const PRODUCTION_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  MIGRATIONS_DIR,
  // כל תיקייה קיימת מתאימה כאן. הבדיקה היא של ההגדרות ולא של קובצי הממשק.
  WEB_DIST_DIR: MIGRATIONS_DIR,
  PUBLIC_URL: 'https://kotel.example.internal',
  DATABASE_URL: 'postgres://kotel:secret@db.internal:5432/kotel',
  OIDC_ISSUER_URL: 'https://sso.example.internal/realms/org',
  OIDC_CLIENT_ID: 'kotel',
  OIDC_CLIENT_SECRET: 'client-secret',
};

function problemsOf(env: Record<string, string>): string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}

describe('loadConfig', () => {
  it('בפיתוח עובד בלי שום הגדרה: PGlite והזדהות פיתוח', () => {
    const config = loadConfig(BASE_TEST_ENV);
    expect(config.db.driver).toBe('pglite');
    expect(config.auth.mode).toBe('dev');
    expect(config.session.cookieSecure).toBe(false);
  });

  it('טוען הגדרות production מלאות', () => {
    const config = loadConfig(PRODUCTION_ENV);
    expect(config.isProduction).toBe(true);
    expect(config.db.driver).toBe('postgres');
    expect(config.auth.mode).toBe('oidc');
    expect(config.auth.oidc?.clientId).toBe('kotel');
    expect(config.session.cookieSecure).toBe(true);
    expect(config.auth.adminGroups).toEqual(['flow-admins']);
  });

  it('חוסם הזדהות פיתוח ו-PGlite ב-production', () => {
    const problems = problemsOf({ ...PRODUCTION_ENV, AUTH_MODE: 'dev', DB_DRIVER: 'pglite' });
    expect(problems.some((problem) => problem.includes('AUTH_MODE=dev'))).toBe(true);
    expect(problems.some((problem) => problem.includes('DB_DRIVER=pglite'))).toBe(true);
  });

  it('starts in safe setup mode when production integrations are not configured', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      MIGRATIONS_DIR,
      WEB_DIST_DIR: MIGRATIONS_DIR,
      PUBLIC_URL: 'https://kotel.example.internal',
    });
    expect(config.db.driver).toBe('pglite');
    expect(config.db.pgliteDataDir).toBe('memory://');
    expect(config.auth.mode).toBe('setup');
    expect(config.auth.oidc).toBeNull();
  });

  it('does not require every OIDC value when OIDC mode is selected', () => {
    const config = loadConfig({
      ...BASE_TEST_ENV,
      AUTH_MODE: 'oidc',
      OIDC_ISSUER_URL: 'https://sso.example.internal/realms/org',
    });
    expect(config.auth.mode).toBe('setup');
    expect(config.auth.oidc).toBeNull();
  });

  it('דורש HTTPS ב-production, גם למערכת וגם לספק ההזדהות', () => {
    const problems = problemsOf({
      ...PRODUCTION_ENV,
      PUBLIC_URL: 'http://kotel.example.internal',
      OIDC_ISSUER_URL: 'http://sso.example.internal/realms/org',
    });
    expect(problems.some((problem) => problem.includes('Secure'))).toBe(true);
    expect(problems.some((problem) => problem.includes('OIDC_ISSUER_URL uses HTTP'))).toBe(true);
  });

  it('קורא סודות מקובץ דרך הסיומת ‎_FILE', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kotel-config-'));
    const secretFile = join(dir, 'oidc-secret');
    writeFileSync(secretFile, 'secret-from-file\n');
    const { OIDC_CLIENT_SECRET: _omitted, ...withoutSecret } = PRODUCTION_ENV;
    const config = loadConfig({ ...withoutSecret, OIDC_CLIENT_SECRET_FILE: secretFile });
    expect(config.auth.oidc?.clientSecret).toBe('secret-from-file');
  });

  it('הופך נתיבים יחסיים למוחלטים', () => {
    const config = loadConfig({ ...BASE_TEST_ENV, MIGRATIONS_DIR: 'drizzle', WEB_DIST_DIR: 'drizzle' });
    expect(isAbsolute(config.db.migrationsDir)).toBe(true);
    expect(isAbsolute(config.http.webDistDir!)).toBe(true);
  });

  it('מדווח על תיקיית ממשק שלא קיימת', () => {
    const problems = problemsOf({ ...BASE_TEST_ENV, WEB_DIST_DIR: 'no-such-dir' });
    expect(problems.some((problem) => problem.includes('WEB_DIST_DIR'))).toBe(true);
  });

  it('מפרק את רשימת קבוצות המנהלים', () => {
    const config = loadConfig({ ...BASE_TEST_ENV, ADMIN_GROUPS: ' flow-admins , flow-owners ' });
    expect(config.auth.adminGroups).toEqual(['flow-admins', 'flow-owners']);
  });
});
