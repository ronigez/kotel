import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const database = await createDatabase(config.db);

  if (config.db.runMigrationsOnStart) {
    await database.migrate();
  }

  const app = await buildApp({ config, database });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'השרת נסגר');
    try {
      // קודם מסיימים בקשות פתוחות, ורק אחר כך סוגרים את החיבור לבסיס הנתונים.
      await app.close();
      await database.close();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, 'הסגירה נכשלה');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: config.http.host, port: config.http.port });
  app.log.info(
    { authMode: config.auth.mode, dbDriver: config.db.driver, publicUrl: config.http.publicUrl.href },
    'הכותל עלה',
  );
}

main().catch((error: unknown) => {
  // שגיאת הגדרות מודפסת כרשימה קריאה, כדי שמי שמתקין יראה מיד מה חסר.
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
