import { and, asc, count, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { AdminCubeDto, CubeChange, CubeDetailDto, CubeDto, CubeInput, MyCubeDto } from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import { cubeOwners, cubes, flowUpdates, inquiries, users, type CubeRow } from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { Viewer } from '../requests/requests-service.ts';
import type { PublicUsers } from '../users/public-users.ts';
import { isUniqueViolation } from '../users/users-service.ts';

/**
 * קטלוג הקוביות ובעלי הקוביות.
 *
 * "בעל קובייה" אינו תפקיד כללי אלא שיוך של משתמש לקובייה מסוימת. השיוך נבדק
 * מול בסיס הנתונים בכל פעולה, ולכן הסרתו מבטלת את ההרשאות מיד.
 */

const NAME_TAKEN = 'כבר יש קובייה בשם הזה';

const toDto = (row: CubeRow): CubeDto => ({ id: row.id, name: row.name, description: row.description, isActive: row.isActive });

export class CubesService {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly publicUsers: PublicUsers,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /* ------------------------- הרשאות ------------------------- */

  async isOwner(executor: DbExecutor, userId: string, cubeId: number | null): Promise<boolean> {
    if (cubeId === null) return false;
    const rows = await executor
      .select({ cubeId: cubeOwners.cubeId })
      .from(cubeOwners)
      .where(and(eq(cubeOwners.cubeId, cubeId), eq(cubeOwners.userId, userId)))
      .limit(1);
    return rows.length > 0;
  }

  async canManage(executor: DbExecutor, viewer: Viewer, cubeId: number | null): Promise<boolean> {
    if (cubeId === null) return false;
    return viewer.role === 'admin' || this.isOwner(executor, viewer.id, cubeId);
  }

  /** תת-שאילתה של הקוביות שבבעלות המשתמש, לשימוש בתנאי סינון. */
  ownedIdsQuery(userId: string) {
    return this.db.select({ id: cubeOwners.cubeId }).from(cubeOwners).where(eq(cubeOwners.userId, userId));
  }

  async ownedIds(userId: string): Promise<Set<number>> {
    return new Set((await this.ownedIdsQuery(userId)).map((row) => row.id));
  }

  /** בעלי הקובייה הפעילים, לשליחת התראות. */
  async ownerIds(executor: DbExecutor, cubeId: number): Promise<string[]> {
    const rows = await executor
      .select({ id: cubeOwners.userId })
      .from(cubeOwners)
      .innerJoin(users, eq(cubeOwners.userId, users.id))
      .where(and(eq(cubeOwners.cubeId, cubeId), eq(users.isActive, true)));
    return rows.map((row) => row.id);
  }

  async require(executor: DbExecutor, id: number): Promise<CubeRow> {
    const row = (await executor.select().from(cubes).where(eq(cubes.id, id)).limit(1))[0];
    if (!row) throw errors.notFound('הקובייה לא נמצאה');
    return row;
  }

  /** קובייה שאפשר לבחור בטופס חדש. */
  async requireActive(executor: DbExecutor, id: number): Promise<CubeRow> {
    const row = await this.require(executor, id);
    if (!row.isActive) throw errors.conflict('הקובייה לא פעילה');
    return row;
  }

  /* ------------------------- צפייה ------------------------- */

  async list(): Promise<CubeDto[]> {
    const rows = await this.db.select().from(cubes).where(eq(cubes.isActive, true)).orderBy(asc(cubes.name));
    return rows.map(toDto);
  }

  async get(viewer: Viewer, id: number): Promise<CubeDetailDto> {
    const row = await this.require(this.db, id);
    const cards = await this.publicUsers.cards(this.db, await this.ownerIds(this.db, id));
    const isOwner = await this.isOwner(this.db, viewer.id, id);
    return {
      ...toDto(row),
      owners: [...cards.values()].sort((a, b) => a.nickname.localeCompare(b.nickname, 'he')),
      isOwner,
      canManage: isOwner || viewer.role === 'admin',
    };
  }

  async listMine(viewer: Viewer): Promise<MyCubeDto[]> {
    const owned = this.ownedIdsQuery(viewer.id);
    const [rows, updateCounts, bugCounts] = await Promise.all([
      this.db.select().from(cubes).where(inArray(cubes.id, owned)).orderBy(asc(cubes.name)),
      this.db
        .select({ cubeId: flowUpdates.cubeId, value: count() })
        .from(flowUpdates)
        .where(and(inArray(flowUpdates.cubeId, owned), isNotNull(flowUpdates.publishedAt)))
        .groupBy(flowUpdates.cubeId),
      this.db
        .select({ cubeId: inquiries.cubeId, value: count() })
        .from(inquiries)
        .where(
          and(
            inArray(inquiries.cubeId, owned),
            eq(inquiries.type, 'bug'),
            isNull(inquiries.deletedAt),
            inArray(inquiries.bugStatus, ['new', 'in_progress', 'awaiting_verification']),
          ),
        )
        .groupBy(inquiries.cubeId),
    ]);
    const updatesOf = new Map(updateCounts.map((row) => [row.cubeId, row.value]));
    const bugsOf = new Map(bugCounts.map((row) => [row.cubeId, row.value]));
    return rows.map((row) => ({ ...toDto(row), updateCount: updatesOf.get(row.id) ?? 0, openBugCount: bugsOf.get(row.id) ?? 0 }));
  }

  /* ------------------------- ניהול ------------------------- */

  async listForAdmin(): Promise<AdminCubeDto[]> {
    const [rows, owners] = await Promise.all([
      this.db.select().from(cubes).orderBy(asc(cubes.name)),
      this.db
        .select({ cubeId: cubeOwners.cubeId, id: users.id, realName: users.realName, nickname: users.nickname })
        .from(cubeOwners)
        .innerJoin(users, eq(cubeOwners.userId, users.id))
        .orderBy(asc(users.realName)),
    ]);
    return rows.map((row) => ({
      ...toDto(row),
      owners: owners.filter((owner) => owner.cubeId === row.id).map(({ id, realName, nickname }) => ({ id, realName, nickname })),
    }));
  }

  async create(admin: Viewer, input: CubeInput, ip: string | null): Promise<CubeDto> {
    const now = this.now();
    await this.assertNameFree(input.name);
    return this.guardName(() =>
      this.db.transaction(async (tx) => {
        const row = (await tx.insert(cubes).values({ ...input, createdAt: now, updatedAt: now }).returning())[0]!;
        await this.audit.record(
          { action: 'cube.created', actor: admin, targetType: 'cube', targetId: String(row.id), details: { cube: row.name }, ip },
          tx,
        );
        return toDto(row);
      }),
    );
  }

  async update(admin: Viewer, id: number, change: CubeChange, ip: string | null): Promise<CubeDto> {
    if (change.name !== undefined) await this.assertNameFree(change.name, id);
    return this.guardName(() =>
      this.db.transaction(async (tx) => {
        const row = (await tx.update(cubes).set({ ...change, updatedAt: this.now() }).where(eq(cubes.id, id)).returning())[0];
        if (!row) throw errors.notFound('הקובייה לא נמצאה');
        if (change.name !== undefined) {
          // שם הקובייה מוצג גם בפניות ובעדכונים, והוא נשאר זהה לקטלוג.
          await tx.update(inquiries).set({ cubeName: row.name }).where(eq(inquiries.cubeId, id));
          await tx.update(flowUpdates).set({ cubeName: row.name }).where(eq(flowUpdates.cubeId, id));
        }
        await this.audit.record(
          { action: 'cube.updated', actor: admin, targetType: 'cube', targetId: String(id), details: { ...change, cube: row.name }, ip },
          tx,
        );
        return toDto(row);
      }),
    );
  }

  async addOwner(admin: Viewer, cubeId: number, userId: string, ip: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      const cube = await this.require(tx, cubeId);
      const user = await this.requireUserName(tx, userId);
      const added = await tx
        .insert(cubeOwners)
        .values({ cubeId, userId, assignedBy: admin.id, assignedAt: this.now() })
        .onConflictDoNothing()
        .returning({ userId: cubeOwners.userId });
      if (added.length === 0) return;
      await this.audit.record(
        { action: 'cube.owner_added', actor: admin, targetType: 'cube', targetId: String(cubeId), details: { cube: cube.name, userId, user }, ip },
        tx,
      );
    });
  }

  /** מבטל רק את ההרשאות. עדכונים ותקלות שהמשתמש יצר נשארים. */
  async removeOwner(admin: Viewer, cubeId: number, userId: string, ip: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      const cube = await this.require(tx, cubeId);
      const user = await this.requireUserName(tx, userId);
      const removed = await tx
        .delete(cubeOwners)
        .where(and(eq(cubeOwners.cubeId, cubeId), eq(cubeOwners.userId, userId)))
        .returning({ userId: cubeOwners.userId });
      if (removed.length === 0) throw errors.notFound('המשתמש לא משויך לקובייה');
      await this.audit.record(
        { action: 'cube.owner_removed', actor: admin, targetType: 'cube', targetId: String(cubeId), details: { cube: cube.name, userId, user }, ip },
        tx,
      );
    });
  }

  private async requireUserName(executor: DbExecutor, id: string): Promise<string> {
    const rows = await executor.select({ realName: users.realName }).from(users).where(eq(users.id, id)).limit(1);
    if (!rows[0]) throw errors.notFound('המשתמש לא נמצא');
    return rows[0].realName;
  }

  private async assertNameFree(name: string, exceptId?: number): Promise<void> {
    const taken = await this.db
      .select({ id: cubes.id })
      .from(cubes)
      .where(and(sql`lower(${cubes.name}) = lower(${name})`, exceptId === undefined ? undefined : ne(cubes.id, exceptId)))
      .limit(1);
    if (taken.length > 0) throw errors.conflict(NAME_TAKEN, { name: NAME_TAKEN });
  }

  /** שני מנהלים יכולים להוסיף אותו שם באותו רגע. האינדקס הייחודי הוא ההגנה הסופית. */
  private async guardName<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (isUniqueViolation(error)) throw errors.conflict(NAME_TAKEN, { name: NAME_TAKEN });
      throw error;
    }
  }
}
