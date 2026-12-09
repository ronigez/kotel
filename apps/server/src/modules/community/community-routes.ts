import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  REACTION_KINDS,
  achievementInputSchema,
  adminUserUpdateSchema,
  bugRegistryQuerySchema,
  challengeInputSchema,
  commentInputSchema,
  commentTargetParamsSchema,
  computeRankProgress,
  homeSettingsSchema,
  inquiryAdminUpdateSchema,
  inquiryInputSchema,
  inquiryListQuerySchema,
  isAvatarKey,
  pointRulesInputSchema,
  pointsAdjustmentSchema,
  ranksInputSchema,
  reportInputSchema,
  resolveReportSchema,
  updateInputSchema,
  updateListQuerySchema,
  type ActivityItemDto,
  type HomeSettingsDto,
  type PublicProfileDto,
} from '@kotel/shared';
import { requireAuth } from '../../http/access.ts';
import { errors } from '../../http/errors.ts';
import type { AdminService } from '../admin/admin-service.ts';
import type { CommentsService } from '../comments/comments-service.ts';
import type { GamificationService } from '../gamification/gamification-service.ts';
import type { InquiriesService } from '../inquiries/inquiries-service.ts';
import type { PointsService } from '../points/points-service.ts';
import type { ReportsService } from '../reports/reports-service.ts';
import type { Viewer } from '../requests/requests-service.ts';
import type { UpdatesService } from '../updates/updates-service.ts';
import type { UsersService } from '../users/users-service.ts';

/**
 * נתיבי ה-API של הקהילה: פניות, תגובות, עדכונים, דיווחים, אתגרים וניהול.
 * כל נתיב תחת ‎/api/admin‎ מסומן access: 'admin', וההרשאה נאכפת לפני שהקוד כאן רץ.
 */

export interface CommunityDeps {
  inquiries: InquiriesService;
  comments: CommentsService;
  updates: UpdatesService;
  reports: ReportsService;
  gamification: GamificationService;
  admin: AdminService;
  points: PointsService;
  usersService: UsersService;
  now: () => Date;
}

const ADMIN = { config: { access: 'admin' as const } };
const idParams = z.object({ id: z.coerce.number().int().positive() });
const userIdParams = z.object({ id: z.uuid() });
const reactionParams = z.object({ id: z.coerce.number().int().positive(), kind: z.enum(REACTION_KINDS) });
const moderateSchema = z
  .object({ hidden: z.boolean().optional(), body: commentInputSchema.shape.body.optional() })
  .refine((value) => value.hidden !== undefined || value.body !== undefined, { message: 'לא נשלח שינוי' });
const usersQuery = z.object({
  q: z
    .string()
    .max(80)
    .optional()
    .transform((value) => value?.trim() || undefined),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

function viewerOf(request: FastifyRequest): Viewer {
  const { user } = requireAuth(request);
  return { id: user.id, role: user.role };
}

export function registerCommunityApiRoutes(app: FastifyInstance, deps: CommunityDeps): void {
  const { inquiries, comments, updates, reports, gamification, admin, points, usersService, now } = deps;

  /* ------------------------------ פניות ------------------------------ */

  app.get('/api/inquiries', async (request) => inquiries.list(viewerOf(request), inquiryListQuerySchema.parse(request.query)));

  app.get('/api/inquiries/hot', async (request) => inquiries.hot(viewerOf(request)));

  app.get('/api/bugs', async (request) => {
    const query = bugRegistryQuerySchema.parse(request.query);
    return inquiries.listBugs(viewerOf(request), query);
  });

  app.post('/api/inquiries', async (request, reply) => {
    const created = await inquiries.create(viewerOf(request), inquiryInputSchema.parse(request.body), request.ip);
    return reply.code(201).send(created);
  });

  app.get('/api/inquiries/:id', async (request) => inquiries.get(viewerOf(request), idParams.parse(request.params).id));

  app.delete('/api/inquiries/:id', async (request, reply) => {
    await inquiries.remove(viewerOf(request), idParams.parse(request.params).id, request.ip);
    return reply.code(204).send();
  });

  app.patch('/api/admin/inquiries/:id', ADMIN, async (request) => {
    const viewer = viewerOf(request);
    const { id } = idParams.parse(request.params);
    await inquiries.adminUpdate(viewer, id, inquiryAdminUpdateSchema.parse(request.body), request.ip);
    return inquiries.get(viewer, id);
  });

  /* ------------------------------ תגובות ------------------------------ */

  app.get('/api/comments/:targetType/:targetId', async (request) => {
    const { targetType, targetId } = commentTargetParamsSchema.parse(request.params);
    return comments.list(viewerOf(request), targetType, targetId);
  });

  app.post('/api/comments/:targetType/:targetId', async (request, reply) => {
    const { targetType, targetId } = commentTargetParamsSchema.parse(request.params);
    const { body, official } = commentInputSchema.parse(request.body);
    return reply.code(201).send(await comments.create(viewerOf(request), targetType, targetId, body, official ?? false));
  });

  app.delete('/api/comments/:id', async (request, reply) => {
    await comments.remove(viewerOf(request), idParams.parse(request.params).id, request.ip);
    return reply.code(204).send();
  });

  app.put('/api/comments/:id/reactions/:kind', async (request) => {
    const { id, kind } = reactionParams.parse(request.params);
    return comments.react(viewerOf(request), id, kind, true);
  });

  app.delete('/api/comments/:id/reactions/:kind', async (request) => {
    const { id, kind } = reactionParams.parse(request.params);
    return comments.react(viewerOf(request), id, kind, false);
  });

  app.patch('/api/admin/comments/:id', ADMIN, async (request, reply) => {
    await comments.moderate(viewerOf(request), idParams.parse(request.params).id, moderateSchema.parse(request.body), request.ip);
    return reply.code(204).send();
  });

  /* ------------------------------ עדכונים ------------------------------ */

  app.get('/api/updates', async (request) => updates.list(viewerOf(request), updateListQuerySchema.parse(request.query)));

  app.post('/api/admin/updates', ADMIN, async (request, reply) => {
    return reply.code(201).send(await updates.create(viewerOf(request), updateInputSchema.parse(request.body), request.ip));
  });

  app.put('/api/admin/updates/:id', ADMIN, async (request) => {
    return updates.update(viewerOf(request), idParams.parse(request.params).id, updateInputSchema.parse(request.body), request.ip);
  });

  app.delete('/api/admin/updates/:id', ADMIN, async (request, reply) => {
    await updates.remove(viewerOf(request), idParams.parse(request.params).id, request.ip);
    return reply.code(204).send();
  });

  /* --------------------------- דיווח על תוכן --------------------------- */

  app.post('/api/reports', async (request, reply) => {
    const input = reportInputSchema.parse(request.body);
    await reports.create(viewerOf(request), input.targetType, input.targetId, input.reason);
    return reply.code(204).send();
  });

  app.get('/api/admin/reports', ADMIN, async () => reports.listOpen());

  app.post('/api/admin/reports/:id/resolve', ADMIN, async (request, reply) => {
    const { action } = resolveReportSchema.parse(request.body);
    await reports.resolve(viewerOf(request), idParams.parse(request.params).id, action, request.ip);
    return reply.code(204).send();
  });

  /* ----------------------- אתגרים, הישגים ופרופיל ----------------------- */

  app.get('/api/challenges', async (request) => gamification.listChallenges(viewerOf(request).id, now()));

  app.get('/api/achievements', async (request) => gamification.listAchievements(viewerOf(request).id));

  /** הפרופיל הציבורי: כינוי, אווטאר, דרגה והישגים. השם האמיתי לא נכלל. */
  app.get('/api/users/:id/profile', async (request): Promise<PublicProfileDto> => {
    requireAuth(request);
    const { id } = userIdParams.parse(request.params);
    const user = await usersService.findById(id);
    if (!user || !user.isActive || user.nickname === null) throw errors.notFound('המשתמש לא נמצא');
    const [total, ranks, achievements] = await Promise.all([
      points.total(usersService.executor, id),
      points.listRanks(usersService.executor),
      gamification.listAchievements(id),
    ]);
    return {
      id: user.id,
      nickname: user.nickname,
      avatarKey: isAvatarKey(user.avatarKey) ? user.avatarKey : null,
      rank: computeRankProgress(total, ranks, user.highestRankLevel).current,
      points: total,
      isTeam: user.role === 'admin',
      achievements,
      memberSince: user.createdAt.toISOString(),
    };
  });

  app.get('/api/admin/challenges', ADMIN, async (request) => gamification.listChallenges(viewerOf(request).id, now(), true));

  app.post('/api/admin/challenges', ADMIN, async (request, reply) => {
    await gamification.createChallenge(challengeInputSchema.parse(request.body));
    return reply.code(204).send();
  });

  app.put('/api/admin/challenges/:id', ADMIN, async (request, reply) => {
    await gamification.updateChallenge(idParams.parse(request.params).id, challengeInputSchema.parse(request.body));
    return reply.code(204).send();
  });

  app.delete('/api/admin/challenges/:id', ADMIN, async (request, reply) => {
    await gamification.deleteChallenge(idParams.parse(request.params).id);
    return reply.code(204).send();
  });

  app.put('/api/admin/achievements/:key', ADMIN, async (request, reply) => {
    const { key } = z.object({ key: z.string().min(1).max(40) }).parse(request.params);
    await gamification.renameAchievement(key, achievementInputSchema.parse(request.body));
    return reply.code(204).send();
  });

  /* ------------------------------ ניהול ------------------------------ */

  app.get('/api/admin/stats', ADMIN, async () => admin.stats());

  app.get('/api/admin/users', ADMIN, async (request) => {
    const query = usersQuery.parse(request.query);
    return admin.listUsers(query.q, query.limit);
  });

  app.patch('/api/admin/users/:id', ADMIN, async (request, reply) => {
    const change = adminUserUpdateSchema.parse(request.body);
    await admin.updateUser(viewerOf(request), userIdParams.parse(request.params).id, change, request.ip);
    return reply.code(204).send();
  });

  app.post('/api/admin/users/:id/points', ADMIN, async (request, reply) => {
    const { delta, reason } = pointsAdjustmentSchema.parse(request.body);
    await admin.adjustPoints(viewerOf(request), userIdParams.parse(request.params).id, delta, reason, request.ip);
    return reply.code(204).send();
  });

  app.get('/api/point-rules', async (request) => {
    requireAuth(request);
    return admin.listPointRules();
  });

  app.put('/api/admin/point-rules', ADMIN, async (request, reply) => {
    await admin.updatePointRules(viewerOf(request), pointRulesInputSchema.parse(request.body).rules, request.ip);
    return reply.code(204).send();
  });

  app.get('/api/ranks', async (request) => {
    requireAuth(request);
    return points.listRanks(usersService.executor);
  });

  app.put('/api/admin/ranks', ADMIN, async (request, reply) => {
    await admin.updateRanks(viewerOf(request), ranksInputSchema.parse(request.body).ranks, request.ip);
    return reply.code(204).send();
  });

  /** מה מוצג בעמוד הבית, והפעילות האחרונה. */
  app.get('/api/home', async (request): Promise<{ sections: HomeSettingsDto; activity: ActivityItemDto[] }> => {
    const viewer = viewerOf(request);
    const [sections, activity] = await Promise.all([admin.getHomeSettings(), admin.recentActivity(8, viewer)]);
    return { sections, activity };
  });

  app.put('/api/admin/home-settings', ADMIN, async (request, reply) => {
    await admin.updateHomeSettings(viewerOf(request), homeSettingsSchema.parse(request.body), request.ip);
    return reply.code(204).send();
  });
}
