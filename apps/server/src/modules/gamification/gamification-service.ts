import { and, asc, count, countDistinct, eq, gt, gte, isNull, sql } from 'drizzle-orm';
import {
  ACHIEVEMENT_KEYS,
  startOfIsraelWeek,
  type AchievementDto,
  type AchievementKey,
  type ChallengeDto,
  type ChallengeInput,
  type ChallengeMetric,
} from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import {
  achievements,
  challenges,
  comments,
  cubeRequests,
  inquiries,
  pointRules,
  pointsLedger,
  requestVotes,
  userAchievements,
  weeklyWinners,
} from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import { WEEK_MS, type PointsService } from '../points/points-service.ts';

/**
 * אתגרים שבועיים והישגים.
 *
 * ההתקדמות באתגר וההישגים מחושבים מהפעילות האמיתית שרשומה בבסיס הנתונים,
 * ולא ממונה נפרד שאפשר לקדם. אחרי כל פעולה משמעותית המערכת בודקת אם המשתמש
 * השלים אתגר או זכאי להישג, ומעניקה אותם פעם אחת בלבד.
 */
export class GamificationService {
  constructor(
    private readonly db: Db,
    private readonly points: PointsService,
    private readonly notifications: NotificationsService,
  ) {}

  /* ---------------------------- אתגרים ---------------------------- */

  private async metricProgress(executor: DbExecutor, userId: string, metric: ChallengeMetric, weekStart: Date): Promise<number> {
    const one = async (query: Promise<{ value: number }[]>): Promise<number> => (await query)[0]?.value ?? 0;
    switch (metric) {
      case 'votes_cast':
        return one(
          executor
            .select({ value: count() })
            .from(requestVotes)
            .where(and(eq(requestVotes.userId, userId), gte(requestVotes.createdAt, weekStart))),
        );
      case 'requests_submitted':
        return one(
          executor
            .select({ value: count() })
            .from(cubeRequests)
            .where(and(eq(cubeRequests.authorId, userId), gte(cubeRequests.createdAt, weekStart), isNull(cubeRequests.deletedAt))),
        );
      case 'suggestions_submitted':
        return one(
          executor
            .select({ value: count() })
            .from(inquiries)
            .where(
              and(
                eq(inquiries.authorId, userId),
                eq(inquiries.type, 'suggestion'),
                gte(inquiries.createdAt, weekStart),
                isNull(inquiries.deletedAt),
              ),
            ),
        );
      case 'threads_joined':
        return one(
          executor
            .select({ value: countDistinct(sql`${comments.targetType} || ':' || ${comments.targetId}`) })
            .from(comments)
            .where(
              and(
                eq(comments.authorId, userId),
                gte(comments.createdAt, weekStart),
                isNull(comments.deletedAt),
                eq(comments.isHidden, false),
              ),
            ),
        );
      case 'helpful_received':
        return one(
          executor
            .select({ value: count() })
            .from(comments)
            .where(
              and(
                eq(comments.authorId, userId),
                gte(comments.createdAt, weekStart),
                gt(comments.helpfulCount, 0),
                isNull(comments.deletedAt),
                eq(comments.isHidden, false),
              ),
            ),
        );
      case 'bugs_verified':
        return one(
          executor
            .select({ value: count() })
            .from(pointsLedger)
            .where(
              and(
                eq(pointsLedger.userId, userId),
                eq(pointsLedger.action, 'bug_verified'),
                gte(pointsLedger.createdAt, weekStart),
                isNull(pointsLedger.reversedAt),
              ),
            ),
        );
    }
  }

  /** המזהה של השלמת אתגר בשבוע מסוים. בזכותו אתגר מזכה פעם אחת בכל שבוע. */
  private completionKey(challengeId: number, weekStart: Date): string {
    return `${challengeId}:${weekStart.toISOString().slice(0, 10)}`;
  }

  async listChallenges(userId: string, now: Date, includeInactive = false): Promise<ChallengeDto[]> {
    const weekStart = startOfIsraelWeek(now);
    const [rows, completions, rule] = await Promise.all([
      this.db
        .select()
        .from(challenges)
        .where(includeInactive ? undefined : eq(challenges.isActive, true))
        .orderBy(asc(challenges.id)),
      this.db
        .select({ targetId: pointsLedger.targetId })
        .from(pointsLedger)
        .where(
          and(
            eq(pointsLedger.userId, userId),
            eq(pointsLedger.action, 'weekly_challenge'),
            eq(pointsLedger.targetType, 'challenge'),
            isNull(pointsLedger.reversedAt),
          ),
        ),
      this.db.select().from(pointRules).where(eq(pointRules.action, 'weekly_challenge')).limit(1),
    ]);
    const done = new Set(completions.map((row) => row.targetId));
    const bonusPoints = rule[0]?.points ?? 0;

    return Promise.all(
      rows.map(async (row) => {
        const metric = row.metric as ChallengeMetric;
        const completed = done.has(this.completionKey(row.id, weekStart));
        const progress = completed ? row.target : await this.metricProgress(this.db, userId, metric, weekStart);
        return {
          id: row.id,
          title: row.title,
          description: row.description,
          metric,
          target: row.target,
          isActive: row.isActive,
          progress: Math.min(progress, row.target),
          completed,
          bonusPoints,
        };
      }),
    );
  }

  /**
   * נקרא אחרי כל פעולה משמעותית של משתמש, באותה טרנזקציה.
   * מעניק בונוס על אתגרים שהושלמו ומעניק הישגים חדשים.
   */
  async afterActivity(executor: DbExecutor, userId: string, now: Date): Promise<void> {
    const weekStart = startOfIsraelWeek(now);
    const active = await executor.select().from(challenges).where(eq(challenges.isActive, true));
    for (const challenge of active) {
      const progress = await this.metricProgress(executor, userId, challenge.metric as ChallengeMetric, weekStart);
      if (progress < challenge.target) continue;
      const awarded = await this.points.award(
        executor,
        { userId, action: 'weekly_challenge', targetType: 'challenge', targetId: this.completionKey(challenge.id, weekStart) },
        now,
      );
      if (awarded > 0) {
        await this.notifications.create(executor, userId, { kind: 'challenge_completed', title: challenge.title, points: awarded }, now);
      }
    }
    await this.syncAchievements(executor, userId, now);
  }

  async createChallenge(input: ChallengeInput): Promise<void> {
    await this.db.insert(challenges).values(input);
  }

  async updateChallenge(id: number, input: ChallengeInput): Promise<void> {
    const updated = await this.db.update(challenges).set(input).where(eq(challenges.id, id)).returning({ id: challenges.id });
    if (updated.length === 0) throw errors.notFound('האתגר לא נמצא');
  }

  async deleteChallenge(id: number): Promise<void> {
    await this.db.delete(challenges).where(eq(challenges.id, id));
  }

  /* ---------------------------- הישגים ---------------------------- */

  /** בודק לאילו הישגים המשתמש זכאי לפי הפעילות שלו, ומעניק את אלה שעוד אין לו. */
  private async syncAchievements(executor: DbExecutor, userId: string, now: Date): Promise<void> {
    const owned = new Set(
      (
        await executor
          .select({ key: userAchievements.achievementKey })
          .from(userAchievements)
          .where(eq(userAchievements.userId, userId))
      ).map((row) => row.key),
    );
    const missing = (key: AchievementKey): boolean => !owned.has(key);
    const earned: AchievementKey[] = [];

    if (missing('first_request') || missing('idea_king') || missing('cube_king')) {
      const rows = await executor
        .select({ status: cubeRequests.status })
        .from(cubeRequests)
        .where(and(eq(cubeRequests.authorId, userId), isNull(cubeRequests.deletedAt), isNull(cubeRequests.mergedIntoId)));
      if (missing('first_request') && rows.length >= 1) earned.push('first_request');
      if (missing('idea_king') && rows.length >= 5) earned.push('idea_king');
      if (missing('cube_king') && rows.some((row) => row.status === 'available')) earned.push('cube_king');
    }
    if (missing('top_commenter') || missing('community_helper')) {
      const visible = and(eq(comments.authorId, userId), isNull(comments.deletedAt), eq(comments.isHidden, false));
      const [total, helpful] = await Promise.all([
        executor.select({ value: count() }).from(comments).where(visible),
        executor
          .select({ value: count() })
          .from(comments)
          .where(and(visible, gt(comments.helpfulCount, 0))),
      ]);
      if (missing('top_commenter') && (total[0]?.value ?? 0) >= 20) earned.push('top_commenter');
      if (missing('community_helper') && (helpful[0]?.value ?? 0) >= 5) earned.push('community_helper');
    }

    for (const key of earned) await this.grant(executor, userId, key, now);
  }

  private async grant(executor: DbExecutor, userId: string, key: AchievementKey, now: Date): Promise<void> {
    const inserted = await executor
      .insert(userAchievements)
      .values({ userId, achievementKey: key, awardedAt: now })
      .onConflictDoNothing()
      .returning({ key: userAchievements.achievementKey });
    if (inserted.length === 0) return;
    const catalog = await executor.select().from(achievements).where(eq(achievements.key, key)).limit(1);
    await this.notifications.create(executor, userId, { kind: 'achievement_earned', key, name: catalog[0]?.name ?? key }, now);
  }

  async listAchievements(userId: string | null): Promise<AchievementDto[]> {
    const [catalog, owned] = await Promise.all([
      this.db.select().from(achievements).orderBy(asc(achievements.sortOrder)),
      userId
        ? this.db.select().from(userAchievements).where(eq(userAchievements.userId, userId))
        : Promise.resolve([] as (typeof userAchievements.$inferSelect)[]),
    ]);
    const awardedAt = new Map(owned.map((row) => [row.achievementKey, row.awardedAt]));
    return catalog
      .filter((row): row is typeof row & { key: AchievementKey } => (ACHIEVEMENT_KEYS as readonly string[]).includes(row.key))
      .map((row) => ({
        key: row.key,
        name: row.name,
        description: row.description,
        awardedAt: awardedAt.get(row.key)?.toISOString() ?? null,
      }));
  }

  async renameAchievement(key: string, input: { name: string; description: string }): Promise<void> {
    const updated = await this.db.update(achievements).set(input).where(eq(achievements.key, key)).returning({ key: achievements.key });
    if (updated.length === 0) throw errors.notFound('ההישג לא נמצא');
  }

  /* ------------------------ סיכום שבוע ------------------------ */

  /**
   * רושם מי סיים את השבוע הקודם במקום הראשון ומעניק לו את "תותח השבוע".
   * אין במערכת תהליך מתוזמן, ולכן הסיכום נעשה בפעם הראשונה שמישהו פותח את
   * טבלת המובילים אחרי שהשבוע נגמר. הרישום קורה פעם אחת לכל שבוע.
   */
  async finalizePreviousWeek(now: Date): Promise<void> {
    const currentStart = startOfIsraelWeek(now);
    // אמצע השבוע הקודם, כדי שהחישוב לא ייפגע ממעבר בין שעון קיץ לחורף.
    const previousStart = startOfIsraelWeek(new Date(currentStart.getTime() - WEEK_MS / 2));
    const existing = await this.db.select().from(weeklyWinners).where(eq(weeklyWinners.weekStart, previousStart)).limit(1);
    if (existing.length > 0) return;

    const [winner] = await this.points.weekRanking(previousStart, currentStart, 1);
    await this.db.transaction(async (tx) => {
      const recorded = await tx
        .insert(weeklyWinners)
        .values({ weekStart: previousStart, userId: winner?.userId ?? null, points: winner?.weeklyPoints ?? 0, recordedAt: now })
        .onConflictDoNothing()
        .returning({ weekStart: weeklyWinners.weekStart });
      if (recorded.length > 0 && winner) await this.grant(tx, winner.userId, 'weekly_cannon', now);
    });
  }
}
