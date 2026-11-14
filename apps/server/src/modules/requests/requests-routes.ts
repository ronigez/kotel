import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  changeStatusSchema,
  mergeRequestSchema,
  requestInputSchema,
  requestListQuerySchema,
  type RequestDetailDto,
  type RequestListDto,
  type SimilarRequestDto,
  type VoteResultDto,
} from '@kotel/shared';
import { requireAuth } from '../../http/access.ts';
import type { RequestsService, Viewer } from './requests-service.ts';

const idParamsSchema = z.object({ id: z.coerce.number().int().positive() });
const similarQuerySchema = z.object({ title: z.string().max(80).default('') });

function viewerOf(request: FastifyRequest): Viewer {
  const { user } = requireAuth(request);
  return { id: user.id, role: user.role };
}

export function registerRequestsRoutes(app: FastifyInstance, deps: { requests: RequestsService }): void {
  const { requests } = deps;

  app.get('/api/requests', async (request): Promise<RequestListDto> => {
    return requests.list(viewerOf(request), requestListQuerySchema.parse(request.query));
  });

  app.get('/api/requests/similar', async (request): Promise<SimilarRequestDto[]> => {
    requireAuth(request);
    return requests.findSimilar(similarQuerySchema.parse(request.query).title);
  });

  app.post('/api/requests', async (request, reply) => {
    const created = await requests.create(viewerOf(request), requestInputSchema.parse(request.body));
    return reply.code(201).send(created);
  });

  app.get('/api/requests/:id', async (request): Promise<RequestDetailDto> => {
    return requests.get(viewerOf(request), idParamsSchema.parse(request.params).id);
  });

  app.patch('/api/requests/:id', async (request): Promise<RequestDetailDto> => {
    const viewer = viewerOf(request);
    const { id } = idParamsSchema.parse(request.params);
    await requests.update(viewer, id, requestInputSchema.parse(request.body), request.ip);
    return requests.get(viewer, id);
  });

  app.delete('/api/requests/:id', async (request, reply) => {
    await requests.remove(viewerOf(request), idParamsSchema.parse(request.params).id, request.ip);
    return reply.code(204).send();
  });

  app.put('/api/requests/:id/vote', async (request): Promise<VoteResultDto> => {
    return requests.vote(viewerOf(request), idParamsSchema.parse(request.params).id);
  });

  app.delete('/api/requests/:id/vote', async (request): Promise<VoteResultDto> => {
    return requests.unvote(viewerOf(request), idParamsSchema.parse(request.params).id);
  });

  /* פעולות ניהול. ההרשאה נאכפת לפי access: 'admin', לפני שהקוד כאן רץ. */

  app.post('/api/admin/requests/:id/status', { config: { access: 'admin' } }, async (request): Promise<RequestDetailDto> => {
    const viewer = viewerOf(request);
    const { id } = idParamsSchema.parse(request.params);
    await requests.changeStatus(viewer, id, changeStatusSchema.parse(request.body), request.ip);
    return requests.get(viewer, id);
  });

  app.post('/api/admin/requests/:id/merge', { config: { access: 'admin' } }, async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const { targetId } = mergeRequestSchema.parse(request.body);
    await requests.merge(viewerOf(request), id, targetId, request.ip);
    return reply.code(204).send();
  });
}
