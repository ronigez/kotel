import type { FastifyInstance } from 'fastify';
import { updateProfileSchema, type MeDto } from '@kotel/shared';
import { requireAuth } from '../../http/access.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { UsersService } from './users-service.ts';

export function registerUsersRoutes(
  app: FastifyInstance,
  deps: { usersService: UsersService; audit: AuditService },
): void {
  const { usersService, audit } = deps;

  app.get('/api/me', async (request): Promise<MeDto> => {
    const { user, csrfToken } = requireAuth(request);
    return usersService.toMeDto(user, csrfToken);
  });

  app.patch('/api/me/profile', async (request): Promise<MeDto> => {
    const { user, csrfToken } = requireAuth(request);
    const input = updateProfileSchema.parse(request.body);
    const updated = await usersService.updateProfile(user.id, input);

    await audit.record({
      action: 'profile.updated',
      actor: { id: user.id, role: user.role },
      targetType: 'user',
      targetId: user.id,
      details: {
        nicknameChanged: user.nickname !== updated.nickname,
        avatarChanged: user.avatarKey !== updated.avatarKey,
      },
      ip: request.ip,
    });
    return usersService.toMeDto(updated, csrfToken);
  });
}
