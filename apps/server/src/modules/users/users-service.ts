import { and, asc, eq, ne, sql } from 'drizzle-orm';
import {
  computeRankProgress,
  isAvatarKey,
  type MeDto,
  type Role,
  type UpdateProfileInput,
} from '@kotel/shared';
import type { AuthenticatedIdentity } from '../../auth/provider.ts';
import type { Db } from '../../db/client.ts';
import { cubeOwners, ranks, users, type UserRow } from '../../db/schema.ts';
import { errors } from '../../http/errors.ts';
import type { PointsService } from '../points/points-service.ts';

const NICKNAME_TAKEN_MESSAGE = 'הכינוי הזה כבר תפוס. נסו כינוי אחר';

/** קוד השגיאה של PostgreSQL להפרת ייחודיות. */
export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code;
  const causeCode = (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === '23505' || causeCode === '23505';
}

export interface LoginUpsertResult {
  user: UserRow;
  created: boolean;
  previousRole: Role | null;
}

const ADMIN_BOOTSTRAP_LOCK = 7_461_001;

export class UsersService {
  constructor(
    private readonly db: Db,
    private readonly points: PointsService,
  ) {}

  /** החיבור לבסיס הנתונים, לשימוש נתיבים שקוראים נתונים דרך שירותים אחרים. */
  get executor(): Db {
    return this.db;
  }

  async findById(id: string): Promise<UserRow | null> {
    const rows = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return rows[0] ?? null;
  }

  /**
   * יוצר או מעדכן משתמש לפי הזהות שהגיעה מספק ההזדהות.
   * השם הארגוני והתפקיד מתעדכנים בכל התחברות. הכינוי והאווטאר נשארים של המשתמש.
   */
  async upsertFromIdentity(
    identity: AuthenticatedIdentity,
    idpRole: Role,
    now: Date,
    bootstrapFirstAdmin = false,
  ): Promise<LoginUpsertResult> {
    // טרנזקציה עם נעילה: שני משתמשים שנכנסים באותה שנייה לא יהפכו שניהם למנהל ראשון.
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${ADMIN_BOOTSTRAP_LOCK})`);
      const existing = await tx.select().from(users).where(eq(users.idpSubject, identity.subject)).limit(1);
      const previous = existing[0] ?? null;

      let role: Role;
      let managed = previous?.roleManagedInApp ?? false;
      if (previous && previous.roleManagedInApp) {
        role = previous.role;
      } else if (idpRole === 'admin') {
        role = 'admin';
      } else {
        role = 'user';
      }
      if (bootstrapFirstAdmin && role !== 'admin') {
        const anyAdmin = await tx.select({ id: users.id }).from(users).where(eq(users.role, 'admin')).limit(1);
        if (anyAdmin.length === 0) {
          role = 'admin';
          managed = true;
        }
      }

      const rows = await tx
        .insert(users)
        .values({
          idpSubject: identity.subject,
          realName: identity.displayName,
          email: identity.email,
          role,
          roleManagedInApp: managed,
          lastLoginAt: now,
        })
        .onConflictDoUpdate({
          target: users.idpSubject,
          set: {
            realName: identity.displayName,
            email: identity.email,
            role,
            roleManagedInApp: managed,
            lastLoginAt: now,
            updatedAt: now,
          },
        })
        .returning();

      return { user: rows[0]!, created: previous === null, previousRole: previous?.role ?? null };
    });
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserRow> {
    const taken = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(sql`lower(${users.nickname}) = ${input.nickname.toLowerCase()}`, ne(users.id, userId)))
      .limit(1);
    if (taken.length > 0) {
      throw errors.conflict(NICKNAME_TAKEN_MESSAGE, { nickname: NICKNAME_TAKEN_MESSAGE });
    }

    try {
      const rows = await this.db
        .update(users)
        .set({ nickname: input.nickname, avatarKey: input.avatarKey, updatedAt: new Date() })
        .where(eq(users.id, userId))
        .returning();
      const updated = rows[0];
      if (!updated) throw errors.notFound('המשתמש לא נמצא');
      return updated;
    } catch (error) {
      // שני משתמשים יכולים לבחור את אותו כינוי באותו רגע. האינדקס הייחודי הוא ההגנה הסופית.
      if (isUniqueViolation(error)) {
        throw errors.conflict(NICKNAME_TAKEN_MESSAGE, { nickname: NICKNAME_TAKEN_MESSAGE });
      }
      throw error;
    }
  }

  /** בונה את פרטי המשתמש המחובר, כולל הדרגה וההתקדמות לדרגה הבאה. */
  async toMeDto(user: UserRow, csrfToken: string): Promise<MeDto> {
    const rankRows = await this.db.select().from(ranks).orderBy(asc(ranks.level));
    const points = await this.points.total(this.db, user.id);
    const owned = await this.db.select({ id: cubeOwners.cubeId }).from(cubeOwners).where(eq(cubeOwners.userId, user.id)).limit(1);
    const progress = computeRankProgress(points, rankRows, user.highestRankLevel);

    return {
      id: user.id,
      realName: user.realName,
      nickname: user.nickname,
      avatarKey: isAvatarKey(user.avatarKey) ? user.avatarKey : null,
      role: user.role,
      points,
      rank: progress.current,
      nextRank: progress.next,
      pointsToNextRank: progress.pointsToNext,
      rankProgress: progress.progress,
      needsOnboarding: user.nickname === null || !isAvatarKey(user.avatarKey),
      ownsCubes: owned.length > 0,
      csrfToken,
    };
  }
}
