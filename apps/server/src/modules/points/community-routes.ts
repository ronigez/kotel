import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { LeaderboardDto, NotificationListDto } from '@kotel/shared';
import { requireAuth } from '../../http/access.ts';
import type { GamificationService } from '../gamification/gamification-service.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import type { PointsService } from './points-service.ts';

const notificationsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(50).default(30) });

/** טבלת המובילים וההתראות האישיות. */
export function registerCommunityRoutes(
  app: FastifyInstance,
  deps: { points: PointsService; notifications: NotificationsService; gamification: GamificationService; now: () => Date },
): void {
  app.get('/api/leaderboard/weekly', async (request): Promise<LeaderboardDto> => {
    const { user } = requireAuth(request);
    // אם השבוע הקודם נגמר ועוד לא סוכם, רושמים עכשיו מי סיים אותו במקום הראשון.
    await deps.gamification.finalizePreviousWeek(deps.now());
    return deps.points.weeklyLeaderboard(deps.now(), user.id);
  });

  app.get('/api/notifications', async (request): Promise<NotificationListDto> => {
    const { user } = requireAuth(request);
    return deps.notifications.list(user.id, notificationsQuerySchema.parse(request.query).limit);
  });

  app.post('/api/notifications/read-all', async (request, reply) => {
    const { user } = requireAuth(request);
    await deps.notifications.markAllRead(user.id, deps.now());
    return reply.code(204).send();
  });
}
