import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * טעינת ההגדרות של סביבת ההרצה.
 *
 * כל מה שמשתנה בין הרשת האזרחית לרשת הסגורה מגיע ממשתני סביבה. הקוד וה-Image
 * זהים בשתי הסביבות. אם הגדרה חסרה או שגויה, המערכת עוצרת כבר בעלייה ומפרטת
 * את כל הבעיות, כדי שלא תרוץ עם ערך שגוי.
 */

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`הגדרות הסביבה שגויות:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export interface OidcConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  /** נתיב בתוך הטוקן שמכיל את הקבוצות או התפקידים, למשל groups או realm_access.roles. */
  roleClaimPath: string;
  nameClaim: string;
  useUserinfo: boolean;
  allowInsecureHttp: boolean;
}

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  http: {
    host: string;
    port: number;
    /** הכתובת שבה המשתמשים רואים את המערכת. ממנה נגזרות כתובות ה-Redirect. */
    publicUrl: URL;
    trustProxy: boolean | number;
    /** מספר בקשות מרבי לדקה מכתובת IP אחת. הגנה רחבה מפני הצפה. */
    rateLimitMax: number;
    /** מספר בקשות מרבי לדקה למשתמש מחובר אחד. */
    userRateLimitMax: number;
    /** תיקיית קובצי הממשק הבנויים. null בפיתוח, כש-Vite מגיש אותם. */
    webDistDir: string | null;
  };
  log: { level: string };
  db: {
    driver: 'postgres' | 'pglite';
    url: string | null;
    ssl: 'disable' | 'require' | 'verify-full';
    caCertPath: string | null;
    poolMax: number;
    pgliteDataDir: string;
    runMigrationsOnStart: boolean;
    migrationsDir: string;
  };
  auth: {
    mode: 'oidc' | 'dev';
    /** קבוצות ארגוניות שחבריהן מקבלים הרשאת מנהל Flow. */
    adminGroups: string[];
    oidc: OidcConfig | null;
  };
  session: {
    ttlHours: number;
    idleMinutes: number;
    cookieSecure: boolean;
  };
}

const booleanFlag = z.enum(['true', 'false']).transform((value) => value === 'true');
const optionalText = z
  .string()
  .optional()
  .transform((value) => (value && value.trim() !== '' ? value.trim() : undefined));

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_URL: z.url().default('http://localhost:3000'),
  TRUST_PROXY: z.string().default('false'),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(3000),
  USER_RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(300),
  WEB_DIST_DIR: optionalText,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DB_DRIVER: z.enum(['postgres', 'pglite']).optional(),
  DATABASE_URL: optionalText,
  DB_SSL: z.enum(['disable', 'require', 'verify-full']).default('disable'),
  DB_CA_CERT_PATH: optionalText,
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  PGLITE_DATA_DIR: optionalText,
  RUN_MIGRATIONS_ON_START: booleanFlag.default(true),
  MIGRATIONS_DIR: optionalText,

  AUTH_MODE: z.enum(['oidc', 'dev']).optional(),
  ADMIN_GROUPS: z.string().default('flow-admins'),
  OIDC_ISSUER_URL: optionalText,
  OIDC_CLIENT_ID: optionalText,
  OIDC_CLIENT_SECRET: optionalText,
  OIDC_SCOPES: z.string().default('openid profile email'),
  OIDC_ROLE_CLAIM_PATH: z.string().default('groups'),
  OIDC_NAME_CLAIM: z.string().default('name'),
  OIDC_USE_USERINFO: booleanFlag.default(false),
  OIDC_ALLOW_INSECURE_HTTP: booleanFlag.default(false),

  SESSION_TTL_HOURS: z.coerce.number().min(0.1).max(168).default(8),
  SESSION_IDLE_MINUTES: z.coerce.number().min(1).max(1440).default(60),
  COOKIE_SECURE: booleanFlag.optional(),
});

/** משתנים שאפשר לספק גם כקובץ (Docker/Kubernetes secrets) דרך הסיומת ‎_FILE. */
const SECRET_KEYS = ['DATABASE_URL', 'OIDC_CLIENT_SECRET'] as const;

function resolveSecretFiles(env: NodeJS.ProcessEnv, problems: string[]): NodeJS.ProcessEnv {
  const resolved: NodeJS.ProcessEnv = { ...env };
  for (const key of SECRET_KEYS) {
    const filePath = env[`${key}_FILE`];
    if (!filePath) continue;
    try {
      resolved[key] = readFileSync(filePath, 'utf8').trim();
    } catch {
      problems.push(`${key}_FILE מצביע על קובץ שאי אפשר לקרוא: ${filePath}`);
    }
  }
  return resolved;
}

function firstExistingDir(candidates: string[]): string | null {
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function parseTrustProxy(value: string, problems: string[]): boolean | number {
  if (value === 'true') return true;
  if (value === 'false') return false;
  const hops = Number(value);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  problems.push('TRUST_PROXY צריך להיות true, false או מספר שרתי ה-Proxy שלפני האפליקציה');
  return false;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const problems: string[] = [];
  const parsed = rawSchema.safeParse(resolveSecretFiles(env, problems));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      problems.push(`${issue.path.join('.')}: ${issue.message}`);
    }
    throw new ConfigError(problems);
  }
  const raw = parsed.data;
  const isProduction = raw.NODE_ENV === 'production';
  const cwd = process.cwd();

  const dbDriver = raw.DB_DRIVER ?? (isProduction || raw.DATABASE_URL ? 'postgres' : 'pglite');
  const authMode = raw.AUTH_MODE ?? (isProduction ? 'oidc' : 'dev');
  const publicUrl = new URL(raw.PUBLIC_URL);

  if (dbDriver === 'postgres' && !raw.DATABASE_URL) {
    problems.push('DATABASE_URL חסר. זו כתובת החיבור ל-PostgreSQL');
  }
  if (dbDriver === 'pglite' && isProduction) {
    problems.push('DB_DRIVER=pglite מיועד לפיתוח בלבד ואסור ב-production');
  }
  if (raw.DB_SSL === 'verify-full' && !raw.DB_CA_CERT_PATH && !env.NODE_EXTRA_CA_CERTS) {
    problems.push('DB_SSL=verify-full דורש DB_CA_CERT_PATH או NODE_EXTRA_CA_CERTS עם תעודת ה-CA הארגונית');
  }
  if (raw.DB_CA_CERT_PATH && !existsSync(raw.DB_CA_CERT_PATH)) {
    problems.push(`DB_CA_CERT_PATH מצביע על קובץ שלא קיים: ${raw.DB_CA_CERT_PATH}`);
  }

  if (authMode === 'dev' && isProduction) {
    problems.push('AUTH_MODE=dev מיועד לפיתוח בלבד ואסור ב-production. צריך AUTH_MODE=oidc');
  }
  let oidc: OidcConfig | null = null;
  if (authMode === 'oidc') {
    if (!raw.OIDC_ISSUER_URL) problems.push('OIDC_ISSUER_URL חסר. זו כתובת ה-Realm ב-Keycloak');
    if (!raw.OIDC_CLIENT_ID) problems.push('OIDC_CLIENT_ID חסר');
    if (!raw.OIDC_CLIENT_SECRET) problems.push('OIDC_CLIENT_SECRET חסר (אפשר גם OIDC_CLIENT_SECRET_FILE)');
    if (raw.OIDC_ISSUER_URL && !URL.canParse(raw.OIDC_ISSUER_URL)) {
      problems.push('OIDC_ISSUER_URL אינו כתובת תקינה');
    } else if (raw.OIDC_ISSUER_URL?.startsWith('http://') && !raw.OIDC_ALLOW_INSECURE_HTTP) {
      problems.push('OIDC_ISSUER_URL משתמש ב-http. צריך https, או OIDC_ALLOW_INSECURE_HTTP=true בסביבת פיתוח');
    }
    if (raw.OIDC_ALLOW_INSECURE_HTTP && isProduction) {
      problems.push('OIDC_ALLOW_INSECURE_HTTP אסור ב-production');
    }
    if (raw.OIDC_ISSUER_URL && raw.OIDC_CLIENT_ID && raw.OIDC_CLIENT_SECRET) {
      oidc = {
        issuerUrl: raw.OIDC_ISSUER_URL,
        clientId: raw.OIDC_CLIENT_ID,
        clientSecret: raw.OIDC_CLIENT_SECRET,
        scopes: raw.OIDC_SCOPES,
        roleClaimPath: raw.OIDC_ROLE_CLAIM_PATH,
        nameClaim: raw.OIDC_NAME_CLAIM,
        useUserinfo: raw.OIDC_USE_USERINFO,
        allowInsecureHttp: raw.OIDC_ALLOW_INSECURE_HTTP,
      };
    }
  }

  const adminGroups = raw.ADMIN_GROUPS.split(',')
    .map((group) => group.trim())
    .filter(Boolean);
  if (adminGroups.length === 0) {
    problems.push('ADMIN_GROUPS ריק. בלי קבוצת מנהלים לא יהיה אף מנהל Flow במערכת');
  }

  const cookieSecure = raw.COOKIE_SECURE ?? publicUrl.protocol === 'https:';
  if (isProduction && !cookieSecure) {
    problems.push('ב-production ה-Cookie חייב להיות Secure. צריך PUBLIC_URL עם https');
  }

  // נתיבים יחסיים מפורשים ביחס לתיקיית ההרצה והופכים למוחלטים, כדי שלא יהיו תלויים במי שקורא אותם.
  const migrationsDir = raw.MIGRATIONS_DIR
    ? resolve(cwd, raw.MIGRATIONS_DIR)
    : firstExistingDir([resolve(cwd, 'drizzle'), resolve(cwd, 'apps/server/drizzle')]);
  if (!migrationsDir || !existsSync(migrationsDir)) {
    problems.push('תיקיית ה-Migrations לא נמצאה. אפשר להגדיר אותה ב-MIGRATIONS_DIR');
  }

  const webDistDir = raw.WEB_DIST_DIR
    ? resolve(cwd, raw.WEB_DIST_DIR)
    : isProduction
      ? firstExistingDir([resolve(cwd, 'web'), resolve(cwd, '../web/dist')])
      : null;
  if (webDistDir && !existsSync(webDistDir)) {
    problems.push(`WEB_DIST_DIR מצביע על תיקייה שלא קיימת: ${webDistDir}`);
  }
  if (isProduction && !webDistDir) {
    problems.push('קובצי הממשק לא נמצאו. צריך להגדיר את WEB_DIST_DIR');
  }

  const pgliteDataDir = raw.PGLITE_DATA_DIR
    ? raw.PGLITE_DATA_DIR.startsWith('memory://')
      ? raw.PGLITE_DATA_DIR
      : resolve(cwd, raw.PGLITE_DATA_DIR)
    : resolve(cwd, '.data/pglite');

  const trustProxy = parseTrustProxy(raw.TRUST_PROXY, problems);

  if (problems.length > 0) {
    throw new ConfigError(problems);
  }

  return {
    env: raw.NODE_ENV,
    isProduction,
    http: {
      host: raw.HOST,
      port: raw.PORT,
      publicUrl,
      trustProxy,
      rateLimitMax: raw.RATE_LIMIT_MAX,
      userRateLimitMax: raw.USER_RATE_LIMIT_MAX,
      webDistDir,
    },
    log: { level: raw.LOG_LEVEL },
    db: {
      driver: dbDriver,
      url: raw.DATABASE_URL ?? null,
      ssl: raw.DB_SSL,
      caCertPath: raw.DB_CA_CERT_PATH ?? null,
      poolMax: raw.DB_POOL_MAX,
      pgliteDataDir,
      runMigrationsOnStart: raw.RUN_MIGRATIONS_ON_START,
      migrationsDir: migrationsDir!,
    },
    auth: { mode: authMode, adminGroups, oidc },
    session: {
      ttlHours: raw.SESSION_TTL_HOURS,
      idleMinutes: raw.SESSION_IDLE_MINUTES,
      cookieSecure,
    },
  };
}
