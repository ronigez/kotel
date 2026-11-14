import { and, count, desc, eq, gte, ilike, isNotNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { UPDATE_ICONS, UPDATE_TYPES, type UpdateDto, type UpdateInput, type UpdateListDto, type UpdateType } from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import { flowUpdates, users, type FlowUpdateRow } from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import type { Viewer } from '../requests/requests-service.ts';

/** עדכוני "מה חדש ב-Flow?". מנהלים יוצרים, עורכים, מפרסמים ונועצים. משתמשים רק קוראים. */

export interface UpdateFilters {
  type?: UpdateType;
  q?: string;
  from?: string;
  to?: string;
  limit: number;
  includeDrafts: boolean;
}

const DAY_MS = 24 * 3_600_000;
const NOTIFY_BATCH_SIZE = 500;
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

function toDto(row: FlowUpdateRow): UpdateDto {
  return {
    id: row.id,
    type: (UPDATE_TYPES as readonly string[]).includes(row.type) ? (row.type as UpdateType) : 'general',
    title: row.title,
    body: row.body,
    cubeName: row.cubeName,
    iconKey: (UPDATE_ICONS as readonly string[]).includes(row.iconKey) ? (row.iconKey as UpdateDto['iconKey']) : 'cube',
    isPinned: row.isPinned,
    isPublished: row.publishedAt !== null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class UpdatesService {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(viewer: Viewer, filters: UpdateFilters): Promise<UpdateListDto> {
    const conditions: SQL[] = [];
    // עדכונים שלא פורסמו נשלחים רק למנהל שביקש אותם במפורש.
    if (!(viewer.role === 'admin' && filters.includeDrafts)) conditions.push(isNotNull(flowUpdates.publishedAt));
    if (filters.type) conditions.push(eq(flowUpdates.type, filters.type));
    if (filters.q) {
      const pattern = `%${escapeLike(filters.q)}%`;
      conditions.push(or(ilike(flowUpdates.title, pattern), ilike(flowUpdates.cubeName, pattern), ilike(flowUpdates.body, pattern))!);
    }
    const dateColumn = sql`coalesce(${flowUpdates.publishedAt}, ${flowUpdates.createdAt})`;
    if (filters.from) conditions.push(gte(dateColumn, new Date(`${filters.from}T00:00:00Z`)));
    if (filters.to) conditions.push(lt(dateColumn, new Date(new Date(`${filters.to}T00:00:00Z`).getTime() + DAY_MS)));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totals] = await Promise.all([
      this.db
        .select()
        .from(flowUpdates)
        .where(where)
        // עדכונים נעוצים תמיד ראשונים, עד שמנהל מסיר את הנעיצה.
        .orderBy(desc(flowUpdates.isPinned), desc(dateColumn), desc(flowUpdates.id))
        .limit(filters.limit),
      this.db.select({ value: count() }).from(flowUpdates).where(where),
    ]);
    return { items: rows.map(toDto), total: totals[0]?.value ?? 0 };
  }

  async create(admin: Viewer, input: UpdateInput, ip: string | null): Promise<UpdateDto> {
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const { isPublished, ...fields } = input;
      const inserted = await tx
        .insert(flowUpdates)
        .values({ ...fields, publishedAt: isPublished ? now : null, authorId: admin.id, createdAt: now, updatedAt: now })
        .returning();
      const row = inserted[0]!;
      if (isPublished) await this.announce(tx, row, now);
      await this.audit.record(
        { action: 'update.created', actor: admin, targetType: 'update', targetId: String(row.id), details: { title: row.title }, ip },
        tx,
      );
      return toDto(row);
    });
  }

  async update(admin: Viewer, id: number, input: UpdateInput, ip: string | null): Promise<UpdateDto> {
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const existing = (await tx.select().from(flowUpdates).where(eq(flowUpdates.id, id)).limit(1))[0];
      if (!existing) throw errors.notFound('העדכון לא נמצא');
      const { isPublished, ...fields } = input;
      const firstPublish = isPublished && existing.publishedAt === null;
      const updated = await tx
        .update(flowUpdates)
        .set({ ...fields, publishedAt: isPublished ? (existing.publishedAt ?? now) : null, updatedAt: now })
        .where(eq(flowUpdates.id, id))
        .returning();
      if (firstPublish) await this.announce(tx, updated[0]!, now);
      await this.audit.record(
        { action: 'update.edited', actor: admin, targetType: 'update', targetId: String(id), details: { title: input.title }, ip },
        tx,
      );
      return toDto(updated[0]!);
    });
  }

  async remove(admin: Viewer, id: number, ip: string | null): Promise<void> {
    const deleted = await this.db.delete(flowUpdates).where(eq(flowUpdates.id, id)).returning({ title: flowUpdates.title });
    if (deleted.length === 0) throw errors.notFound('העדכון לא נמצא');
    await this.audit.record({
      action: 'update.deleted',
      actor: admin,
      targetType: 'update',
      targetId: String(id),
      details: { title: deleted[0]!.title },
      ip,
    });
  }

  /** הודעה חשובה שמתפרסמת שולחת התראה אישית לכל המשתמשים הפעילים. */
  private async announce(executor: DbExecutor, row: FlowUpdateRow, now: Date): Promise<void> {
    if (row.type !== 'important') return;
    const recipients = await executor.select({ id: users.id }).from(users).where(eq(users.isActive, true));
    // מחלקים למנות, כדי שפקודת הוספה אחת לא תכיל אלפי שורות.
    for (let index = 0; index < recipients.length; index += NOTIFY_BATCH_SIZE) {
      await this.notifications.createMany(
        executor,
        recipients.slice(index, index + NOTIFY_BATCH_SIZE).map((user) => user.id),
        { kind: 'update_published', updateId: row.id, title: row.title },
        now,
      );
    }
  }
}
