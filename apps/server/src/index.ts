import { buildApp } from './app.ts';
import { ConfigError, loadConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.auth.mode === 'setup') {
    console.warn('Authentication is not configured. The server will start, but sign-in is disabled.');
  }
  if (config.db.driver === 'pglite' && config.db.pgliteDataDir.startsWith('memory://')) {
    console.warn('No DATABASE_URL is configured. Using temporary in-memory storage; data will be lost on restart.');
  }
  if (config.isProduction && !config.http.webDistDir) {
    console.warn('Built frontend files were not found. The API will start without serving the web application.');
  }
  const database = await createDatabase(config.db);

  if (config.db.runMigrationsOnStart) {
    await database.migrate();
  }

  const app = await buildApp({ config, database });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Server shutting down');
    try {
      // Finish open requests before closing the database connection.
      await app.close();
      await database.close();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, 'Server shutdown failed');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: config.http.host, port: config.http.port });
  app.log.info(
    { authMode: config.auth.mode, dbDriver: config.db.driver, publicUrl: config.http.publicUrl.href },
    'Kotel server started',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
