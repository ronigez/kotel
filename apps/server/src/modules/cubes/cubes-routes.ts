import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { bugOwnerUpdateSchema, bugTagSchema, cubeChangeSchema, cubeInputSchema, cubeUpdateInputSchema } from '@kotel/shared';
import { requireAuth } from '../../http/access.ts';
import type { InquiriesService } from '../inquiries/inquiries-service.ts';
import type { Viewer } from '../requests/requests-service.ts';
import type { UpdatesService } from '../updates/updates-service.ts';
import type { CubesService } from './cubes-service.ts';

/**
 * נתיבי הקוביות ובעלי הקוביות. נתיבי בעלי הקוביות פתוחים לכל משתמש מחובר,
 * והבעלות על הקובייה המסוימת נבדקת בשירותים.
 */

const ADMIN = { config: { access: 'admin' as const } };
const idParams = z.object({ id: z.coerce.number().int().positive() });
const ownerParams = idParams.extend({ userId: z.uuid() });

function viewerOf(request: FastifyRequest): Viewer {
  const { user } = requireAuth(request);
  return { id: user.id, role: user.role };
}

export function registerCubesRoutes(
  app: FastifyInstance,
  { cubes, updates, inquiries }: { cubes: CubesService; updates: UpdatesService; inquiries: InquiriesService },
): void {
  app.get('/api/cubes', async () => cubes.list());
  app.get('/api/cubes/mine', async (request) => cubes.listMine(viewerOf(request)));
  app.get('/api/cubes/:id', async (request) => cubes.get(viewerOf(request), idParams.parse(request.params).id));

  /* ------------------------- ניהול הקטלוג והשיוך ------------------------- */

  app.get('/api/admin/cubes', ADMIN, async () => cubes.listForAdmin());

  app.post('/api/admin/cubes', ADMIN, async (request, reply) =>
    reply.code(201).send(await cubes.create(viewerOf(request), cubeInputSchema.parse(request.body), request.ip)),
  );

  app.patch('/api/admin/cubes/:id', ADMIN, async (request) =>
    cubes.update(viewerOf(request), idParams.parse(request.params).id, cubeChangeSchema.parse(request.body), request.ip),
  );

  app.put('/api/admin/cubes/:id/owners/:userId', ADMIN, async (request, reply) => {
    const { id, userId } = ownerParams.parse(request.params);
    await cubes.addOwner(viewerOf(request), id, userId, request.ip);
    return reply.code(204).send();
  });

  app.delete('/api/admin/cubes/:id/owners/:userId', ADMIN, async (request, reply) => {
    const { id, userId } = ownerParams.parse(request.params);
    await cubes.removeOwner(viewerOf(request), id, userId, request.ip);
    return reply.code(204).send();
  });

  /* ------------------------- עדכוני קוביות ------------------------- */

  app.post('/api/cube-updates', async (request, reply) =>
    reply.code(201).send(await updates.createForCube(viewerOf(request), cubeUpdateInputSchema.parse(request.body), request.ip)),
  );

  app.put('/api/cube-updates/:id', async (request) =>
    updates.updateForCube(viewerOf(request), idParams.parse(request.params).id, cubeUpdateInputSchema.parse(request.body), request.ip),
  );

  app.delete('/api/cube-updates/:id', async (request, reply) => {
    await updates.removeForCube(viewerOf(request), idParams.parse(request.params).id, request.ip);
    return reply.code(204).send();
  });

  app.post('/api/updates/seen', async (request, reply) => {
    await updates.markSeen(viewerOf(request));
    return reply.code(204).send();
  });

  app.get('/api/updates/:id/image', async (request, reply) => {
    const image = await updates.image(viewerOf(request), idParams.parse(request.params).id);
    return reply.header('cache-control', 'private, max-age=3600').type(image.mime).send(image.data);
  });

  /* ------------------------- תקלות בקוביות ------------------------- */

  app.patch('/api/inquiries/:id/bug', async (request, reply) => {
    await inquiries.ownerUpdate(viewerOf(request), idParams.parse(request.params).id, bugOwnerUpdateSchema.parse(request.body), request.ip);
    return reply.code(204).send();
  });

  app.post('/api/inquiries/:id/verify-resolution', async (request, reply) => {
    await inquiries.verifyResolution(viewerOf(request), idParams.parse(request.params).id, request.ip);
    return reply.code(204).send();
  });

  app.post('/api/admin/inquiries/:id/tag', ADMIN, async (request, reply) => {
    const { userId } = bugTagSchema.parse(request.body);
    await inquiries.tagOwner(viewerOf(request), idParams.parse(request.params).id, userId, request.ip);
    return reply.code(204).send();
  });
}
