import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiErrorBody } from '@kotel/shared';
import { TestClient, createTestApp, type TestApp } from './helpers.ts';

/**
 * השרת כפי שהוא רץ ב-Image: מגיש גם את ה-API וגם את קובצי הממשק.
 * הבדיקות כאן מוודאות שהשילוב לא משנה את התנהגות ה-API, ובמיוחד את פורמט השגיאות.
 */

let ctx: TestApp;
let client: TestClient;

beforeAll(async () => {
  const webDir = mkdtempSync(join(tmpdir(), 'kotel-web-'));
  mkdirSync(join(webDir, 'assets'));
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>הכותל</title><div id="root"></div>');
  writeFileSync(join(webDir, 'assets', 'app-abc123.js'), 'console.log("kotel")');
  ctx = await createTestApp({ env: { WEB_DIST_DIR: webDir } });
  client = new TestClient(ctx.app);
  await client.loginAs('dana');
});
afterAll(async () => {
  await ctx.close();
});

describe('שרת שמגיש גם את הממשק', () => {
  it('מגיש את עמוד האפליקציה בלי מטמון', async () => {
    const response = await client.get('/');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('מגיש נכסים עם מטמון קבוע', async () => {
    const response = await client.get('/assets/app-abc123.js');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toContain('immutable');
  });

  it('קישור ישיר לעמוד פנימי מקבל את עמוד האפליקציה', async () => {
    const response = await client.get('/profile');
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('id="root"');
  });

  it('נתיב API שלא קיים מחזיר 404 ב-JSON ולא את עמוד האפליקציה', async () => {
    const response = await client.get('/api/does-not-exist');
    expect(response.statusCode).toBe(404);
    expect(response.json<ApiErrorBody>().error.code).toBe('NOT_FOUND');
  });

  it('אי אפשר לצאת מתיקיית הממשק', async () => {
    const response = await client.get('/assets/..%2f..%2f..%2fpackage.json');
    expect(response.body).not.toContain('"dependencies"');
  });

  it('שגיאות ולידציה מוחזרות בפורמט של המערכת ולא חושפות פרטים פנימיים', async () => {
    const response = await client.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: { nickname: '<script>', avatarKey: 'stone-01' },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json<ApiErrorBody & { statusCode?: number }>();
    expect(body.statusCode).toBeUndefined();
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.fields).toHaveProperty('nickname');
    expect(response.body).not.toContain('pattern');
  });

  it('כינוי תפוס מחזיר שגיאה עם הודעה לשדה', async () => {
    await client.request({ method: 'PATCH', url: '/api/me/profile', payload: { nickname: 'סותת 7', avatarKey: 'stone-01' } });
    const other = new TestClient(ctx.app);
    await other.loginAs('yoav');
    const response = await other.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: { nickname: 'סותת 7', avatarKey: 'stone-02' },
    });
    expect(response.statusCode).toBe(409);
    const body = response.json<ApiErrorBody>();
    expect(body.error.code).toBe('CONFLICT');
    expect(body.error.fields?.nickname).toContain('תפוס');
  });

  it('גוף בקשה שאינו JSON תקין מחזיר שגיאה בפורמט של המערכת', async () => {
    const response = await client.request({
      method: 'PATCH',
      url: '/api/me/profile',
      payload: '{not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<ApiErrorBody>().error.code).toBe('VALIDATION_FAILED');
  });
});
