import { and, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, ne, or, type SQL } from 'drizzle-orm';
import {
  DEFAULT_VISIBILITY,
  HOT_DISCUSSION_THRESHOLD,
  MAX_INQUIRIES_PER_DAY,
  type BugRegistryDto,
  type BugRegistryQuery,
  type InquiryAdminUpdate,
  type InquiryDetailDto,
  type InquiryInput,
  type InquiryStatus,
  type InquirySummaryDto,
  type InquiryType,
  type NotificationPayload,
} from '@kotel/shared';
import type { Db } from '../../db/client.ts';
import { comments, inquiries, users, type InquiryRow } from '../../db/schema.ts';
import { AppError, errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { CommentsService } from '../comments/comments-service.ts';
import type { GamificationService } from '../gamification/gamification-service.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import { WEEK_MS, type PointsService } from '../points/points-service.ts';
import type { Viewer } from '../requests/requests-service.ts';
import type { PublicUsers } from '../users/public-users.ts';

/**
 * פניות: שאלות על קוביות, הצעות לשיפור ודיווחי תקלות.
 *
 * כללי הפרטיות נאכפים כאן:
 * - פנייה פרטית גלויה רק לפותח שלה ולמנהלי Flow. לכל אחד אחר היא לא קיימת.
 * - בדיווח על תקלה, זהות המדווח מוסתרת ממשתמשים רגילים גם אחרי שמנהל חשף
 *   את הדיווח לציבור.
 */

export interface InquiryFilters {
  type?: InquiryType;
  status?: InquiryStatus;
  q?: string;
  mine: boolean;
  answer?: 'awaiting' | 'answered';
  limit: number;
}

const DAY_MS = 24 * 3_600_000;
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

export class InquiriesService {
  constructor(
    private readonly db: Db,
    private readonly points: PointsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly publicUsers: PublicUsers,
    private readonly commentsService: CommentsService,
    private readonly gamification: GamificationService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** התנאי שקובע אילו פניות הצופה רשאי לראות. */
  private visibleTo(viewer: Viewer): SQL {
    const notDeleted = isNull(inquiries.deletedAt);
    if (viewer.role === 'admin') return notDeleted;
    return and(notDeleted, or(eq(inquiries.visibility, 'public'), eq(inquiries.authorId, viewer.id)))!;
  }

  async list(viewer: Viewer, filters: InquiryFilters): Promise<InquirySummaryDto[]> {
    const conditions: SQL[] = [this.visibleTo(viewer)];
    if (filters.type) conditions.push(eq(inquiries.type, filters.type));
    if (filters.status) conditions.push(eq(inquiries.status, filters.status));
    if (filters.mine) conditions.push(eq(inquiries.authorId, viewer.id));
    if (filters.answer === 'awaiting') {
      conditions.push(ne(inquiries.type, 'bug'), ne(inquiries.status, 'closed'), isNull(inquiries.officialAnswerId));
    } else if (filters.answer === 'answered') {
      conditions.push(isNotNull(inquiries.officialAnswerId));
    }
    if (filters.q) {
      const pattern = `%${escapeLike(filters.q)}%`;
      conditions.push(or(ilike(inquiries.title, pattern), ilike(inquiries.body, pattern), ilike(inquiries.cubeName, pattern))!);
    }
    const rows = await this.db
      .select()
      .from(inquiries)
      .where(and(...conditions))
      .orderBy(desc(inquiries.lastActivityAt), desc(inquiries.id))
      .limit(filters.limit);
    return this.toSummaries(viewer, rows);
  }

  async listBugs(viewer: Viewer, filters: BugRegistryQuery): Promise<BugRegistryDto> {
    const baseConditions: SQL[] = [eq(inquiries.type, 'bug'), isNull(inquiries.deletedAt)];
    if (viewer.role !== 'admin') baseConditions.push(eq(inquiries.visibility, 'public'));
    const conditions = [...baseConditions];
    if (filters.filter === 'open') conditions.push(inArray(inquiries.bugStatus, ['new', 'in_progress']));
    else if (filters.filter === 'public') conditions.push(eq(inquiries.visibility, 'public'));
    else if (filters.filter === 'private') conditions.push(eq(inquiries.visibility, 'private'));
    else if (filters.filter === 'resolved') conditions.push(inArray(inquiries.bugStatus, ['resolved', 'closed']));
    if (filters.q) {
      const pattern = `%${escapeLike(filters.q)}%`;
      conditions.push(ilike(inquiries.title, pattern));
    }
    if (filters.status) conditions.push(eq(inquiries.bugStatus, filters.status));
    if (filters.visibility) conditions.push(eq(inquiries.visibility, filters.visibility));
    if (filters.authorId) conditions.push(eq(inquiries.authorId, filters.authorId));

    const where = and(...conditions);
    const baseWhere = and(...baseConditions);
    const bugRows = this.db
      .select({ inquiry: inquiries, authorRealName: users.realName })
      .from(inquiries)
      .innerJoin(users, eq(inquiries.authorId, users.id))
      .where(where)
      .orderBy(desc(inquiries.createdAt), desc(inquiries.id));
    const [totalRows, rows, summaryRows, authorRows] = await Promise.all([
      this.db.select({ value: count() }).from(inquiries).where(where),
      filters.limit === undefined ? bugRows : bugRows.limit(filters.limit),
      this.db
        .select({ status: inquiries.bugStatus, visibility: inquiries.visibility, value: count() })
        .from(inquiries)
        .where(baseWhere)
        .groupBy(inquiries.bugStatus, inquiries.visibility),
      viewer.role === 'admin'
        ? this.db
            .select({ id: users.id, name: users.realName })
            .from(inquiries)
            .innerJoin(users, eq(inquiries.authorId, users.id))
            .where(baseWhere)
            .groupBy(users.id, users.realName)
            .orderBy(users.realName)
        : Promise.resolve([] as { id: string; name: string }[]),
    ]);

    return {
      total: totalRows[0]?.value ?? 0,
      summary: {
        total: summaryRows.reduce((total, row) => total + row.value, 0),
        open: summaryRows.reduce((total, row) => total + (row.status === 'new' || row.status === 'in_progress' ? row.value : 0), 0),
        inProgress: summaryRows.reduce((total, row) => total + (row.status === 'in_progress' ? row.value : 0), 0),
        public: summaryRows.reduce((total, row) => total + (row.visibility === 'public' ? row.value : 0), 0),
      },
      authors: authorRows,
      items: rows.map(({ inquiry, authorRealName }) => ({
        id: inquiry.id,
        title: inquiry.title,
        excerpt: inquiry.body.length > 240 ? `${inquiry.body.slice(0, 240)}…` : inquiry.body,
        authorName: viewer.role === 'admin' ? authorRealName : null,
        openedAt: inquiry.createdAt.toISOString(),
        updatedAt: inquiry.updatedAt.toISOString(),
        status: inquiry.bugStatus,
        visibility: inquiry.visibility,
      })),
    };
  }

  /** "הכי מדוברים השבוע": פניות ציבוריות עם הכי הרבה תגובות בשבעת הימים האחרונים. */
  async hot(viewer: Viewer, limit = 5): Promise<InquirySummaryDto[]> {
    const since = new Date(this.now().getTime() - WEEK_MS);
    const candidates = await this.db
      .select()
      .from(inquiries)
      .where(and(isNull(inquiries.deletedAt), eq(inquiries.visibility, 'public'), gte(inquiries.lastActivityAt, since)))
      .orderBy(desc(inquiries.lastActivityAt))
      .limit(100);
    const summaries = await this.toSummaries(viewer, candidates);
    return summaries
      .filter((summary) => summary.weeklyComments > 0)
      .sort((a, b) => b.weeklyComments - a.weeklyComments || b.lastActivityAt.localeCompare(a.lastActivityAt))
      .slice(0, limit);
  }

  async get(viewer: Viewer, id: number): Promise<InquiryDetailDto> {
    const row = await this.requireVisible(viewer, id);
    const [summary] = await this.toSummaries(viewer, [row]);
    const isAdmin = viewer.role === 'admin';
    const isMine = row.authorId === viewer.id;
    return {
      ...summary!,
      body: row.body,
      canComment: row.status !== 'closed' || isAdmin,
      // הפותח יכול למחוק פנייה כל עוד אף אחד לא הגיב עליה.
      canDelete: isAdmin || (isMine && row.commentCount === 0),
    };
  }

  async create(viewer: Viewer, input: InquiryInput): Promise<{ id: number }> {
    const now = this.now();
    const recent = await this.db
      .select({ value: count() })
      .from(inquiries)
      .where(and(eq(inquiries.authorId, viewer.id), gte(inquiries.createdAt, new Date(now.getTime() - DAY_MS))));
    if ((recent[0]?.value ?? 0) >= MAX_INQUIRIES_PER_DAY) {
      throw new AppError(429, 'LIMIT_REACHED', `אפשר לפתוח עד ${MAX_INQUIRIES_PER_DAY} פניות ביממה. נסו שוב מחר`);
    }
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(inquiries)
        .values({
          ...input,
          authorId: viewer.id,
          visibility: DEFAULT_VISIBILITY[input.type],
          createdAt: now,
          updatedAt: now,
          lastActivityAt: now,
        })
        .returning({ id: inquiries.id });
      await this.gamification.afterActivity(tx, viewer.id, now);
      return { id: inserted[0]!.id };
    });
  }

  /** מחיקה רכה. הנקודות שהפנייה והדיון בה הניבו נשללות. */
  async remove(viewer: Viewer, id: number, ip: string | null): Promise<void> {
    const row = await this.requireVisible(viewer, id);
    const isAdmin = viewer.role === 'admin';
    const isMine = row.authorId === viewer.id;
    if (!isAdmin && !isMine) throw errors.forbidden();
    if (!isAdmin && row.commentCount > 0) {
      throw errors.conflict('אי אפשר למחוק פנייה שכבר הגיבו עליה. אפשר לפנות לצוות Flow');
    }
    const now = this.now();
    await this.db.transaction(async (tx) => {
      await tx.update(inquiries).set({ deletedAt: now, updatedAt: now }).where(eq(inquiries.id, id));
      await this.points.revokeAllForTarget(tx, 'inquiry', id, 'inquiry_deleted', now);
      await this.points.revokeThread(tx, 'inquiry', id, 'inquiry_deleted', now);
      if (!isMine) {
        await this.notifications.create(tx, row.authorId, { kind: 'inquiry_updated', inquiryId: id, title: row.title, change: 'removed' }, now);
        await this.audit.record(
          { action: 'inquiry.deleted', actor: viewer, targetType: 'inquiry', targetId: String(id), details: { title: row.title }, ip },
          tx,
        );
      }
    });
  }

  /** פעולות מנהל: שינוי פרטיות, שינוי סטטוס, ואימות תקלה. */
  async adminUpdate(admin: Viewer, id: number, change: InquiryAdminUpdate, ip: string | null): Promise<void> {
    const row = await this.requireVisible(admin, id);
    if (change.bugVerified !== undefined && row.type !== 'bug') {
      throw errors.conflict('אפשר לאמת רק דיווח על תקלה');
    }
    const now = this.now();
    await this.db.transaction(async (tx) => {
      const set: Partial<InquiryRow> = {};
      const changes: Extract<NotificationPayload, { kind: 'inquiry_updated' }>['change'][] = [];

      if (change.visibility && change.visibility !== row.visibility) {
        set.visibility = change.visibility;
        if (change.visibility === 'public') set.lastActivityAt = now;
        changes.push(change.visibility === 'public' ? 'made_public' : 'made_private');
      }
      if (change.bugStatus !== undefined) {
        if (row.type !== 'bug') throw errors.conflict('אפשר לעדכן סטטוס רק לדיווח על תקלה');
        if (change.bugStatus !== row.bugStatus) {
          set.bugStatus = change.bugStatus;
          set.lastActivityAt = now;
        }
      }
      if (change.status && change.status !== row.status) {
        set.status = change.status;
        changes.push(change.status === 'open' ? 'reopened' : change.status);
      }
      if (change.officialAnswerId !== undefined && change.officialAnswerId !== row.officialAnswerId) {
        if (change.officialAnswerId !== null) {
          const answer = await tx
            .select({ id: comments.id, authorId: comments.authorId })
            .from(comments)
            .where(
              and(
                eq(comments.id, change.officialAnswerId),
                eq(comments.targetType, 'inquiry'),
                eq(comments.targetId, id),
                isNull(comments.deletedAt),
                eq(comments.isHidden, false),
              ),
            )
            .limit(1);
          if (answer.length === 0) throw errors.notFound('התגובה לא נמצאה בפנייה הזו');
          // סימון תשובה רשמית מסמן את הפנייה כ"נענתה", אלא אם היא סגורה.
          if (row.status === 'open' && change.status === undefined) set.status = 'answered';
          // פותח הפנייה מקבל "נענתה" גם אם צוות Flow כבר הגיב קודם.
          if (!changes.includes('answered')) changes.push('answered');
          // כותב התגובה שנבחרה מקבל התראה, אם הוא לא המנהל עצמו ולא פותח הפנייה.
          const answerAuthor = answer[0]!.authorId;
          if (answerAuthor !== admin.id && answerAuthor !== row.authorId) {
            await this.notifications.create(tx, answerAuthor, { kind: 'official_answer', inquiryId: id, title: row.title }, now);
          }
          set.lastActivityAt = now;
        }
        set.officialAnswerId = change.officialAnswerId;
      }
      if (change.bugVerified !== undefined && change.bugVerified !== row.bugVerified) {
        set.bugVerified = change.bugVerified;
        const target = { userId: row.authorId, action: 'bug_verified' as const, targetType: 'inquiry', targetId: id };
        if (change.bugVerified) {
          await this.points.award(tx, target, now);
          changes.push('bug_verified');
        } else {
          await this.points.revoke(tx, target, 'verification_removed', now);
        }
      }
      if (Object.keys(set).length === 0) return;

      await tx.update(inquiries).set({ ...set, updatedAt: now }).where(eq(inquiries.id, id));
      if (row.authorId !== admin.id) {
        for (const item of changes) {
          await this.notifications.create(tx, row.authorId, { kind: 'inquiry_updated', inquiryId: id, title: row.title, change: item }, now);
        }
      }
      await this.gamification.afterActivity(tx, row.authorId, now);
      await this.audit.record(
        { action: 'inquiry.updated', actor: admin, targetType: 'inquiry', targetId: String(id), details: { ...change }, ip },
        tx,
      );
    });
  }

  private async requireVisible(viewer: Viewer, id: number): Promise<InquiryRow> {
    const rows = await this.db
      .select()
      .from(inquiries)
      .where(and(eq(inquiries.id, id), this.visibleTo(viewer)))
      .limit(1);
    // פנייה פרטית של מישהו אחר מחזירה "לא נמצאה", כדי לא לחשוף שהיא קיימת.
    if (!rows[0]) throw errors.notFound('הפנייה לא נמצאה');
    return rows[0];
  }

  private async toSummaries(viewer: Viewer, rows: InquiryRow[]): Promise<InquirySummaryDto[]> {
    if (rows.length === 0) return [];
    const isAdmin = viewer.role === 'admin';
    const since = new Date(this.now().getTime() - WEEK_MS);
    const authorIds = rows.map((row) => row.authorId);
    const [cards, weekly, realNames] = await Promise.all([
      this.publicUsers.cards(this.db, authorIds),
      this.commentsService.recentCounts(
        this.db,
        'inquiry',
        rows.map((row) => row.id),
        since,
      ),
      isAdmin
        ? this.db.select({ id: users.id, realName: users.realName }).from(users).where(inArray(users.id, authorIds))
        : Promise.resolve([] as { id: string; realName: string }[]),
    ]);
    const names = new Map(realNames.map((row) => [row.id, row.realName]));

    return rows.map((row) => {
      const weeklyComments = weekly.get(row.id) ?? 0;
      // מדווח על תקלה נשאר אנונימי למשתמשים רגילים, גם כשהדיווח ציבורי.
      const showAuthor = isAdmin || row.type !== 'bug';
      const summary: InquirySummaryDto = {
        id: row.id,
        type: row.type,
        visibility: row.visibility,
        status: row.status,
        ...(row.type === 'bug' ? { bugStatus: row.bugStatus } : {}),
        title: row.title,
        cubeName: row.cubeName,
        bugVerified: row.bugVerified,
        commentCount: row.commentCount,
        weeklyComments,
        isHot: weeklyComments >= HOT_DISCUSSION_THRESHOLD,
        isMine: row.authorId === viewer.id,
        hasOfficialAnswer: row.officialAnswerId !== null,
        createdAt: row.createdAt.toISOString(),
        lastActivityAt: row.lastActivityAt.toISOString(),
        author: showAuthor ? (cards.get(row.authorId) ?? null) : null,
      };
      if (isAdmin) summary.authorRealName = names.get(row.authorId);
      return summary;
    });
  }
}
