import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  AUTHOR_DELETABLE_STATUSES,
  AUTHOR_EDITABLE_STATUSES,
  MAX_REQUESTS_PER_DAY,
  VOTABLE_STATUSES,
  isAvatarKey,
  type ChangeStatusInput,
  type RequestDetailDto,
  type RequestInput,
  type RequestListDto,
  type RequestSort,
  type RequestStatus,
  type RequestSummaryDto,
  type Role,
  type SimilarRequestDto,
  type VoteResultDto,
} from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import {
  cubeRequests,
  requestRevisions,
  requestStatusHistory,
  requestVotes,
  users,
  type CubeRequestRow,
  type UserRow,
} from '../../db/schema.ts';
import { AppError, errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { GamificationService } from '../gamification/gamification-service.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import type { PointsService } from '../points/points-service.ts';

/**
 * בקשות לקוביות חדשות: הגשה, הצבעות, עריכה, סטטוסים ואיחוד כפולות.
 *
 * כל כללי ההרשאה נמצאים כאן, בשרת:
 * - משתמש רגיל לא מקבל את זהות המגיש, בשום תשובה.
 * - משתמש עורך ומוחק רק בקשות של עצמו, ורק בסטטוסים שמותר.
 * - שינוי סטטוס ואיחוד שמורים למנהלי Flow.
 *
 * כל פעולה שמשנה גם נתונים וגם ניקוד רצה בטרנזקציה אחת, כך שלא ייתכן מצב
 * שבו הצבעה נשמרה והנקודות לא, או להפך.
 */

export interface Viewer {
  id: string;
  role: Role;
}

export interface RequestListFilters {
  sort: RequestSort;
  status?: RequestStatus;
  q?: string;
  mine: boolean;
  limit: number;
  offset: number;
}

const EDITABLE_FIELDS = ['title', 'description', 'need', 'importance', 'benefit', 'extra'] as const;
const POINTS_TARGET = 'request';
const DAY_MS = 24 * 3_600_000;

const isVotable = (status: RequestStatus): boolean => VOTABLE_STATUSES.includes(status);

/** מונע מתווים מיוחדים של LIKE (‎%‎ ו-‎_‎) בחיפוש של המשתמש להתנהג כתווים כלליים. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export class RequestsService {
  private trigramSupport: Promise<boolean> | null = null;

  constructor(
    private readonly db: Db,
    private readonly points: PointsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly gamification: GamificationService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /* ---------------------------- קריאה ---------------------------- */

  async list(viewer: Viewer, filters: RequestListFilters): Promise<RequestListDto> {
    const conditions: SQL[] = [isNull(cubeRequests.deletedAt), isNull(cubeRequests.mergedIntoId)];
    if (filters.status) conditions.push(eq(cubeRequests.status, filters.status));
    if (filters.mine) conditions.push(eq(cubeRequests.authorId, viewer.id));
    if (filters.q) conditions.push(await this.searchCondition(filters.q));
    const where = and(...conditions);

    const order =
      filters.sort === 'top'
        ? [desc(cubeRequests.voteCount), desc(cubeRequests.createdAt)]
        : [desc(cubeRequests.createdAt)];

    const [rows, totals] = await Promise.all([
      this.db
        .select({ request: cubeRequests, votedBy: requestVotes.userId, author: users })
        .from(cubeRequests)
        .innerJoin(users, eq(cubeRequests.authorId, users.id))
        .leftJoin(
          requestVotes,
          and(eq(requestVotes.requestId, cubeRequests.id), eq(requestVotes.userId, viewer.id)),
        )
        .where(where)
        .orderBy(...order, desc(cubeRequests.id))
        .limit(filters.limit)
        .offset(filters.offset),
      this.db.select({ value: count() }).from(cubeRequests).where(where),
    ]);

    return {
      items: rows.map((row) => this.toSummary(viewer, row.request, row.votedBy !== null, row.author)),
      total: totals[0]?.value ?? 0,
    };
  }

  async get(viewer: Viewer, id: number): Promise<RequestDetailDto> {
    const rows = await this.db
      .select({ request: cubeRequests, votedBy: requestVotes.userId, author: users })
      .from(cubeRequests)
      .innerJoin(users, eq(cubeRequests.authorId, users.id))
      .leftJoin(requestVotes, and(eq(requestVotes.requestId, cubeRequests.id), eq(requestVotes.userId, viewer.id)))
      .where(and(eq(cubeRequests.id, id), isNull(cubeRequests.deletedAt)))
      .limit(1);
    const row = rows[0];
    if (!row) throw errors.notFound('הבקשה לא נמצאה');

    const { request } = row;
    const isAdmin = viewer.role === 'admin';
    const isMine = request.authorId === viewer.id;
    const isMerged = request.mergedIntoId !== null;

    const history = await this.db
      .select()
      .from(requestStatusHistory)
      .where(eq(requestStatusHistory.requestId, id))
      .orderBy(asc(requestStatusHistory.id));

    const detail: RequestDetailDto = {
      ...this.toSummary(viewer, request, row.votedBy !== null, row.author),
      need: request.need,
      importance: request.importance,
      benefit: request.benefit,
      extra: request.extra,
      statusNote: request.statusNote,
      updatedAt: request.updatedAt.toISOString(),
      history: history.map((entry) => ({
        from: entry.fromStatus,
        to: entry.toStatus,
        note: entry.note,
        at: entry.at.toISOString(),
      })),
      canEdit: !isMerged && (isAdmin || (isMine && AUTHOR_EDITABLE_STATUSES.includes(request.status))),
      canDelete: isAdmin || (!isMerged && isMine && AUTHOR_DELETABLE_STATUSES.includes(request.status)),
      mergedIntoId: request.mergedIntoId,
    };

    if (isAdmin) {
      const revisions = await this.db
        .select()
        .from(requestRevisions)
        .where(eq(requestRevisions.requestId, id))
        .orderBy(desc(requestRevisions.id));
      detail.revisions = revisions.map((revision) => ({
        at: revision.at.toISOString(),
        editedByAdmin: revision.editedByAdmin,
        before: revision.before,
      }));
    }
    return detail;
  }

  /** בקשות עם שם דומה. מוצגות בזמן ההגשה, כדי שמשתמש יצביע לבקשה קיימת במקום לפתוח כפולה. */
  async findSimilar(title: string, limit = 5): Promise<SimilarRequestDto[]> {
    const text = title.trim();
    if (text.length < 3) return [];
    const visible = and(isNull(cubeRequests.deletedAt), isNull(cubeRequests.mergedIntoId));
    const columns = {
      id: cubeRequests.id,
      title: cubeRequests.title,
      status: cubeRequests.status,
      voteCount: cubeRequests.voteCount,
    };

    if (await this.hasTrigram()) {
      const score = sql<number>`greatest(similarity(${cubeRequests.title}, ${text}), word_similarity(${text}, ${cubeRequests.title}))`;
      return this.db
        .select(columns)
        .from(cubeRequests)
        .where(and(visible, sql`${score} > 0.3`))
        .orderBy(desc(score), desc(cubeRequests.voteCount))
        .limit(limit);
    }

    // בלי pg_trgm: התאמה לפי מילים שלמות מתוך השם.
    const words = text.split(/\s+/).filter((word) => word.length >= 3).slice(0, 6);
    if (words.length === 0) return [];
    return this.db
      .select(columns)
      .from(cubeRequests)
      .where(and(visible, or(...words.map((word) => ilike(cubeRequests.title, `%${escapeLike(word)}%`)))))
      .orderBy(desc(cubeRequests.voteCount))
      .limit(limit);
  }

  /* ---------------------------- כתיבה ---------------------------- */

  async create(viewer: Viewer, input: RequestInput): Promise<{ id: number; pointsAwarded: number }> {
    const now = this.now();
    const recent = await this.db
      .select({ value: count() })
      .from(cubeRequests)
      .where(and(eq(cubeRequests.authorId, viewer.id), gte(cubeRequests.createdAt, new Date(now.getTime() - DAY_MS))));
    if ((recent[0]?.value ?? 0) >= MAX_REQUESTS_PER_DAY) {
      throw new AppError(
        429,
        'LIMIT_REACHED',
        `אפשר להגיש עד ${MAX_REQUESTS_PER_DAY} בקשות ביממה. נסו שוב מחר`,
      );
    }

    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(cubeRequests)
        .values({ ...input, authorId: viewer.id, createdAt: now, updatedAt: now })
        .returning({ id: cubeRequests.id });
      const id = inserted[0]!.id;
      await tx.insert(requestStatusHistory).values({ requestId: id, fromStatus: null, toStatus: 'new', at: now });
      const pointsAwarded = await this.points.award(
        tx,
        { userId: viewer.id, action: 'request_submitted', targetType: POINTS_TARGET, targetId: id },
        now,
      );
      await this.gamification.afterActivity(tx, viewer.id, now);
      return { id, pointsAwarded };
    });
  }

  async update(viewer: Viewer, id: number, input: RequestInput, ip: string | null): Promise<void> {
    const request = await this.requireVisible(this.db, id);
    const isAdmin = viewer.role === 'admin';
    const isMine = request.authorId === viewer.id;
    if (!isAdmin && !isMine) throw errors.forbidden();
    if (request.mergedIntoId !== null) throw errors.conflict('הבקשה אוחדה לבקשה אחרת ואי אפשר לערוך אותה');
    if (!isAdmin && !AUTHOR_EDITABLE_STATUSES.includes(request.status)) {
      throw errors.conflict('אי אפשר לערוך בקשה אחרי שאושרה לפיתוח. אפשר לפנות לצוות Flow');
    }

    const before: Record<string, string> = {};
    for (const field of EDITABLE_FIELDS) {
      if (request[field] !== input[field]) before[field] = request[field];
    }
    if (Object.keys(before).length === 0) return;

    const now = this.now();
    await this.db.transaction(async (tx) => {
      await tx.insert(requestRevisions).values({
        requestId: id,
        editedBy: viewer.id,
        editedByAdmin: isAdmin && !isMine,
        before,
        at: now,
      });
      await tx.update(cubeRequests).set({ ...input, updatedAt: now }).where(eq(cubeRequests.id, id));
      if (isAdmin && !isMine) {
        await this.audit.record({
          action: 'request.edited',
          actor: viewer,
          targetType: 'request',
          targetId: String(id),
          details: { fields: Object.keys(before) },
          ip,
        }, tx);
      }
    });
  }

  /**
   * מחיקת בקשה. הנקודות שהבקשה הניבה נשללות: גם של המגיש וגם של מי שהצביע.
   * המחיקה רכה, כך שהבקשה נשארת לתיעוד ולא מוצגת יותר.
   */
  async remove(viewer: Viewer, id: number, ip: string | null): Promise<void> {
    const request = await this.requireVisible(this.db, id);
    const isAdmin = viewer.role === 'admin';
    const isMine = request.authorId === viewer.id;
    if (!isAdmin && !isMine) throw errors.forbidden();
    if (!isAdmin && (request.mergedIntoId !== null || !AUTHOR_DELETABLE_STATUSES.includes(request.status))) {
      throw errors.conflict('אפשר למחוק בקשה רק כשהיא בסטטוס "חדשה". אפשר לפנות לצוות Flow');
    }

    const now = this.now();
    await this.db.transaction(async (tx) => {
      await tx.update(cubeRequests).set({ deletedAt: now, updatedAt: now }).where(eq(cubeRequests.id, id));
      await this.points.revokeAllForTarget(tx, POINTS_TARGET, id, 'request_deleted', now);
      await this.points.revokeThread(tx, POINTS_TARGET, id, 'request_deleted', now);
      if (!isMine) {
        await this.notifications.create(tx, request.authorId, { kind: 'request_removed', title: request.title }, now);
        await this.audit.record({
          action: 'request.deleted',
          actor: viewer,
          targetType: 'request',
          targetId: String(id),
          details: { title: request.title },
          ip,
        }, tx);
      }
    });
  }

  /* ---------------------------- הצבעות ---------------------------- */

  /**
   * הצבעה בעד בקשה. המפתח הראשי בטבלת ההצבעות מבטיח הצבעה אחת למשתמש,
   * והנקודות ניתנות רק אם ההצבעה באמת נוספה.
   */
  async vote(viewer: Viewer, id: number): Promise<VoteResultDto> {
    const request = await this.requireVotable(viewer, id);
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(requestVotes)
        .values({ requestId: id, userId: viewer.id, createdAt: now })
        .onConflictDoNothing()
        .returning({ userId: requestVotes.userId });

      let pointsDelta = 0;
      let voteCount = request.voteCount;
      if (inserted.length > 0) {
        voteCount = await this.recountVotes(tx, id);
        pointsDelta = await this.points.award(
          tx,
          { userId: viewer.id, action: 'request_vote', targetType: POINTS_TARGET, targetId: id },
          now,
        );
        await this.gamification.afterActivity(tx, viewer.id, now);
      }
      return { voteCount, hasVoted: true, pointsDelta };
    });
  }

  /** ביטול הצבעה. הנקודות שניתנו עליה יורדות, כך שהניקוד תמיד תואם את מצב ההצבעה. */
  async unvote(viewer: Viewer, id: number): Promise<VoteResultDto> {
    const request = await this.requireVotable(viewer, id);
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const deleted = await tx
        .delete(requestVotes)
        .where(and(eq(requestVotes.requestId, id), eq(requestVotes.userId, viewer.id)))
        .returning({ userId: requestVotes.userId });

      let pointsDelta = 0;
      let voteCount = request.voteCount;
      if (deleted.length > 0) {
        voteCount = await this.recountVotes(tx, id);
        pointsDelta = -(await this.points.revoke(
          tx,
          { userId: viewer.id, action: 'request_vote', targetType: POINTS_TARGET, targetId: id },
          'vote_removed',
          now,
        ));
      }
      return { voteCount, hasVoted: false, pointsDelta };
    });
  }

  /* ---------------------------- ניהול ---------------------------- */

  /** שינוי סטטוס על ידי מנהל. המגיש וכל מי שהצביע מקבלים התראה. */
  async changeStatus(admin: Viewer, id: number, input: ChangeStatusInput, ip: string | null): Promise<void> {
    const request = await this.requireVisible(this.db, id);
    if (request.mergedIntoId !== null) throw errors.conflict('הבקשה אוחדה לבקשה אחרת');
    const note = input.note || null;
    if (request.status === input.status && note === request.statusNote) {
      throw errors.conflict('הבקשה כבר בסטטוס הזה');
    }

    const now = this.now();
    await this.db.transaction(async (tx) => {
      await tx
        .update(cubeRequests)
        .set({ status: input.status, statusNote: note, updatedAt: now })
        .where(eq(cubeRequests.id, id));
      await tx.insert(requestStatusHistory).values({
        requestId: id,
        fromStatus: request.status,
        toStatus: input.status,
        note,
        changedBy: admin.id,
        at: now,
      });

      const voters = await tx
        .select({ userId: requestVotes.userId })
        .from(requestVotes)
        .where(and(eq(requestVotes.requestId, id), ne(requestVotes.userId, request.authorId)));
      const payload = { kind: 'request_status_changed' as const, requestId: id, title: request.title, status: input.status, note };
      await this.notifications.create(tx, request.authorId, { ...payload, isAuthor: true }, now);
      await this.notifications.createMany(tx, voters.map((voter) => voter.userId), { ...payload, isAuthor: false }, now);
      // קובייה שהפכה לזמינה יכולה לזכות את המגיש בהישג.
      await this.gamification.afterActivity(tx, request.authorId, now);

      await this.audit.record({
        action: 'request.status_changed',
        actor: admin,
        targetType: 'request',
        targetId: String(id),
        details: { from: request.status, to: input.status },
        ip,
      }, tx);
    });
  }

  /**
   * איחוד בקשה כפולה לתוך בקשה אחרת.
   *
   * ההצבעות עוברות לבקשת היעד יחד עם הנקודות שלהן. מי שהצביע על שתי הבקשות,
   * או שהוא המגיש של בקשת היעד, נספר פעם אחת, והנקודות על ההצבעה הכפולה נשללות.
   * אם אותו משתמש הגיש את שתי הבקשות, נקודות ההגשה של הכפולה נשללות. מגיש אחר
   * שומר את הנקודות שלו, כי הוא הגיש בתום לב.
   */
  async merge(admin: Viewer, sourceId: number, targetId: number, ip: string | null): Promise<void> {
    if (sourceId === targetId) throw errors.conflict('אי אפשר לאחד בקשה עם עצמה');
    const source = await this.requireVisible(this.db, sourceId);
    if (source.mergedIntoId !== null) throw errors.conflict('הבקשה כבר אוחדה לבקשה אחרת');
    const targetRows = await this.db
      .select()
      .from(cubeRequests)
      .where(and(eq(cubeRequests.id, targetId), isNull(cubeRequests.deletedAt)))
      .limit(1);
    const target = targetRows[0];
    if (!target) throw errors.validation({ targetId: `בקשה ${targetId} לא נמצאה` });
    if (target.mergedIntoId !== null) {
      throw errors.validation({ targetId: `בקשה ${targetId} אוחדה בעצמה לבקשה ${target.mergedIntoId}` });
    }

    const now = this.now();
    await this.db.transaction(async (tx) => {
      const sourceVotes = await tx.select().from(requestVotes).where(eq(requestVotes.requestId, sourceId));
      const voterIds = sourceVotes.map((vote) => vote.userId);
      const alreadyOnTarget = new Set(
        voterIds.length === 0
          ? []
          : (
              await tx
                .select({ userId: requestVotes.userId })
                .from(requestVotes)
                .where(and(eq(requestVotes.requestId, targetId), inArray(requestVotes.userId, voterIds)))
            ).map((vote) => vote.userId),
      );

      for (const vote of sourceVotes) {
        const pointsTarget = {
          userId: vote.userId,
          action: 'request_vote' as const,
          targetType: POINTS_TARGET,
          targetId: sourceId,
        };
        if (alreadyOnTarget.has(vote.userId) || vote.userId === target.authorId) {
          await this.points.revoke(tx, pointsTarget, 'merged_duplicate_vote', now);
        } else {
          await tx.insert(requestVotes).values({ requestId: targetId, userId: vote.userId, createdAt: vote.createdAt });
          await this.points.retarget(tx, pointsTarget, targetId);
        }
      }
      await tx.delete(requestVotes).where(eq(requestVotes.requestId, sourceId));

      if (source.authorId === target.authorId) {
        await this.points.revoke(
          tx,
          { userId: source.authorId, action: 'request_submitted', targetType: POINTS_TARGET, targetId: sourceId },
          'merged_duplicate_same_author',
          now,
        );
      }

      await tx
        .update(cubeRequests)
        .set({ mergedIntoId: targetId, voteCount: 0, updatedAt: now })
        .where(eq(cubeRequests.id, sourceId));
      await this.recountVotes(tx, targetId);

      await this.notifications.createMany(
        tx,
        [source.authorId, ...voterIds],
        { kind: 'request_merged', requestId: sourceId, title: source.title, targetId, targetTitle: target.title },
        now,
      );
      await this.audit.record({
        action: 'request.merged',
        actor: admin,
        targetType: 'request',
        targetId: String(sourceId),
        details: { into: targetId, votesMoved: sourceVotes.length },
        ip,
      }, tx);
    });
  }

  /* ---------------------------- עזר ---------------------------- */

  private async requireVisible(executor: DbExecutor, id: number): Promise<CubeRequestRow> {
    const rows = await executor
      .select()
      .from(cubeRequests)
      .where(and(eq(cubeRequests.id, id), isNull(cubeRequests.deletedAt)))
      .limit(1);
    if (!rows[0]) throw errors.notFound('הבקשה לא נמצאה');
    return rows[0];
  }

  private async requireVotable(viewer: Viewer, id: number): Promise<CubeRequestRow> {
    const request = await this.requireVisible(this.db, id);
    if (request.authorId === viewer.id) {
      throw errors.conflict('אי אפשר להצביע על בקשה שהגשת בעצמך');
    }
    if (request.mergedIntoId !== null || !isVotable(request.status)) {
      throw errors.conflict('ההצבעה על הבקשה הזו נסגרה');
    }
    return request;
  }

  private async recountVotes(executor: DbExecutor, id: number): Promise<number> {
    const updated = await executor
      .update(cubeRequests)
      .set({
        voteCount: sql`(select count(*)::int from ${requestVotes} where ${requestVotes.requestId} = ${id})`,
      })
      .where(eq(cubeRequests.id, id))
      .returning({ voteCount: cubeRequests.voteCount });
    return updated[0]?.voteCount ?? 0;
  }

  private async searchCondition(query: string): Promise<SQL> {
    const pattern = `%${escapeLike(query)}%`;
    const textMatch = or(ilike(cubeRequests.title, pattern), ilike(cubeRequests.description, pattern))!;
    if (await this.hasTrigram()) {
      // דמיון טקסט תופס גם שגיאות הקלדה וצורות קרובות של אותה מילה.
      return or(textMatch, sql`word_similarity(${query}, ${cubeRequests.title}) > 0.45`)!;
    }
    return textMatch;
  }

  /** בודק פעם אחת אם התוסף pg_trgm מותקן. בלעדיו החיפוש עובד בהתאמה פשוטה. */
  private hasTrigram(): Promise<boolean> {
    this.trigramSupport ??= this.db
      .execute(sql`select 1 from pg_extension where extname = 'pg_trgm'`)
      .then((result) => ((result as unknown as { rows: unknown[] }).rows ?? []).length > 0)
      .catch(() => false);
    return this.trigramSupport;
  }

  private toSummary(viewer: Viewer, request: CubeRequestRow, hasVoted: boolean, author: UserRow): RequestSummaryDto {
    const isMine = request.authorId === viewer.id;
    const summary: RequestSummaryDto = {
      id: request.id,
      title: request.title,
      description: request.description,
      status: request.status,
      voteCount: request.voteCount,
      createdAt: request.createdAt.toISOString(),
      hasVoted,
      isMine,
      canVote: !isMine && request.mergedIntoId === null && isVotable(request.status),
    };
    // זהות המגיש מצורפת רק לתשובה למנהל. משתמש רגיל לא מקבל אותה בכלל, גם לא בשדה נסתר.
    if (viewer.role === 'admin') {
      summary.author = {
        id: author.id,
        realName: author.realName,
        nickname: author.nickname,
        avatarKey: isAvatarKey(author.avatarKey) ? author.avatarKey : null,
      };
    }
    return summary;
  }
}
