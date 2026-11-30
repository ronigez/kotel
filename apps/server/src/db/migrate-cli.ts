import { ConfigError, loadConfig } from '../config/env.ts';
import { createDatabase } from './client.ts';

/**
 * הרצת Migrations כפקודה נפרדת: `npm run db:migrate`, או Job ב-Kubernetes
 * שרץ לפני שהאפליקציה עולה (עם RUN_MIGRATIONS_ON_START=false באפליקציה עצמה).
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const database = await createDatabase(config.db);
  try {
    await database.migrate();
    console.log('Database migrations completed successfully');
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
