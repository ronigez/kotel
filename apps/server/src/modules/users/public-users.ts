import { inArray } from 'drizzle-orm';
import { computeRankProgress, isAvatarKey, type PublicUserDto } from '@kotel/shared';
import type { DbExecutor } from '../../db/client.ts';
import { users } from '../../db/schema.ts';
import type { PointsService } from '../points/points-service.ts';

/**
 * הזהות הציבורית של משתמשים: כינוי, אווטאר ודרגה.
 *
 * כל מקום שמציג משתמש למשתמשים אחרים (תגובות, פניות, פרופיל) בונה אותו כאן,
 * כך שהשם האמיתי פשוט לא נמצא במבנה הנתונים שיוצא החוצה.
 */
export class PublicUsers {
  constructor(private readonly points: PointsService) {}

  async cards(executor: DbExecutor, userIds: readonly string[]): Promise<Map<string, PublicUserDto>> {
    const result = new Map<string, PublicUserDto>();
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return result;

    const [rows, totals, ranks] = await Promise.all([
      executor
        .select({
          id: users.id,
          nickname: users.nickname,
          avatarKey: users.avatarKey,
          role: users.role,
          highestRankLevel: users.highestRankLevel,
        })
        .from(users)
        .where(inArray(users.id, unique)),
      this.points.totals(executor, unique),
      this.points.listRanks(executor),
    ]);

    for (const row of rows) {
      result.set(row.id, {
        id: row.id,
        nickname: row.nickname ?? 'משתמש',
        avatarKey: isAvatarKey(row.avatarKey) ? row.avatarKey : null,
        rankName: computeRankProgress(totals.get(row.id) ?? 0, ranks, row.highestRankLevel).current.name,
        isTeam: row.role === 'admin',
      });
    }
    return result;
  }
}
