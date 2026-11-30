import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/client.ts';

/**
 * נקודות בדיקה לתשתית (Docker healthcheck, Kubernetes probes).
 * live: התהליך רץ. ready: התהליך רץ וגם בסיס הנתונים זמין.
 */
export function registerHealthRoutes(app: FastifyInstance, deps: { database: Database }): void {
  const routeConfig = { access: 'public' as const, rateLimit: false as const };

  app.get('/api/health/live', { config: routeConfig, logLevel: 'warn' }, async () => ({ status: 'ok' }));

  app.get('/api/health/ready', { config: routeConfig, logLevel: 'warn' }, async (request, reply) => {
    try {
      await deps.database.ping();
      return { status: 'ok' };
    } catch (error) {
      request.log.error({ err: error }, 'Database is unavailable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
