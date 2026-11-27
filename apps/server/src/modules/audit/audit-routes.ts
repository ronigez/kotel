import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuditPageDto } from '@kotel/shared';
import { AUDIT_PAGE_SIZE_MAX, type AuditService } from './audit-service.ts';

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(AUDIT_PAGE_SIZE_MAX).default(50),
  before: z.coerce.number().int().positive().optional(),
  targetType: z.string().max(80).optional(),
  targetId: z.string().max(100).optional(),
});

export function registerAuditRoutes(app: FastifyInstance, deps: { audit: AuditService }): void {
  app.get('/api/admin/audit', { config: { access: 'admin' } }, async (request): Promise<AuditPageDto> => {
    const query = listQuerySchema.parse(request.query);
    return deps.audit.list(query);
  });
}
