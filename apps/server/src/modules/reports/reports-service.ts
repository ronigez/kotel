import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { CommentTarget, ReportDto, ReportTarget } from '@kotel/shared';
import type { Db } from '../../db/client.ts';
import { comments, contentReports, cubeRequests, inquiries, users } from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { CommentsService } from '../comments/comments-service.ts';
import type { InquiriesService } from '../inquiries/inquiries-service.ts';
import type { RequestsService, Viewer } from '../requests/requests-service.ts';

/**
 * דיווח על תוכן לא הולם. כל משתמש יכול לדווח על בקשה, פנייה או תגובה,
 * והדיווחים נכנסים לתור שמנהלי Flow מטפלים בו.
 */

interface ReportedContent {
  authorId: string;
  excerpt: string;
  link: string;
}

const EXCERPT_LENGTH = 220;
const excerptOf = (text: string): string => (text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text);

export class ReportsService {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly requests: RequestsService,
    private readonly inquiriesService: InquiriesService,
    private readonly commentsService: CommentsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** מאתר את התוכן שדווח. מחזיר null אם הוא כבר לא קיים. */
  private async findContent(targetType: ReportTarget, targetId: number): Promise<ReportedContent | null> {
    if (targetType === 'request') {
      const row = (
        await this.db
          .select()
          .from(cubeRequests)
          .where(and(eq(cubeRequests.id, targetId), isNull(cubeRequests.deletedAt)))
          .limit(1)
      )[0];
      return row ? { authorId: row.authorId, excerpt: excerptOf(`${row.title}: ${row.description}`), link: `/requests/${row.id}` } : null;
    }
    if (targetType === 'inquiry') {
      const row = (
        await this.db
          .select()
          .from(inquiries)
          .where(and(eq(inquiries.id, targetId), isNull(inquiries.deletedAt)))
          .limit(1)
      )[0];
      return row ? { authorId: row.authorId, excerpt: excerptOf(`${row.title}: ${row.body}`), link: `/inquiries/${row.id}` } : null;
    }
    const row = (
      await this.db
        .select()
        .from(comments)
        .where(and(eq(comments.id, targetId), isNull(comments.deletedAt)))
        .limit(1)
    )[0];
    if (!row) return null;
    const base = row.targetType === 'request' ? '/requests' : '/inquiries';
    return { authorId: row.authorId, excerpt: excerptOf(row.body), link: `${base}/${row.targetId}` };
  }

  async create(viewer: Viewer, targetType: ReportTarget, targetId: number, reason: string): Promise<void> {
    // בדיקת הרשאת צפייה: אי אפשר לדווח על תוכן שהמשתמש לא רשאי לראות, וכך גם לא לגלות שהוא קיים.
    if (targetType === 'inquiry') {
      await this.inquiriesService.get(viewer, targetId);
    } else if (targetType === 'comment') {
      const comment = (
        await this.db
          .select()
          .from(comments)
          .where(and(eq(comments.id, targetId), isNull(comments.deletedAt)))
          .limit(1)
      )[0];
      if (!comment) throw errors.notFound('התגובה לא נמצאה');
      await this.commentsService.resolveThread(this.db, viewer, comment.targetType as CommentTarget, comment.targetId);
    }
    const content = await this.findContent(targetType, targetId);
    if (!content) throw errors.notFound('התוכן לא נמצא');
    if (content.authorId === viewer.id) throw errors.conflict('אי אפשר לדווח על תוכן שכתבת בעצמך');

    await this.db
      .insert(contentReports)
      .values({ reporterId: viewer.id, targetType, targetId, reason, createdAt: this.now() })
      // דיווח חוזר של אותו משתמש על אותו תוכן לא יוצר רשומה נוספת.
      .onConflictDoNothing();
  }

  async openCount(): Promise<number> {
    const rows = await this.db.select({ value: count() }).from(contentReports).where(eq(contentReports.status, 'open'));
    return rows[0]?.value ?? 0;
  }

  async listOpen(): Promise<ReportDto[]> {
    const rows = await this.db
      .select({ report: contentReports, reporterRealName: users.realName })
      .from(contentReports)
      .innerJoin(users, eq(contentReports.reporterId, users.id))
      .where(eq(contentReports.status, 'open'))
      .orderBy(desc(contentReports.id))
      .limit(200);

    const counts = new Map<string, number>();
    for (const { report } of rows) {
      const key = `${report.targetType}:${report.targetId}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const contents = await Promise.all(
      rows.map(({ report }) => this.findContent(report.targetType as ReportTarget, report.targetId)),
    );
    const authorIds = contents.flatMap((content) => (content ? [content.authorId] : []));
    const authors =
      authorIds.length > 0
        ? await this.db.select({ id: users.id, realName: users.realName }).from(users).where(inArray(users.id, authorIds))
        : [];
    const authorNames = new Map(authors.map((author) => [author.id, author.realName]));

    return rows.map(({ report, reporterRealName }, index) => {
      const content = contents[index];
      return {
        id: String(report.id),
        targetType: report.targetType as ReportTarget,
        targetId: report.targetId,
        reason: report.reason,
        status: 'open',
        createdAt: report.createdAt.toISOString(),
        reporterRealName,
        excerpt: content?.excerpt ?? 'התוכן כבר הוסר',
        contentAuthorRealName: content ? (authorNames.get(content.authorId) ?? null) : null,
        link: content?.link ?? null,
        reportCount: counts.get(`${report.targetType}:${report.targetId}`) ?? 1,
      };
    });
  }

  /**
   * טיפול בדיווח: דחייה, או הסרת התוכן. ההחלטה חלה על כל הדיווחים הפתוחים
   * על אותו תוכן, כדי שמנהל לא יטפל באותו פריט כמה פעמים.
   */
  async resolve(admin: Viewer, reportId: number, action: 'dismiss' | 'remove', ip: string | null): Promise<void> {
    const report = (await this.db.select().from(contentReports).where(eq(contentReports.id, reportId)).limit(1))[0];
    if (!report) throw errors.notFound('הדיווח לא נמצא');
    if (report.status !== 'open') throw errors.conflict('הדיווח כבר טופל');
    const targetType = report.targetType as ReportTarget;

    if (action === 'remove' && (await this.findContent(targetType, report.targetId))) {
      if (targetType === 'request') await this.requests.remove(admin, report.targetId, ip);
      else if (targetType === 'inquiry') await this.inquiriesService.remove(admin, report.targetId, ip);
      else await this.commentsService.moderate(admin, report.targetId, { hidden: true }, ip);
    }

    const now = this.now();
    await this.db
      .update(contentReports)
      .set({ status: action === 'remove' ? 'removed' : 'dismissed', resolvedBy: admin.id, resolvedAt: now })
      .where(
        and(
          eq(contentReports.targetType, report.targetType),
          eq(contentReports.targetId, report.targetId),
          eq(contentReports.status, 'open'),
        ),
      );
    await this.audit.record({
      action: action === 'remove' ? 'report.content_removed' : 'report.dismissed',
      actor: admin,
      targetType: report.targetType,
      targetId: String(report.targetId),
      ip,
    });
  }
}
