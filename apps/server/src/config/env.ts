import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Load runtime settings, using safe defaults when optional environment values are absent. */

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export interface OidcConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  /** Claim path containing groups or roles, such as groups or realm_access.roles. */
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
    /** Public application URL used to construct redirect URLs. */
    publicUrl: URL;
    trustProxy: boolean | number;
    /** Maximum requests per minute from one IP address. */
    rateLimitMax: number;
    /** Maximum requests per minute from one authenticated user. */
    userRateLimitMax: number;
    /** Built frontend directory. Null in development, where Vite serves it. */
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
    mode: 'oidc' | 'dev' | 'setup';
    /** Organizational groups whose members receive Flow administrator access. */
    adminGroups: string[];
    /** The first user to log in while no administrator exists becomes one (OIDC mode only). */
    bootstrapFirstAdmin: boolean;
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
  PUBLIC_URL: z.url().optional(),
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

  AUTH_MODE: z.enum(['oidc', 'dev', 'setup']).optional(),
  ADMIN_GROUPS: z.string().default('flow-admins'),
  BOOTSTRAP_FIRST_ADMIN: booleanFlag.default(true),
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

/** Secrets can also be supplied as files (Docker/Kubernetes secrets) with the _FILE suffix. */
const SECRET_KEYS = ['DATABASE_URL', 'OIDC_CLIENT_SECRET'] as const;

function resolveSecretFiles(env: NodeJS.ProcessEnv, problems: string[]): NodeJS.ProcessEnv {
  const resolved: NodeJS.ProcessEnv = { ...env };
  for (const key of SECRET_KEYS) {
    const filePath = env[`${key}_FILE`];
    if (!filePath) continue;
    try {
      resolved[key] = readFileSync(filePath, 'utf8').trim();
    } catch {
      problems.push(`${key}_FILE points to an unreadable file: ${filePath}`);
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
  problems.push('TRUST_PROXY must be true, false, or the number of proxy hops before the application');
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

  const dbDriver = raw.DATABASE_URL && raw.DB_DRIVER !== 'pglite' ? 'postgres' : 'pglite';
  const hasOidcSettings = Boolean(raw.OIDC_ISSUER_URL || raw.OIDC_CLIENT_ID || raw.OIDC_CLIENT_SECRET);
  let authMode = raw.AUTH_MODE ?? (hasOidcSettings ? 'oidc' : isProduction ? 'setup' : 'dev');
  const publicUrl = new URL(raw.PUBLIC_URL ?? (isProduction ? 'https://localhost:3000' : 'http://localhost:3000'));

  if (dbDriver === 'pglite' && isProduction && raw.DB_DRIVER === 'pglite') {
    problems.push('DB_DRIVER=pglite is for development only and cannot be explicitly enabled in production');
  }
  if (dbDriver === 'postgres' && raw.DB_SSL === 'verify-full' && !raw.DB_CA_CERT_PATH && !env.NODE_EXTRA_CA_CERTS) {
    problems.push('DB_SSL=verify-full requires DB_CA_CERT_PATH or NODE_EXTRA_CA_CERTS');
  }
  if (dbDriver === 'postgres' && raw.DB_CA_CERT_PATH && !existsSync(raw.DB_CA_CERT_PATH)) {
    problems.push(`DB_CA_CERT_PATH points to a file that does not exist: ${raw.DB_CA_CERT_PATH}`);
  }

  if (authMode === 'dev' && isProduction) {
    problems.push('AUTH_MODE=dev is for development only and cannot be enabled in production');
  }
  let oidc: OidcConfig | null = null;
  if (authMode === 'oidc') {
    if (raw.OIDC_ISSUER_URL && raw.OIDC_CLIENT_ID && raw.OIDC_CLIENT_SECRET) {
      if (!URL.canParse(raw.OIDC_ISSUER_URL)) {
        problems.push('OIDC_ISSUER_URL must be a valid URL');
      } else if (raw.OIDC_ISSUER_URL.startsWith('http://') && !raw.OIDC_ALLOW_INSECURE_HTTP) {
        problems.push('OIDC_ISSUER_URL uses HTTP; use HTTPS or set OIDC_ALLOW_INSECURE_HTTP=true for development');
      }
      if (raw.OIDC_ALLOW_INSECURE_HTTP && isProduction) {
        problems.push('OIDC_ALLOW_INSECURE_HTTP cannot be enabled in production');
      }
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
    } else {
      authMode = 'setup';
    }
  }

  const configuredAdminGroups = raw.ADMIN_GROUPS.split(',')
    .map((group) => group.trim())
    .filter(Boolean);
  const adminGroups = configuredAdminGroups.length > 0 ? configuredAdminGroups : ['flow-admins'];

  const cookieSecure = raw.COOKIE_SECURE ?? publicUrl.protocol === 'https:';
  if (isProduction && !cookieSecure) {
    problems.push('Production cookies must be Secure; configure PUBLIC_URL with HTTPS');
  }

  // Resolve relative paths from the working directory.
  const migrationsDir = raw.MIGRATIONS_DIR
    ? resolve(cwd, raw.MIGRATIONS_DIR)
    : firstExistingDir([resolve(cwd, 'drizzle'), resolve(cwd, 'apps/server/drizzle')]);
  if (!migrationsDir || !existsSync(migrationsDir)) {
    problems.push('Migration files were not found; configure MIGRATIONS_DIR');
  }

  const webDistDir = raw.WEB_DIST_DIR
    ? resolve(cwd, raw.WEB_DIST_DIR)
    : isProduction
      ? firstExistingDir([resolve(cwd, 'web'), resolve(cwd, '../web/dist'), resolve(cwd, 'apps/web/dist')])
      : null;
  if (webDistDir && !existsSync(webDistDir)) {
    problems.push(`WEB_DIST_DIR points to a directory that does not exist: ${webDistDir}`);
  }

  const pgliteDataDir = raw.PGLITE_DATA_DIR
    ? raw.PGLITE_DATA_DIR.startsWith('memory://')
      ? raw.PGLITE_DATA_DIR
      : resolve(cwd, raw.PGLITE_DATA_DIR)
    : isProduction && !raw.DATABASE_URL
      ? 'memory://'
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
    auth: { mode: authMode, adminGroups, bootstrapFirstAdmin: raw.BOOTSTRAP_FIRST_ADMIN && authMode === 'oidc', oidc },
    session: {
      ttlHours: raw.SESSION_TTL_HOURS,
      idleMinutes: raw.SESSION_IDLE_MINUTES,
      cookieSecure,
    },
  };
}
