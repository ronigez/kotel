import { and, count, desc, eq, gte, ilike, inArray, isNotNull, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  CUBE_UPDATE_ICONS,
  UPDATE_ICONS,
  UPDATE_IMAGE_MAX_BYTES,
  UPDATE_TYPES,
  type CubeUpdateInput,
  type UpdateDto,
  type UpdateInput,
  type UpdateListDto,
  type UpdateType,
} from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import { cubeOwners, flowUpdates, updateImages, users, type FlowUpdateRow } from '../../db/schema.ts';
import { AppError, errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { CubesService } from '../cubes/cubes-service.ts';
import type { NotificationsService } from '../notifications/notifications-service.ts';
import type { Viewer } from '../requests/requests-service.ts';
import type { PublicUsers } from '../users/public-users.ts';

/**
 * עדכוני "מה חדש?".
 * - עדכוני Flow: מנהלים יוצרים, עורכים, מפרסמים ונועצים.
 * - עדכוני קוביות: בעל קובייה מפרסם בקוביות שלו, ועורך ומסיר עדכונים שהוא פרסם,
 *   כל עוד הוא עדיין בעל הקובייה. מנהל רשאי בכולם.
 */

export interface UpdateFilters {
  type?: UpdateType;
  q?: string;
  from?: string;
  to?: string;
  limit: number;
  includeDrafts: boolean;
  cubeId?: number;
  mine: boolean;
}

const DAY_MS = 24 * 3_600_000;
const NOTIFY_BATCH_SIZE = 500;
/** למי שעוד לא ביקר ב"מה חדש?", עדכון נחשב חדש שבוע. */
const NEW_WINDOW_MS = 7 * DAY_MS;
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

/** בודק שהתוכן הוא באמת תמונה מהסוג שהוצהר, ולא קובץ אחר. */
function isImage(mime: string, data: Buffer): boolean {
  if (mime === 'image/png') return data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  return data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
}

export class UpdatesService {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly publicUsers: PublicUsers,
    private readonly cubes: CubesService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(viewer: Viewer, filters: UpdateFilters): Promise<UpdateListDto> {
    const conditions: SQL[] = [];
    // עדכונים שלא פורסמו נשלחים רק למנהל שביקש אותם במפורש.
    // הכותב רואה גם את הטיוטות של עצמו.
    if (filters.mine) conditions.push(eq(flowUpdates.authorId, viewer.id), isNotNull(flowUpdates.cubeId));
    else if (!(viewer.role === 'admin' && filters.includeDrafts)) conditions.push(isNotNull(flowUpdates.publishedAt));
    if (filters.cubeId !== undefined) conditions.push(eq(flowUpdates.cubeId, filters.cubeId));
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
    return { items: await this.toDtos(this.db, viewer, rows), total: totals[0]?.value ?? 0 };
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
      return this.toDto(tx, admin, row);
    });
  }

  async update(admin: Viewer, id: number, input: UpdateInput, ip: string | null): Promise<UpdateDto> {
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const existing = (await tx.select().from(flowUpdates).where(eq(flowUpdates.id, id)).limit(1))[0];
      if (!existing) throw errors.notFound('העדכון לא נמצא');
      const { isPublished, ...fields } = input;
      // בעדכון של קובייה מהקטלוג, שם הקובייה נקבע בקטלוג.
      if (existing.cubeId !== null) fields.cubeName = existing.cubeName;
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
      return this.toDto(tx, admin, updated[0]!);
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

  /* ------------------------- עדכוני קוביות ------------------------- */

  async createForCube(viewer: Viewer, input: CubeUpdateInput, ip: string | null): Promise<UpdateDto> {
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const fields = await this.cubeFields(tx, viewer, input);
      const row = (
        await tx
          .insert(flowUpdates)
          .values({ ...fields, publishedAt: input.isPublished ? now : null, authorId: viewer.id, createdAt: now, updatedAt: now })
          .returning()
      )[0]!;
      await this.saveImage(tx, row.id, input.image);
      await this.recordCubeUpdate(tx, viewer, input.isPublished ? 'update.published' : 'update.created', row, ip);
      return this.toDto(tx, viewer, row);
    });
  }

  async updateForCube(viewer: Viewer, id: number, input: CubeUpdateInput, ip: string | null): Promise<UpdateDto> {
    const now = this.now();
    return this.db.transaction(async (tx) => {
      const existing = await this.requireEditable(tx, viewer, id);
      const fields = await this.cubeFields(tx, viewer, input, existing.cubeId);
      const row = (
        await tx
          .update(flowUpdates)
          .set({ ...fields, publishedAt: input.isPublished ? (existing.publishedAt ?? now) : null, updatedAt: now })
          .where(eq(flowUpdates.id, id))
          .returning()
      )[0]!;
      await this.saveImage(tx, id, input.image);
      const firstPublish = input.isPublished && existing.publishedAt === null;
      await this.recordCubeUpdate(tx, viewer, firstPublish ? 'update.published' : 'update.edited', row, ip);
      return this.toDto(tx, viewer, row);
    });
  }

  async removeForCube(viewer: Viewer, id: number, ip: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await this.requireEditable(tx, viewer, id);
      await tx.delete(flowUpdates).where(eq(flowUpdates.id, id));
      await this.recordCubeUpdate(tx, viewer, 'update.deleted', row, ip);
    });
  }

  async markSeen(viewer: Viewer): Promise<void> {
    await this.db.update(users).set({ updatesSeenAt: this.now() }).where(eq(users.id, viewer.id));
  }

  async image(viewer: Viewer, id: number): Promise<{ mime: string; data: Buffer }> {
    const rows = await this.db
      .select({ mime: updateImages.mime, data: updateImages.data, publishedAt: flowUpdates.publishedAt, authorId: flowUpdates.authorId })
      .from(updateImages)
      .innerJoin(flowUpdates, eq(updateImages.updateId, flowUpdates.id))
      .where(eq(updateImages.updateId, id))
      .limit(1);
    const row = rows[0];
    const visible = row && (row.publishedAt !== null || row.authorId === viewer.id || viewer.role === 'admin');
    if (!row || !visible) throw errors.notFound('התמונה לא נמצאה');
    return { mime: row.mime, data: Buffer.from(row.data, 'base64') };
  }

  /** בודק שהמשתמש רשאי לפרסם בקובייה, ומחזיר את שדות העדכון לשמירה. */
  private async cubeFields(executor: DbExecutor, viewer: Viewer, input: CubeUpdateInput, currentCubeId: number | null = null) {
    // אפשר לערוך עדכון ישן של קובייה שכבר לא פעילה, אבל לא לפרסם בה עדכון חדש.
    const cube = input.cubeId === currentCubeId ? await this.cubes.require(executor, input.cubeId) : await this.cubes.requireActive(executor, input.cubeId);
    if (!(await this.cubes.canManage(executor, viewer, cube.id))) throw errors.forbidden();
    return {
      type: input.type,
      title: input.title,
      body: input.body,
      cubeId: cube.id,
      cubeName: cube.name,
      iconKey: CUBE_UPDATE_ICONS[input.type],
      linkUrl: input.linkUrl,
      isImportant: input.isImportant,
    };
  }

  private async requireEditable(executor: DbExecutor, viewer: Viewer, id: number): Promise<FlowUpdateRow> {
    const row = (await executor.select().from(flowUpdates).where(eq(flowUpdates.id, id)).limit(1))[0];
    if (!row || row.cubeId === null) throw errors.notFound('העדכון לא נמצא');
    const allowed = viewer.role === 'admin' || (row.authorId === viewer.id && (await this.cubes.isOwner(executor, viewer.id, row.cubeId)));
    if (!allowed) throw errors.forbidden();
    return row;
  }

  private async saveImage(executor: DbExecutor, updateId: number, image: CubeUpdateInput['image']): Promise<void> {
    if (image === undefined) return;
    if (image === null) {
      await executor.delete(updateImages).where(eq(updateImages.updateId, updateId));
      return;
    }
    const bytes = Buffer.from(image.data, 'base64');
    if (bytes.length > UPDATE_IMAGE_MAX_BYTES || !isImage(image.mime, bytes)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'קובץ התמונה לא תקין', { image: 'קובץ התמונה לא תקין' });
    }
    await executor
      .insert(updateImages)
      .values({ updateId, ...image })
      .onConflictDoUpdate({ target: updateImages.updateId, set: image });
  }

  private async recordCubeUpdate(executor: DbExecutor, viewer: Viewer, action: string, row: FlowUpdateRow, ip: string | null): Promise<void> {
    await this.audit.record(
      { action, actor: viewer, targetType: 'update', targetId: String(row.id), details: { title: row.title, cubeId: row.cubeId, cube: row.cubeName }, ip },
      executor,
    );
  }

  private async toDto(executor: DbExecutor, viewer: Viewer, row: FlowUpdateRow): Promise<UpdateDto> {
    return (await this.toDtos(executor, viewer, [row]))[0]!;
  }

  private async toDtos(executor: DbExecutor, viewer: Viewer, rows: FlowUpdateRow[]): Promise<UpdateDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const cards = await this.publicUsers.cards(
      executor,
      rows.flatMap((row) => row.authorId ?? []),
    );
    const ownedRows = await executor.select({ id: cubeOwners.cubeId }).from(cubeOwners).where(eq(cubeOwners.userId, viewer.id));
    const owned = new Set(ownedRows.map((row) => row.id));
    const imageRows = await executor.select({ id: updateImages.updateId }).from(updateImages).where(inArray(updateImages.updateId, ids));
    const images = new Set(imageRows.map((row) => row.id));
    const seen = (await executor.select({ at: users.updatesSeenAt }).from(users).where(eq(users.id, viewer.id)).limit(1))[0]?.at;
    const newSince = seen ?? new Date(this.now().getTime() - NEW_WINDOW_MS);

    return rows.map((row) => ({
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
      updatedAt: row.updatedAt.toISOString(),
      cubeId: row.cubeId,
      isImportant: row.isImportant,
      isNew: row.publishedAt !== null && row.publishedAt > newSince && row.authorId !== viewer.id,
      author: row.authorId === null ? null : (cards.get(row.authorId) ?? null),
      linkUrl: row.linkUrl,
      // הגרסה בכתובת מרעננת את המטמון של הדפדפן אחרי עריכה.
      imageUrl: images.has(row.id) ? `/api/updates/${row.id}/image?v=${row.updatedAt.getTime()}` : null,
      canEdit: row.cubeId !== null && (viewer.role === 'admin' || (row.authorId === viewer.id && owned.has(row.cubeId))),
    }));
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
