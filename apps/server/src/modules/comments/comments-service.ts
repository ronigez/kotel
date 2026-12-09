import { and, asc, count, countDistinct, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  HELPFUL_AWARDS_PER_PAIR_PER_WEEK,
  startOfIsraelWeek,
  type CommentCreatedDto,
  type CommentDto,
  type CommentTarget,
  type ReactionKind,
} from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import {
  commentReactions,
  commentRevisions,
  comments,
  cubeRequests,
  inquiries,
  pointsLedger,
  users,
  type CommentRow,
} from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { CubesService } from '../cubes/cubes-service.ts';
import type { GamificationService } from '../gamification/gamification-service.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import { threadKey, type PointsService } from '../points/points-service.ts';
import type { Viewer } from '../requests/requests-service.ts';
import type { PublicUsers } from '../users/public-users.ts';

/**
 * תגובות ודיונים, על בקשות ועל פניות.
 *
 * כללי הניקוד כאן:
 * - השתתפות בדיון מזכה פעם אחת לכל דיון, ורק בדיון של מישהו אחר.
 * - "מועילה" מזכה את כותב התגובה פעם אחת לתגובה, לא משנה כמה סימנו.
 * - אותו מסמן יכול לזכות את אותו כותב עד שלוש פעמים בשבוע, כדי ששני משתמשים
 *   לא יצברו נקודות בסימונים הדדיים.
 */

interface Thread {
  type: CommentTarget;
  id: number;
  title: string;
  ownerId: string;
  /** פנייה פרטית: רק הפותח ומנהלים רואים ומגיבים. */
  isPrivate: boolean;
  canComment: boolean;
  /** פנייה פתוחה. תגובה של צוות Flow מעבירה אותה ל"נענתה". */
  isOpenInquiry: boolean;
  inquiryStatus: 'open' | 'answered' | 'closed' | null;
  officialAnswerId: number | null;
  /** תקלה שמשויכת לקובייה: בעלי הקובייה רואים אותה גם כשהיא פרטית. */
  bugCube: { id: number; name: string } | null;
}

export class CommentsService {
  constructor(
    private readonly db: Db,
    private readonly points: PointsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly publicUsers: PublicUsers,
    private readonly gamification: GamificationService,
    private readonly cubes: CubesService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** מאתר את הדיון ובודק שהצופה רשאי לראות אותו. דיון שהצופה לא רשאי לראות נראה לו כלא קיים. */
  async resolveThread(executor: DbExecutor, viewer: Viewer, type: CommentTarget, id: number): Promise<Thread> {
    if (type === 'request') {
      const rows = await executor
        .select()
        .from(cubeRequests)
        .where(and(eq(cubeRequests.id, id), isNull(cubeRequests.deletedAt)))
        .limit(1);
      const request = rows[0];
      if (!request) throw errors.notFound('הבקשה לא נמצאה');
      return {
        type,
        id,
        title: request.title,
        ownerId: request.authorId,
        isPrivate: false,
        canComment: request.mergedIntoId === null,
        isOpenInquiry: false,
        inquiryStatus: null,
        officialAnswerId: null,
        bugCube: null,
      };
    }
    const rows = await executor
      .select()
      .from(inquiries)
      .where(and(eq(inquiries.id, id), isNull(inquiries.deletedAt)))
      .limit(1);
    const inquiry = rows[0];
    const bugCube = inquiry?.type === 'bug' && inquiry.cubeId !== null ? { id: inquiry.cubeId, name: inquiry.cubeName } : null;
    const allowed =
      inquiry &&
      (inquiry.visibility === 'public' ||
        inquiry.authorId === viewer.id ||
        viewer.role === 'admin' ||
        (bugCube !== null && (await this.cubes.isOwner(executor, viewer.id, bugCube.id))));
    if (!inquiry || !allowed) throw errors.notFound('הפנייה לא נמצאה');
    return {
      type,
      id,
      title: inquiry.title,
      ownerId: inquiry.authorId,
      isPrivate: inquiry.visibility === 'private',
      canComment: inquiry.status !== 'closed' || viewer.role === 'admin',
      isOpenInquiry: inquiry.status === 'open',
      inquiryStatus: inquiry.status,
      officialAnswerId: inquiry.officialAnswerId,
      bugCube,
    };
  }

  async list(viewer: Viewer, type: CommentTarget, id: number): Promise<CommentDto[]> {
    const thread = await this.resolveThread(this.db, viewer, type, id);
    const rows = await this.db
      .select()
      .from(comments)
      .where(and(eq(comments.targetType, type), eq(comments.targetId, id), isNull(comments.deletedAt)))
      .orderBy(asc(comments.id));
    return this.toDtos(viewer, rows, thread.officialAnswerId);
  }

  async create(viewer: Viewer, type: CommentTarget, id: number, body: string, official = false): Promise<CommentCreatedDto> {
    if (official && viewer.role !== 'admin') throw errors.forbidden();
    if (official && type !== 'inquiry') throw errors.conflict('תשובה רשמית אפשרית רק בפנייה');
    const now = this.now();
    const result = await this.db.transaction(async (tx) => {
      const thread = await this.resolveThread(tx, viewer, type, id);
      if (!thread.canComment) throw errors.conflict('הדיון נסגר ואי אפשר להוסיף תגובות');

      const inserted = await tx
        .insert(comments)
        .values({ targetType: type, targetId: id, authorId: viewer.id, body, createdAt: now, updatedAt: now })
        .returning();
      const comment = inserted[0]!;
      await this.recount(tx, type, id, now);

      // משתתף בדיון של מישהו אחר מקבל נקודות פעם אחת לכל דיון.
      let pointsAwarded = 0;
      if (thread.ownerId !== viewer.id) {
        pointsAwarded = await this.points.award(
          tx,
          { userId: viewer.id, action: 'discussion_participation', targetType: 'thread', targetId: threadKey(type, id) },
          now,
        );
      }

      const isTeamReply = viewer.role === 'admin';
      if (official) {
        // תשובה רשמית מסמנת את הפנייה כ"נענתה", אלא אם המנהל סגר אותה.
        await tx
          .update(inquiries)
          .set({ officialAnswerId: comment.id, ...(thread.inquiryStatus === 'closed' ? {} : { status: 'answered' as const }), updatedAt: now })
          .where(eq(inquiries.id, id));
        await this.audit.record(
          { action: 'inquiry.official_answer', actor: viewer, targetType: 'inquiry', targetId: String(id), details: { commentId: comment.id }, ip: null },
          tx,
        );
      } else if (type === 'inquiry' && isTeamReply && thread.isOpenInquiry && thread.ownerId !== viewer.id) {
        await tx.update(inquiries).set({ status: 'answered', updatedAt: now }).where(eq(inquiries.id, id));
      }

      // התראה לפותח הדיון ולמי שכבר השתתף בו. בדיון פרטי משתתפים רק הפותח והצוות.
      const participants = await tx
        .selectDistinct({ userId: comments.authorId, role: users.role })
        .from(comments)
        .innerJoin(users, eq(comments.authorId, users.id))
        .where(
          and(eq(comments.targetType, type), eq(comments.targetId, id), isNull(comments.deletedAt), ne(comments.authorId, viewer.id)),
        );
      const cubeOwners = thread.bugCube ? await this.cubes.ownerIds(tx, thread.bugCube.id) : [];
      const base = { kind: 'thread_comment' as const, targetType: type, targetId: id, title: thread.title, fromTeam: isTeamReply };
      if (thread.ownerId !== viewer.id) {
        await this.notifications.create(tx, thread.ownerId, { ...base, isOwner: true }, now);
      }
      // מי שכבר לא רשאי לראות דיון פרטי, למשל בעל קובייה שהוסר, לא מקבל עליו התראות.
      const followers = participants
        .filter((row) => row.userId !== thread.ownerId && (!thread.isPrivate || row.role === 'admin' || cubeOwners.includes(row.userId)))
        .map((row) => row.userId);
      await this.notifications.createMany(tx, followers, { ...base, isOwner: false }, now);

      // בעלי הקובייה מקבלים התראה על תגובה לתקלה ציבורית, גם אם עוד לא השתתפו בדיון.
      if (thread.bugCube && !thread.isPrivate) {
        const notified = new Set([viewer.id, thread.ownerId, ...followers]);
        await this.notifications.createMany(
          tx,
          cubeOwners.filter((userId) => !notified.has(userId)),
          { kind: 'cube_bug_comment', inquiryId: id, title: thread.title, cubeName: thread.bugCube.name },
          now,
        );
      }

      await this.gamification.afterActivity(tx, viewer.id, now);
      return { comment, pointsAwarded, officialAnswerId: official ? comment.id : thread.officialAnswerId };
    });

    const [dto] = await this.toDtos(viewer, [result.comment], result.officialAnswerId);
    return { comment: dto!, pointsAwarded: result.pointsAwarded };
  }

  /** מחיקת תגובה על ידי הכותב או על ידי מנהל. הנקודות שהתגובה הניבה נשללות. */
  async remove(viewer: Viewer, commentId: number, ip: string | null): Promise<void> {
    const now = this.now();
    await this.db.transaction(async (tx) => {
      const comment = await this.requireComment(tx, commentId);
      const isMine = comment.authorId === viewer.id;
      if (!isMine && viewer.role !== 'admin') throw errors.forbidden();

      await tx.update(comments).set({ deletedAt: now, updatedAt: now }).where(eq(comments.id, commentId));
      await this.afterCommentWithdrawn(tx, comment, 'comment_deleted', now);
      if (!isMine) {
        await this.audit.record(
          { action: 'comment.deleted', actor: viewer, targetType: 'comment', targetId: String(commentId), ip },
          tx,
        );
      }
    });
  }

  /**
   * פעולות מנהל על תגובה: הסתרה, החזרה, או עריכת הנוסח.
   * תגובה שנערכה מסומנת "נערך על ידי מנהל", והנוסח המקורי נשמר.
   */
  async moderate(
    admin: Viewer,
    commentId: number,
    change: { hidden?: boolean; body?: string },
    ip: string | null,
  ): Promise<void> {
    const now = this.now();
    await this.db.transaction(async (tx) => {
      const comment = await this.requireComment(tx, commentId);
      const thread = await this.resolveThread(tx, admin, comment.targetType as CommentTarget, comment.targetId);

      if (change.body !== undefined && change.body !== comment.body) {
        await tx.insert(commentRevisions).values({ commentId, editedBy: admin.id, before: comment.body, at: now });
        await tx.update(comments).set({ body: change.body, editedByAdmin: true, updatedAt: now }).where(eq(comments.id, commentId));
        await this.notifications.create(tx, comment.authorId, { kind: 'comment_moderated', title: thread.title, action: 'edited' }, now);
        await this.audit.record(
          { action: 'comment.edited', actor: admin, targetType: 'comment', targetId: String(commentId), ip },
          tx,
        );
      }

      if (change.hidden !== undefined && change.hidden !== comment.isHidden) {
        await tx.update(comments).set({ isHidden: change.hidden, updatedAt: now }).where(eq(comments.id, commentId));
        if (change.hidden) {
          await this.afterCommentWithdrawn(tx, comment, 'comment_hidden', now);
          await this.notifications.create(tx, comment.authorId, { kind: 'comment_moderated', title: thread.title, action: 'hidden' }, now);
        } else {
          await this.recount(tx, comment.targetType as CommentTarget, comment.targetId, now);
        }
        await this.audit.record(
          {
            action: change.hidden ? 'comment.hidden' : 'comment.restored',
            actor: admin,
            targetType: 'comment',
            targetId: String(commentId),
            ip,
          },
          tx,
        );
      }
    });
  }

  /** לייק או סימון "מועילה", והסרה שלהם. */
  async react(viewer: Viewer, commentId: number, kind: ReactionKind, on: boolean): Promise<CommentDto> {
    const now = this.now();
    const updated = await this.db.transaction(async (tx) => {
      const comment = await this.requireComment(tx, commentId);
      if (comment.isHidden) throw errors.notFound('התגובה לא נמצאה');
      const thread = await this.resolveThread(tx, viewer, comment.targetType as CommentTarget, comment.targetId);
      if (comment.authorId === viewer.id) {
        throw errors.conflict(kind === 'like' ? 'אי אפשר לעשות לייק לתגובה של עצמך' : 'אי אפשר לסמן תגובה של עצמך כמועילה');
      }

      const changed = on
        ? await tx
            .insert(commentReactions)
            .values({ commentId, userId: viewer.id, kind, createdAt: now })
            .onConflictDoNothing()
            .returning({ kind: commentReactions.kind })
        : await tx
            .delete(commentReactions)
            .where(and(eq(commentReactions.commentId, commentId), eq(commentReactions.userId, viewer.id), eq(commentReactions.kind, kind)))
            .returning({ kind: commentReactions.kind });

      if (changed.length > 0) {
        const total = (
          await tx
            .select({ value: count() })
            .from(commentReactions)
            .where(and(eq(commentReactions.commentId, commentId), eq(commentReactions.kind, kind)))
        )[0]!.value;
        await tx
          .update(comments)
          .set(kind === 'like' ? { likeCount: total } : { helpfulCount: total })
          .where(eq(comments.id, commentId));

        if (kind === 'helpful') {
          const target = { userId: comment.authorId, action: 'helpful_comment' as const, targetType: 'comment', targetId: commentId };
          if (on && (await this.underHelpfulCap(tx, viewer.id, comment.authorId, now))) {
            const awarded = await this.points.award(tx, target, now);
            if (awarded > 0) {
              await this.notifications.create(
                tx,
                comment.authorId,
                { kind: 'comment_helpful', targetType: thread.type, targetId: thread.id, title: thread.title },
                now,
              );
            }
          } else if (!on && total === 0) {
            await this.points.revoke(tx, target, 'helpful_removed', now);
          }
          await this.gamification.afterActivity(tx, comment.authorId, now);
        }
      }
      return { row: await this.requireComment(tx, commentId), officialAnswerId: thread.officialAnswerId };
    });
    const [dto] = await this.toDtos(viewer, [updated.row], updated.officialAnswerId);
    return dto!;
  }

  /* ---------------------------- עזר ---------------------------- */

  /**
   * בודק אם המסמן עוד יכול לזכות את הכותב בנקודות השבוע.
   * סופרים בכמה תגובות שונות של אותו כותב המסמן כבר סימן "מועילה" השבוע.
   */
  private async underHelpfulCap(executor: DbExecutor, markerId: string, authorId: string, now: Date): Promise<boolean> {
    const rows = await executor
      .select({ value: countDistinct(commentReactions.commentId) })
      .from(commentReactions)
      .innerJoin(comments, eq(commentReactions.commentId, comments.id))
      .where(
        and(
          eq(commentReactions.userId, markerId),
          eq(commentReactions.kind, 'helpful'),
          eq(comments.authorId, authorId),
          gte(commentReactions.createdAt, startOfIsraelWeek(now)),
        ),
      );
    // הסימון הנוכחי כבר נספר, ולכן ההשוואה היא "עד וכולל".
    return (rows[0]?.value ?? 0) <= HELPFUL_AWARDS_PER_PAIR_PER_WEEK;
  }

  /** תגובה נמחקה או הוסתרה: מעדכנים את המונה ושוללים את הנקודות שהיא הניבה. */
  private async afterCommentWithdrawn(executor: DbExecutor, comment: CommentRow, reason: string, now: Date): Promise<void> {
    const type = comment.targetType as CommentTarget;
    await this.recount(executor, type, comment.targetId, now);
    await this.points.revokeAllForTarget(executor, 'comment', comment.id, reason, now);
    // תגובה שנמחקה או הוסתרה לא יכולה להישאר התשובה הרשמית.
    if (type === 'inquiry') {
      await executor
        .update(inquiries)
        .set({ officialAnswerId: null })
        .where(and(eq(inquiries.id, comment.targetId), eq(inquiries.officialAnswerId, comment.id)));
    }

    // נקודות ההשתתפות נשארות רק אם לכותב נשארה תגובה גלויה אחרת באותו דיון.
    const remaining = await executor
      .select({ value: count() })
      .from(comments)
      .where(
        and(
          eq(comments.targetType, type),
          eq(comments.targetId, comment.targetId),
          eq(comments.authorId, comment.authorId),
          isNull(comments.deletedAt),
          eq(comments.isHidden, false),
        ),
      );
    if ((remaining[0]?.value ?? 0) === 0) {
      await this.points.revoke(
        executor,
        {
          userId: comment.authorId,
          action: 'discussion_participation',
          targetType: 'thread',
          targetId: threadKey(type, comment.targetId),
        },
        reason,
        now,
      );
    }
  }

  private async recount(executor: DbExecutor, type: CommentTarget, id: number, now: Date): Promise<void> {
    const visible = sql`(select count(*)::int from ${comments} where ${comments.targetType} = ${type} and ${comments.targetId} = ${id} and ${comments.deletedAt} is null and ${comments.isHidden} = false)`;
    if (type === 'request') {
      await executor.update(cubeRequests).set({ commentCount: visible }).where(eq(cubeRequests.id, id));
    } else {
      await executor.update(inquiries).set({ commentCount: visible, lastActivityAt: now }).where(eq(inquiries.id, id));
    }
  }

  private async requireComment(executor: DbExecutor, id: number): Promise<CommentRow> {
    const rows = await executor
      .select()
      .from(comments)
      .where(and(eq(comments.id, id), isNull(comments.deletedAt)))
      .limit(1);
    if (!rows[0]) throw errors.notFound('התגובה לא נמצאה');
    return rows[0];
  }

  private async toDtos(viewer: Viewer, rows: CommentRow[], officialAnswerId: number | null = null): Promise<CommentDto[]> {
    if (rows.length === 0) return [];
    const isAdmin = viewer.role === 'admin';
    const [cards, mine] = await Promise.all([
      this.publicUsers.cards(
        this.db,
        rows.map((row) => row.authorId),
      ),
      this.db
        .select({ commentId: commentReactions.commentId, kind: commentReactions.kind })
        .from(commentReactions)
        .where(
          and(
            eq(commentReactions.userId, viewer.id),
            inArray(
              commentReactions.commentId,
              rows.map((row) => row.id),
            ),
          ),
        ),
    ]);
    const reacted = new Set(mine.map((row) => `${row.commentId}:${row.kind}`));

    return rows.map((row) => {
      const isMine = row.authorId === viewer.id;
      // תוכן של תגובה מוסתרת נשלח רק למנהלים. משתמש רגיל מקבל רק את העובדה שהיא הוסתרה.
      const showBody = !row.isHidden || isAdmin;
      return {
        id: row.id,
        body: showBody ? row.body : '',
        createdAt: row.createdAt.toISOString(),
        author: cards.get(row.authorId)!,
        likeCount: row.likeCount,
        helpfulCount: row.helpfulCount,
        likedByMe: reacted.has(`${row.id}:like`),
        helpfulByMe: reacted.has(`${row.id}:helpful`),
        isMine,
        editedByAdmin: row.editedByAdmin,
        isHidden: row.isHidden,
        canDelete: isMine || isAdmin,
        isOfficialAnswer: row.id === officialAnswerId && !row.isHidden,
      };
    });
  }

  /** כמה תגובות נכתבו בכל דיון מאז תאריך מסוים. משמש לזיהוי "דיון חם". */
  async recentCounts(executor: DbExecutor, type: CommentTarget, ids: readonly number[], since: Date): Promise<Map<number, number>> {
    const result = new Map<number, number>();
    if (ids.length === 0) return result;
    const rows = await executor
      .select({ targetId: comments.targetId, value: count() })
      .from(comments)
      .where(
        and(
          eq(comments.targetType, type),
          inArray(comments.targetId, [...ids]),
          gte(comments.createdAt, since),
          isNull(comments.deletedAt),
          eq(comments.isHidden, false),
        ),
      )
      .groupBy(comments.targetId);
    for (const row of rows) result.set(row.targetId, row.value);
    return result;
  }
}

/** לשימוש שירותים אחרים שצריכים לדעת אם למשתמש יש זיכוי פעיל על פריט. */
export async function hasActivePoints(executor: DbExecutor, action: string, targetType: string, targetId: string): Promise<boolean> {
  const rows = await executor
    .select({ id: pointsLedger.id })
    .from(pointsLedger)
    .where(
      and(
        eq(pointsLedger.action, action),
        eq(pointsLedger.targetType, targetType),
        eq(pointsLedger.targetId, targetId),
        isNull(pointsLedger.reversedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
