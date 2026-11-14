import { createHash, randomBytes } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { sessions, users, type UserRow } from '../db/schema.ts';

/**
 * ניהול Sessions בצד השרת.
 *
 * הדפדפן מחזיק רק טוקן אקראי ב-Cookie מסוג httpOnly. בבסיס הנתונים נשמר
 * ה-hash של הטוקן, כך שגם מי שקורא את הטבלה לא יכול להתחזות למשתמש.
 * Session פג בשני מקרים: עבר הזמן המרבי מאז ההתחברות, או שלא הייתה פעילות
 * במשך זמן ההמתנה שהוגדר.
 */

export interface SessionContext {
  sessionId: string;
  csrfToken: string;
  idToken: string | null;
  user: UserRow;
}

export type SessionResolution =
  | { status: 'active'; context: SessionContext }
  | { status: 'missing' | 'expired' | 'disabled' };

export interface SessionOptions {
  ttlHours: number;
  idleMinutes: number;
}

/** מעדכנים את "נראה לאחרונה" לכל היותר פעם בדקה, כדי לא לכתוב לבסיס הנתונים בכל בקשה. */
const TOUCH_INTERVAL_MS = 60_000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class SessionService {
  constructor(
    private readonly db: Db,
    private readonly options: SessionOptions,
    /** שעון שאפשר להחליף בבדיקות. */
    private readonly now: () => Date = () => new Date(),
  ) {}

  async create(params: {
    userId: string;
    idToken: string | null;
    ip: string | null;
    userAgent: string | null;
  }): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    const expiresAt = new Date(now.getTime() + this.options.ttlHours * 3_600_000);
    await this.db.insert(sessions).values({
      tokenHash: hashToken(token),
      userId: params.userId,
      csrfToken: randomBytes(24).toString('base64url'),
      idToken: params.idToken,
      ip: params.ip,
      userAgent: params.userAgent?.slice(0, 300) ?? null,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
    });
    return { token, expiresAt };
  }

  async resolve(token: string): Promise<SessionResolution> {
    const rows = await this.db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, hashToken(token)))
      .limit(1);
    const row = rows[0];
    if (!row) {
      return { status: 'missing' };
    }

    const now = this.now();
    const idleLimit = new Date(row.session.lastSeenAt.getTime() + this.options.idleMinutes * 60_000);
    if (row.session.expiresAt <= now || idleLimit <= now) {
      await this.destroy(row.session.id);
      return { status: 'expired' };
    }
    if (!row.user.isActive) {
      await this.destroy(row.session.id);
      return { status: 'disabled' };
    }

    if (now.getTime() - row.session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.session.id));
    }

    return {
      status: 'active',
      context: {
        sessionId: row.session.id,
        csrfToken: row.session.csrfToken,
        idToken: row.session.idToken,
        user: row.user,
      },
    };
  }

  async destroy(sessionId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.id, sessionId));
  }

  /** מנתק את המשתמש מכל המכשירים. משמש כשחשבון מושבת. */
  async destroyAllForUser(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async purgeExpired(): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, this.now()));
  }
}
