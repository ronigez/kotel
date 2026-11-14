import { resolve } from 'node:path';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import type { MeDto } from '@kotel/shared';
import { buildApp } from '../src/app.ts';
import type { AuthProvider } from '../src/auth/provider.ts';
import { loadConfig, type AppConfig } from '../src/config/env.ts';
import { createDatabase, type Database } from '../src/db/client.ts';

export const MIGRATIONS_DIR = resolve(import.meta.dirname, '../drizzle');

export const BASE_TEST_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  PGLITE_DATA_DIR: 'memory://',
  PUBLIC_URL: 'http://localhost:3000',
  RATE_LIMIT_MAX: '100000',
  USER_RATE_LIMIT_MAX: '100000',
  MIGRATIONS_DIR,
};

export interface TestApp {
  app: FastifyInstance;
  database: Database;
  config: AppConfig;
  close(): Promise<void>;
}

/** מקים אפליקציה מלאה מול בסיס נתונים מוטמע בזיכרון, עם כל ה-Migrations. */
export async function createTestApp(
  options: { env?: Record<string, string>; authProvider?: AuthProvider; now?: () => Date } = {},
): Promise<TestApp> {
  const config = loadConfig({ ...BASE_TEST_ENV, ...options.env });
  const database = await createDatabase(config.db);
  await database.migrate();
  const app = await buildApp({ config, database, authProvider: options.authProvider, now: options.now });
  return {
    app,
    database,
    config,
    async close() {
      await app.close();
      await database.close();
    },
  };
}

/** דפדפן מדומה: שומר Cookies בין בקשות ושולח את טוקן ה-CSRF. */
export class TestClient {
  readonly cookies = new Map<string, string>();
  csrfToken: string | null = null;

  constructor(private readonly app: FastifyInstance) {}

  async request(options: InjectOptions & { url: string; csrf?: boolean | string }): Promise<LightMyRequestResponse> {
    const { csrf = true, ...injectOptions } = options;
    const headers: Record<string, string> = { ...(injectOptions.headers as Record<string, string> | undefined) };
    if (this.cookies.size > 0) {
      headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    const csrfValue = typeof csrf === 'string' ? csrf : csrf ? this.csrfToken : null;
    if (csrfValue) {
      headers['x-csrf-token'] = csrfValue;
    }
    const response = await this.app.inject({ ...injectOptions, headers });
    for (const cookie of response.cookies) {
      if (cookie.value === '') this.cookies.delete(cookie.name);
      else this.cookies.set(cookie.name, cookie.value);
    }
    return response;
  }

  get(url: string): Promise<LightMyRequestResponse> {
    return this.request({ method: 'GET', url });
  }

  /** מתחבר כמשתמש דמה במצב הפיתוח ומחזיר את פרטי המשתמש. */
  async loginAs(persona: string, returnTo?: string): Promise<{ me: MeDto; landedOn: string }> {
    const start = await this.get(`/api/auth/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`);
    const devLoginUrl = new URL(start.headers.location as string, 'http://localhost');
    const state = devLoginUrl.searchParams.get('state')!;
    const callback = await this.get(`/api/auth/callback?state=${encodeURIComponent(state)}&persona=${persona}`);
    const me = await this.me();
    return { me, landedOn: callback.headers.location as string };
  }

  async me(): Promise<MeDto> {
    const response = await this.get('/api/me');
    if (response.statusCode !== 200) {
      throw new Error(`/api/me החזיר ${response.statusCode}: ${response.body}`);
    }
    const me = response.json<MeDto>();
    this.csrfToken = me.csrfToken;
    return me;
  }
}
