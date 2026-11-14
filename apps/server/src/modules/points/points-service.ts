import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, max, sql, sum } from 'drizzle-orm';
import {
  computeRankProgress,
  isAvatarKey,
  startOfIsraelWeek,
  type LeaderboardDto,
  type PointAction,
  type Rank,
} from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import { comments, pointRules, pointsLedger, ranks, users } from '../../db/schema.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';

/**
 * מנגנון הניקוד.
 *
 * כל הזיכויים והביטולים במערכת עוברים דרך השירות הזה, ושום קוד אחר לא כותב
 * ליומן הניקוד. כך כללי המניעה של צבירה מלאכותית נמצאים במקום אחד.
 */

export interface PointsTarget {
  userId: string;
  action: PointAction;
  targetType: string;
  targetId: string | number;
}

export interface WeekRankingRow {
  userId: string;
  nickname: string | null;
  avatarKey: string | null;
  highestRankLevel: number;
  weeklyPoints: number;
}

export const LEADERBOARD_SIZE = 10;
export const WEEK_MS = 7 * 24 * 3_600_000;

/** המזהה של דיון ביומן הניקוד, למשל inquiry:12. */
export function threadKey(targetType: string, targetId: number): string {
  return `${targetType}:${targetId}`;
}

export class PointsService {
  constructor(
    private readonly db: Db,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * מזכה משתמש בנקודות על פעולה. מחזיר כמה נקודות נוספו.
   * אם המשתמש כבר זוכה על אותה פעולה ואותו פריט, לא קורה כלום ומוחזר 0.
   */
  async award(executor: DbExecutor, target: PointsTarget, at: Date): Promise<number> {
    const rules = await executor.select().from(pointRules).where(eq(pointRules.action, target.action)).limit(1);
    const points = rules[0]?.points ?? 0;
    if (points <= 0) return 0;

    const inserted = await executor
      .insert(pointsLedger)
      .values({
        userId: target.userId,
        action: target.action,
        targetType: target.targetType,
        targetId: String(target.targetId),
        points,
        createdAt: at,
      })
      // האינדקס הייחודי על שורות פעילות הוא שמונע זיכוי כפול.
      .onConflictDoNothing()
      .returning({ id: pointsLedger.id });
    if (inserted.length === 0) return 0;

    await this.syncRank(executor, target.userId, at);
    return points;
  }

  /** שולל את הנקודות שמשתמש קיבל על פעולה מסוימת. מחזיר כמה נקודות ירדו. */
  async revoke(executor: DbExecutor, target: PointsTarget, reason: string, at: Date): Promise<number> {
    const reversed = await executor
      .update(pointsLedger)
      .set({ reversedAt: at, reverseReason: reason })
      .where(
        and(
          eq(pointsLedger.userId, target.userId),
          eq(pointsLedger.action, target.action),
          eq(pointsLedger.targetType, target.targetType),
          eq(pointsLedger.targetId, String(target.targetId)),
          isNull(pointsLedger.reversedAt),
        ),
      )
      .returning({ points: pointsLedger.points });
    return reversed.reduce((total, row) => total + row.points, 0);
  }

  /** שולל את כל הנקודות שפריט הניב, לכל המשתמשים. משמש כשתוכן נמחק. */
  async revokeAllForTarget(
    executor: DbExecutor,
    targetType: string,
    targetId: string | number,
    reason: string,
    at: Date,
  ): Promise<void> {
    await executor
      .update(pointsLedger)
      .set({ reversedAt: at, reverseReason: reason })
      .where(
        and(
          eq(pointsLedger.targetType, targetType),
          eq(pointsLedger.targetId, String(targetId)),
          isNull(pointsLedger.reversedAt),
        ),
      );
  }

  /**
   * שולל את הנקודות שדיון שלם הניב: נקודות ההשתתפות של כל המגיבים,
   * ונקודות "מועילה" של כל התגובות בו. משמש כשבקשה או פנייה נמחקת.
   */
  async revokeThread(executor: DbExecutor, targetType: string, targetId: number, reason: string, at: Date): Promise<void> {
    await this.revokeAllForTarget(executor, 'thread', threadKey(targetType, targetId), reason, at);
    const threadComments = await executor
      .select({ id: comments.id })
      .from(comments)
      .where(and(eq(comments.targetType, targetType), eq(comments.targetId, targetId)));
    if (threadComments.length === 0) return;
    await executor
      .update(pointsLedger)
      .set({ reversedAt: at, reverseReason: reason })
      .where(
        and(
          eq(pointsLedger.targetType, 'comment'),
          inArray(
            pointsLedger.targetId,
            threadComments.map((comment) => String(comment.id)),
          ),
          isNull(pointsLedger.reversedAt),
        ),
      );
  }

  /**
   * מעביר זיכוי פעיל מפריט אחד לאחר, בלי לשנות את הנקודות ואת התאריך.
   * משמש באיחוד בקשות, כשהצבעה עוברת לבקשה המאוחדת.
   */
  async retarget(executor: DbExecutor, target: PointsTarget, newTargetId: string | number): Promise<void> {
    await executor
      .update(pointsLedger)
      .set({ targetId: String(newTargetId) })
      .where(
        and(
          eq(pointsLedger.userId, target.userId),
          eq(pointsLedger.action, target.action),
          eq(pointsLedger.targetType, target.targetType),
          eq(pointsLedger.targetId, String(target.targetId)),
          isNull(pointsLedger.reversedAt),
        ),
      );
  }

  /**
   * תיקון ניקוד ידני על ידי מנהל, חיובי או שלילי. נרשם ביומן כשורה נפרדת
   * עם הסיבה, כך שכל תיקון נשאר מתועד.
   */
  async adjust(executor: DbExecutor, userId: string, delta: number, reason: string, at: Date): Promise<void> {
    await executor.insert(pointsLedger).values({
      userId,
      action: 'admin_adjustment',
      targetType: 'adjustment',
      targetId: randomUUID(),
      points: delta,
      createdAt: at,
      reverseReason: reason,
    });
    await this.syncRank(executor, userId, at);
    await this.notifications.create(executor, userId, { kind: 'points_adjusted', delta, reason }, at);
  }

  /** הניקוד המצטבר של משתמש: סכום כל הזיכויים הפעילים שלו. */
  async total(executor: DbExecutor, userId: string): Promise<number> {
    return (await this.totals(executor, [userId])).get(userId) ?? 0;
  }

  /** הניקוד המצטבר של כמה משתמשים, בשאילתה אחת. */
  async totals(executor: DbExecutor, userIds: readonly string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (userIds.length === 0) return result;
    const rows = await executor
      .select({ userId: pointsLedger.userId, value: sum(pointsLedger.points) })
      .from(pointsLedger)
      .where(and(isNull(pointsLedger.reversedAt), inArray(pointsLedger.userId, [...new Set(userIds)])))
      .groupBy(pointsLedger.userId);
    for (const row of rows) result.set(row.userId, Math.max(0, Number(row.value ?? 0)));
    return result;
  }

  async listRanks(executor: DbExecutor): Promise<Rank[]> {
    return executor.select().from(ranks).orderBy(asc(ranks.level));
  }

  /**
   * מעדכן את הדרגה הגבוהה ביותר של המשתמש אם הניקוד שלו חצה סף, ושולח התראה.
   * הדרגה רק עולה: שלילת נקודות או שינוי ספים לא מורידים דרגה שכבר הושגה.
   */
  private async syncRank(executor: DbExecutor, userId: string, at: Date): Promise<void> {
    const [userRows, rankRows, total] = await Promise.all([
      executor.select({ highest: users.highestRankLevel }).from(users).where(eq(users.id, userId)).limit(1),
      this.listRanks(executor),
      this.total(executor, userId),
    ]);
    const highest = userRows[0]?.highest;
    if (highest === undefined || rankRows.length === 0) return;

    const earned = computeRankProgress(total, rankRows).current;
    if (earned.level <= highest) return;

    await executor.update(users).set({ highestRankLevel: earned.level }).where(eq(users.id, userId));
    await this.notifications.create(executor, userId, { kind: 'rank_up', level: earned.level, name: earned.name }, at);
  }

  /**
   * דירוג המשתמשים לפי הנקודות שצברו בטווח זמן. משתמשים שמנהל החריג,
   * משתמשים מושבתים ומשתמשים בלי כינוי לא נכללים.
   */
  async weekRanking(start: Date, end: Date | null, limit: number): Promise<WeekRankingRow[]> {
    const weeklyPoints = sum(pointsLedger.points);
    const rows = await this.db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarKey: users.avatarKey,
        highestRankLevel: users.highestRankLevel,
        weeklyPoints,
      })
      .from(pointsLedger)
      .innerJoin(users, eq(pointsLedger.userId, users.id))
      .where(
        and(
          isNull(pointsLedger.reversedAt),
          gte(pointsLedger.createdAt, start),
          end ? lt(pointsLedger.createdAt, end) : undefined,
          eq(users.isActive, true),
          eq(users.excludedFromLeaderboard, false),
          isNotNull(users.nickname),
        ),
      )
      .groupBy(users.id)
      .having(sql`sum(${pointsLedger.points}) > 0`)
      // בשוויון נקודות, מי שהגיע לניקוד קודם מדורג גבוה יותר.
      .orderBy(desc(weeklyPoints), asc(max(pointsLedger.createdAt)))
      .limit(limit);
    return rows.map((row) => ({ ...row, weeklyPoints: Number(row.weeklyPoints ?? 0) }));
  }

  /** טבלת המובילים של השבוע הנוכחי. מציגה כינויים ואווטארים בלבד, בלי שמות אמיתיים. */
  async weeklyLeaderboard(now: Date, viewerId: string): Promise<LeaderboardDto> {
    const weekStart = startOfIsraelWeek(now);
    const top = await this.weekRanking(weekStart, null, LEADERBOARD_SIZE);
    const [rankRows, totals, mine] = await Promise.all([
      this.listRanks(this.db),
      this.totals(
        this.db,
        top.map((row) => row.userId),
      ),
      this.db
        .select({ value: sum(pointsLedger.points) })
        .from(pointsLedger)
        .where(
          and(
            isNull(pointsLedger.reversedAt),
            gte(pointsLedger.createdAt, weekStart),
            eq(pointsLedger.userId, viewerId),
          ),
        ),
    ]);

    return {
      weekStart: weekStart.toISOString(),
      entries: top.map((row, index) => ({
        position: index + 1,
        userId: row.userId,
        nickname: row.nickname ?? '',
        avatarKey: isAvatarKey(row.avatarKey) ? row.avatarKey : null,
        rankName: computeRankProgress(totals.get(row.userId) ?? 0, rankRows, row.highestRankLevel).current.name,
        weeklyPoints: row.weeklyPoints,
      })),
      myWeeklyPoints: Number(mine[0]?.value ?? 0),
    };
  }
}
