import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import {
  DEFAULT_HOME_SETTINGS,
  BUG_STATUS_LABELS,
  HOME_SECTIONS,
  POINT_ACTIONS,
  computeRankProgress,
  isAvatarKey,
  type ActivityItemDto,
  type AdminUserDto,
  type HomeSettingsDto,
  type PointAction,
  type Role,
  type PointRuleDto,
  type Rank,
  type StatsDto,
} from '@kotel/shared';
import type { SessionService } from '../../auth/session-service.ts';
import type { Db } from '../../db/client.ts';
import {
  appSettings,
  auditLog,
  comments,
  contentReports,
  cubeRequests,
  flowUpdates,
  inquiries,
  pointRules,
  ranks,
  requestVotes,
  users,
} from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import { WEEK_MS, type PointsService } from '../points/points-service.ts';
import type { Viewer } from '../requests/requests-service.ts';

/** פעולות הניהול הכלליות: נתונים, משתמשים, כללי ניקוד, דרגות והגדרות עמוד הבית. */

const HOME_SETTINGS_KEY = 'home_sections';
const DAY_MS = 24 * 3_600_000;
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

export class AdminService {
  constructor(
    private readonly db: Db,
    private readonly points: PointsService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /* ---------------------------- נתונים ---------------------------- */

  async stats(): Promise<StatsDto> {
    const now = this.now();
    const weekAgo = new Date(now.getTime() - WEEK_MS);
    const liveRequests = and(isNull(cubeRequests.deletedAt), isNull(cubeRequests.mergedIntoId));
    const liveInquiries = isNull(inquiries.deletedAt);
    const liveComments = and(isNull(comments.deletedAt), eq(comments.isHidden, false));
    const scalar = async (query: Promise<{ value: number }[]>): Promise<number> => (await query)[0]?.value ?? 0;

    const [
      totalUsers,
      onboarded,
      activeThisWeek,
      requestsByStatus,
      votes,
      inquiriesByType,
      openInquiries,
      totalComments,
      weekComments,
      openReports,
      topRequests,
    ] = await Promise.all([
      scalar(this.db.select({ value: count() }).from(users)),
      scalar(this.db.select({ value: count() }).from(users).where(isNotNull(users.nickname))),
      scalar(this.db.select({ value: count() }).from(users).where(gte(users.lastLoginAt, weekAgo))),
      this.db.select({ key: cubeRequests.status, value: count() }).from(cubeRequests).where(liveRequests).groupBy(cubeRequests.status),
      scalar(this.db.select({ value: count() }).from(requestVotes)),
      this.db.select({ key: inquiries.type, value: count() }).from(inquiries).where(liveInquiries).groupBy(inquiries.type),
      scalar(this.db.select({ value: count() }).from(inquiries).where(and(liveInquiries, eq(inquiries.status, 'open')))),
      scalar(this.db.select({ value: count() }).from(comments).where(liveComments)),
      scalar(this.db.select({ value: count() }).from(comments).where(and(liveComments, gte(comments.createdAt, weekAgo)))),
      scalar(this.db.select({ value: count() }).from(contentReports).where(eq(contentReports.status, 'open'))),
      this.db
        .select({ id: cubeRequests.id, title: cubeRequests.title, voteCount: cubeRequests.voteCount, status: cubeRequests.status })
        .from(cubeRequests)
        .where(liveRequests)
        .orderBy(desc(cubeRequests.voteCount), desc(cubeRequests.createdAt))
        .limit(5),
    ]);

    const byStatus = Object.fromEntries(requestsByStatus.map((row) => [row.key, row.value]));
    const byType = Object.fromEntries(inquiriesByType.map((row) => [row.key, row.value]));
    return {
      users: { total: totalUsers, onboarded, activeThisWeek },
      requests: { total: requestsByStatus.reduce((sum, row) => sum + row.value, 0), byStatus, votes },
      inquiries: { total: inquiriesByType.reduce((sum, row) => sum + row.value, 0), open: openInquiries, byType },
      comments: { total: totalComments, thisWeek: weekComments },
      reports: { open: openReports },
      topRequests,
      daily: await this.dailyActivity(now, 14),
    };
  }

  /** פעילות יומית. הימים נספרים בצד השרת לפי UTC, מספיק מדויק לגרף מגמה. */
  private async dailyActivity(now: Date, days: number): Promise<StatsDto['daily']> {
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * DAY_MS);
    const perDay = async (
      table: typeof cubeRequests | typeof inquiries | typeof comments,
    ): Promise<Map<string, number>> => {
      const day = sql<string>`to_char(${table.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
      const rows = await this.db
        .select({ day, value: count() })
        .from(table)
        .where(and(gte(table.createdAt, since), isNull(table.deletedAt)))
        .groupBy(day);
      return new Map(rows.map((row) => [row.day, row.value]));
    };
    const [requestDays, inquiryDays, commentDays] = await Promise.all([perDay(cubeRequests), perDay(inquiries), perDay(comments)]);
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(since.getTime() + index * DAY_MS).toISOString().slice(0, 10);
      return {
        date,
        requests: requestDays.get(date) ?? 0,
        inquiries: inquiryDays.get(date) ?? 0,
        comments: commentDays.get(date) ?? 0,
      };
    });
  }

  /** "פעילות אחרונה" לעמוד הבית, עם אירועי תקלה מיומן הפעולות ובהתאם להרשאות הצופה. */
  async recentActivity(limit = 8, viewer?: Viewer): Promise<ActivityItemDto[]> {
    const inquiryVisibility =
      viewer?.role === 'admin'
        ? isNull(inquiries.deletedAt)
        : and(isNull(inquiries.deletedAt), eq(inquiries.visibility, 'public'));
    const [requestRows, inquiryRows, updateRows, auditRows] = await Promise.all([
      this.db
        .select({ id: cubeRequests.id, title: cubeRequests.title, at: cubeRequests.createdAt })
        .from(cubeRequests)
        .where(and(isNull(cubeRequests.deletedAt), isNull(cubeRequests.mergedIntoId)))
        .orderBy(desc(cubeRequests.createdAt))
        .limit(limit),
      this.db
        .select({ id: inquiries.id, title: inquiries.title, type: inquiries.type, at: inquiries.createdAt })
        .from(inquiries)
        .where(inquiryVisibility)
        .orderBy(desc(inquiries.createdAt))
        .limit(limit),
      this.db
        .select({ id: flowUpdates.id, title: flowUpdates.title, at: flowUpdates.publishedAt })
        .from(flowUpdates)
        .where(isNotNull(flowUpdates.publishedAt))
        .orderBy(desc(flowUpdates.publishedAt))
        .limit(limit),
      this.db
        .select({ id: auditLog.id, targetId: auditLog.targetId, details: auditLog.details, at: auditLog.at })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.action, 'inquiry.updated'),
            eq(auditLog.targetType, 'inquiry'),
            or(
              sql`${auditLog.details} ? 'visibility'`,
              sql`${auditLog.details} ? 'bugStatus'`,
              sql`${auditLog.details} ? 'status'`,
              sql`${auditLog.details} ? 'bugVerified'`,
            ),
          ),
        )
        .orderBy(desc(auditLog.at), desc(auditLog.id))
        .limit(limit * 5),
    ]);
    const parsedAudit = auditRows.flatMap((row) => {
      const id = Number(row.targetId);
      return Number.isInteger(id) && id > 0 && row.details ? [{ ...row, targetId: id }] : [];
    });
    const bugIds = [...new Set(parsedAudit.map((row) => row.targetId))];
    const bugRows =
      bugIds.length > 0
        ? await this.db
            .select({ id: inquiries.id, title: inquiries.title })
            .from(inquiries)
            .where(
              and(
                inArray(inquiries.id, bugIds),
                eq(inquiries.type, 'bug'),
                isNull(inquiries.deletedAt),
                viewer?.role === 'admin' ? undefined : eq(inquiries.visibility, 'public'),
              ),
            )
        : [];
    const bugTitles = new Map(bugRows.map((row) => [row.id, row.title]));
    const items: ActivityItemDto[] = [
      ...requestRows.map((row) => ({ kind: 'request' as const, id: row.id, title: row.title, link: `/requests/${row.id}`, at: row.at.toISOString() })),
      ...inquiryRows.map((row) => ({
        kind: row.type === 'bug' ? ('bug' as const) : ('inquiry' as const),
        id: row.id,
        title: row.title,
        link: `/inquiries/${row.id}`,
        at: row.at.toISOString(),
        ...(row.type === 'bug' ? { label: 'תקלה חדשה' } : {}),
      })),
      ...updateRows.map((row) => ({ kind: 'update' as const, id: row.id, title: row.title, link: '/updates', at: row.at!.toISOString() })),
      ...parsedAudit.flatMap((row) => {
        const title = bugTitles.get(row.targetId);
        if (!title || !row.details) return [];
        const details = row.details;
        const labels: string[] = [];
        if (details.visibility === 'public') labels.push('תקלה נחשפה לכלל המשתמשים');
        else if (details.visibility === 'private') labels.push('התקלה הפכה לפרטית');
        if (typeof details.bugStatus === 'string' && details.bugStatus in BUG_STATUS_LABELS) {
          labels.push(`סטטוס התקלה: ${BUG_STATUS_LABELS[details.bugStatus as keyof typeof BUG_STATUS_LABELS]}`);
        }
        if (details.status !== undefined || details.bugVerified !== undefined) labels.push('התקלה עודכנה');
        return labels.map((label, index) => ({
          kind: 'bug' as const,
          id: -(row.id * 10 + index + 1),
          title,
          link: `/inquiries/${row.targetId}`,
          at: row.at.toISOString(),
          label,
        }));
      }),
    ];
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }

  /* ---------------------------- משתמשים ---------------------------- */

  async listUsers(query: string | undefined, limit: number): Promise<AdminUserDto[]> {
    const pattern = query ? `%${escapeLike(query)}%` : null;
    const rows = await this.db
      .select()
      .from(users)
      .where(pattern ? or(ilike(users.realName, pattern), ilike(users.nickname, pattern), ilike(users.email, pattern)) : undefined)
      .orderBy(desc(users.lastLoginAt), asc(users.realName))
      .limit(limit);
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);

    const [totals, rankRows, requestCounts, commentCounts] = await Promise.all([
      this.points.totals(this.db, ids),
      this.points.listRanks(this.db),
      this.db
        .select({ userId: cubeRequests.authorId, value: count() })
        .from(cubeRequests)
        .where(and(inArray(cubeRequests.authorId, ids), isNull(cubeRequests.deletedAt)))
        .groupBy(cubeRequests.authorId),
      this.db
        .select({ userId: comments.authorId, value: count() })
        .from(comments)
        .where(and(inArray(comments.authorId, ids), isNull(comments.deletedAt)))
        .groupBy(comments.authorId),
    ]);
    const requestsOf = new Map(requestCounts.map((row) => [row.userId, row.value]));
    const commentsOf = new Map(commentCounts.map((row) => [row.userId, row.value]));

    return rows.map((row) => {
      const points = totals.get(row.id) ?? 0;
      return {
        id: row.id,
        realName: row.realName,
        email: row.email,
        nickname: row.nickname,
        avatarKey: isAvatarKey(row.avatarKey) ? row.avatarKey : null,
        role: row.role,
        isActive: row.isActive,
        excludedFromLeaderboard: row.excludedFromLeaderboard,
        points,
        rankName: computeRankProgress(points, rankRows, row.highestRankLevel).current.name,
        requestCount: requestsOf.get(row.id) ?? 0,
        commentCount: commentsOf.get(row.id) ?? 0,
        createdAt: row.createdAt.toISOString(),
        lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
      };
    });
  }

  async updateUser(
    admin: Viewer,
    userId: string,
    change: { isActive?: boolean; excludedFromLeaderboard?: boolean; resetNickname?: true; role?: Role },
    ip: string | null,
  ): Promise<void> {
    if (userId === admin.id && change.isActive === false) {
      throw errors.conflict('אי אפשר להשבית את החשבון של עצמך');
    }
    if (userId === admin.id && change.role !== undefined) {
      throw errors.conflict('אי אפשר לשנות את התפקיד של עצמך');
    }
    const set: Partial<typeof users.$inferInsert> = { updatedAt: this.now() };
    if (change.role !== undefined) {
      set.role = change.role;
      set.roleManagedInApp = true;
    }
    if (change.isActive !== undefined) set.isActive = change.isActive;
    if (change.excludedFromLeaderboard !== undefined) set.excludedFromLeaderboard = change.excludedFromLeaderboard;
    if (change.resetNickname) set.nickname = null;

    const updated = await this.db.transaction(async (tx) => {
      if (change.role === 'user') {
        // הגנה: חייב להישאר לפחות מנהל פעיל אחד חוץ מהמשתמש שמוסר.
        const others = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.isActive, true), ne(users.id, userId)))
          .limit(1);
        if (others.length === 0) throw errors.conflict('אי אפשר להסיר את המנהל האחרון');
      }
      return tx.update(users).set(set).where(eq(users.id, userId)).returning({ id: users.id });
    });
    if (updated.length === 0) throw errors.notFound('המשתמש לא נמצא');
    // חשבון שהושבת מנותק מיד מכל המכשירים.
    if (change.isActive === false) await this.sessions.destroyAllForUser(userId);
    await this.audit.record({ action: change.role !== undefined ? 'user.role_changed' : 'user.updated', actor: admin, targetType: 'user', targetId: userId, details: { ...change }, ip });
  }

  async adjustPoints(admin: Viewer, userId: string, delta: number, reason: string, ip: string | null): Promise<void> {
    const exists = await this.db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (exists.length === 0) throw errors.notFound('המשתמש לא נמצא');
    const now = this.now();
    await this.db.transaction(async (tx) => {
      await this.points.adjust(tx, userId, delta, reason, now);
      await this.audit.record(
        { action: 'points.adjusted', actor: admin, targetType: 'user', targetId: userId, details: { delta, reason }, ip },
        tx,
      );
    });
  }

  /* ------------------------ ניקוד ודרגות ------------------------ */

  async listPointRules(): Promise<PointRuleDto[]> {
    const rows = await this.db.select().from(pointRules);
    const byAction = new Map(rows.map((row) => [row.action, row]));
    // תיקון ידני אינו כלל עם ערך קבוע, ולכן לא מוצג לעריכה.
    return POINT_ACTIONS.filter((action) => action !== 'admin_adjustment' && byAction.has(action)).map((action) => ({
      action,
      label: byAction.get(action)!.label,
      points: byAction.get(action)!.points,
    }));
  }

  /** שינוי הניקוד חל על זיכויים חדשים בלבד. נקודות שכבר ניתנו לא משתנות. */
  async updatePointRules(admin: Viewer, rules: { action: string; points: number }[], ip: string | null): Promise<void> {
    const editable = new Set<string>(POINT_ACTIONS.filter((action: PointAction) => action !== 'admin_adjustment'));
    await this.db.transaction(async (tx) => {
      for (const rule of rules) {
        if (!editable.has(rule.action)) throw errors.validation({ rules: `פעולה לא מוכרת: ${rule.action}` });
        await tx.update(pointRules).set({ points: rule.points }).where(eq(pointRules.action, rule.action));
      }
      await this.audit.record({ action: 'points.rules_updated', actor: admin, details: { rules }, ip }, tx);
    });
  }

  /** החלפת סולם הדרגות. דרגה שמשתמש כבר השיג נשמרת אצלו ולא יורדת. */
  async updateRanks(admin: Viewer, next: Rank[], ip: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const rank of next) {
        await tx
          .insert(ranks)
          .values(rank)
          .onConflictDoUpdate({ target: ranks.level, set: { name: rank.name, minPoints: rank.minPoints } });
      }
      await tx.delete(ranks).where(
        notInArray(
          ranks.level,
          next.map((rank) => rank.level),
        ),
      );
      await this.audit.record({ action: 'ranks.updated', actor: admin, details: { count: next.length }, ip }, tx);
    });
  }

  /* ------------------------ עמוד הבית ------------------------ */

  async getHomeSettings(): Promise<HomeSettingsDto> {
    const rows = await this.db.select().from(appSettings).where(eq(appSettings.key, HOME_SETTINGS_KEY)).limit(1);
    const stored = (rows[0]?.value ?? {}) as Partial<HomeSettingsDto>;
    const settings = { ...DEFAULT_HOME_SETTINGS };
    for (const section of HOME_SECTIONS) {
      if (typeof stored[section] === 'boolean') settings[section] = stored[section];
    }
    return settings;
  }

  async updateHomeSettings(admin: Viewer, settings: HomeSettingsDto, ip: string | null): Promise<void> {
    const now = this.now();
    await this.db
      .insert(appSettings)
      .values({ key: HOME_SETTINGS_KEY, value: settings, updatedAt: now })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: settings, updatedAt: now } });
    await this.audit.record({ action: 'home.settings_updated', actor: admin, details: { ...settings }, ip });
  }
}
