import { mkdirSync, readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { ACHIEVEMENT_KEYS, DEFAULT_ACHIEVEMENTS, DEFAULT_POINT_RULES, DEFAULT_RANKS } from '@kotel/shared';
import type { AppConfig } from '../config/env.ts';
import { acquireDevDatabaseLock } from './dev-lock.ts';
import * as schema from './schema.ts';

/**
 * שכבת החיבור לבסיס הנתונים.
 *
 * ב-production ובכל סביבה עם DATABASE_URL מתחברים ל-PostgreSQL אמיתי.
 * בפיתוח ובבדיקות אפשר להשתמש ב-PGlite, שהוא PostgreSQL מוטמע שרץ בתוך התהליך
 * בלי התקנה ובלי Docker. שני המנועים מקבלים את אותם Migrations ואת אותן שאילתות.
 */

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
/** חיבור רגיל או טרנזקציה פתוחה. שירותים מקבלים אותו כדי שכמה פעולות יוכלו לרוץ באותה טרנזקציה. */
export type DbExecutor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export interface Database {
  db: Db;
  /** בודק שבסיס הנתונים זמין. זורק שגיאה אם לא. */
  ping(): Promise<void>;
  /** מריץ Migrations שטרם רצו וזורע נתוני ברירת מחדל. בטוח להרצה חוזרת ובמקביל. */
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/** מפתח קבוע לנעילה שמבטיחה שרק תהליך אחד מריץ Migrations בכל רגע. */
const MIGRATION_LOCK_KEY = 5_681_203;

async function seedDefaults(db: Db): Promise<void> {
  const existing = await db.select({ level: schema.ranks.level }).from(schema.ranks).limit(1);
  if (existing.length === 0) {
    await db.insert(schema.ranks).values([...DEFAULT_RANKS]).onConflictDoNothing();
  }
  // כללי ניקוד חדשים מתווספים, וערכים שמנהל כבר שינה נשארים כמו שהם.
  const rules = Object.entries(DEFAULT_POINT_RULES).map(([action, rule]) => ({ action, ...rule }));
  await db.insert(schema.pointRules).values(rules).onConflictDoNothing();

  // שמות ותיאורים שמנהל כבר שינה נשארים. רק הישגים חדשים מתווספים.
  await db
    .insert(schema.achievements)
    .values(ACHIEVEMENT_KEYS.map((key, index) => ({ key, ...DEFAULT_ACHIEVEMENTS[key], sortOrder: index })))
    .onConflictDoNothing();

  // אתגרי פתיחה מהאפיון, בהתקנה ראשונה בלבד. מנהל יכול לערוך, להשבית ולהוסיף.
  const anyChallenge = await db.select({ id: schema.challenges.id }).from(schema.challenges).limit(1);
  if (anyChallenge.length === 0) {
    await db.insert(schema.challenges).values([
      { title: 'הצביעו על שלוש בקשות', description: 'עזרו לצוות להבין מה הכי חשוב', metric: 'votes_cast', target: 3 },
      { title: 'העלו רעיון לשיפור Flow', description: 'פתחו הצעה לשיפור', metric: 'suggestions_submitted', target: 1 },
      { title: 'השתתפו בשני דיונים', description: 'הגיבו בשני דיונים שונים', metric: 'threads_joined', target: 2 },
    ]);
  }
}

/**
 * pg_trgm מאפשר חיפוש לפי דמיון טקסט וזיהוי בקשות דומות. מ-PostgreSQL 13 בעל בסיס
 * הנתונים יכול להתקין אותו בעצמו. אם ההתקנה נחסמה, המערכת ממשיכה לעבוד עם חיפוש פשוט.
 */
async function tryEnableTrigram(db: Db): Promise<void> {
  try {
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
  } catch {
    // אין הרשאה. ה-DBA יכול להתקין את התוסף ידנית, והמערכת תזהה אותו בעלייה הבאה.
  }
}

async function createPostgresDatabase(config: AppConfig['db']): Promise<Database> {
  const { default: pg } = await import('pg');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const { migrate } = await import('drizzle-orm/node-postgres/migrator');

  const ca = config.caCertPath ? readFileSync(config.caCertPath, 'utf8') : undefined;
  const ssl =
    config.ssl === 'disable'
      ? false
      : config.ssl === 'require'
        ? { rejectUnauthorized: false }
        : { rejectUnauthorized: true, ca };

  const pool = new pg.Pool({
    connectionString: config.url!,
    max: config.poolMax,
    ssl,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  const db = drizzle(pool, { schema });

  return {
    db,
    async ping() {
      await pool.query('SELECT 1');
    },
    async migrate() {
      const client = await pool.connect();
      try {
        // כמה עותקים של האפליקציה יכולים לעלות יחד. הנעילה גורמת להם לחכות זה לזה.
        await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
        try {
          const lockedDb = drizzle(client, { schema });
          await migrate(lockedDb, { migrationsFolder: config.migrationsDir });
          await seedDefaults(lockedDb);
          await tryEnableTrigram(lockedDb);
        } finally {
          await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
        }
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

async function createPgliteDatabase(config: AppConfig['db']): Promise<Database> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');

  const { pg_trgm: pgTrgm } = await import('@electric-sql/pglite/contrib/pg_trgm');

  const inMemory = config.pgliteDataDir.startsWith('memory://');
  let releaseLock: () => void = () => {};
  if (!inMemory) {
    // הנעילה נתפסת לפני שנוגעים בתיקייה, כדי ששרת שני לא יפגום בנתונים.
    releaseLock = acquireDevDatabaseLock(config.pgliteDataDir);
    mkdirSync(config.pgliteDataDir, { recursive: true });
  }
  const client = new PGlite(config.pgliteDataDir, { extensions: { pg_trgm: pgTrgm } });
  try {
    await client.waitReady;
  } catch (cause) {
    releaseLock();
    // קורה כששני עותקים של השרת פותחים את אותה תיקייה, או אחרי סגירה בכוח באמצע כתיבה.
    throw new Error(
      [
        'The local PGlite database could not be opened.',
        '1. Check that another server instance is not using it (for example, another terminal running npm run dev).',
        `2. If the problem persists, remove ${config.pgliteDataDir} and restart. It contains only local application data.`,
      ].join('\n'),
      { cause },
    );
  }
  const db = drizzle(client, { schema });

  return {
    db,
    async ping() {
      await db.execute(sql`SELECT 1`);
    },
    async migrate() {
      await migrate(db, { migrationsFolder: config.migrationsDir });
      await seedDefaults(db);
      await tryEnableTrigram(db);
    },
    async close() {
      await client.close();
      releaseLock();
    },
  };
}

export async function createDatabase(config: AppConfig['db']): Promise<Database> {
  return config.driver === 'postgres' ? createPostgresDatabase(config) : createPgliteDatabase(config);
}
