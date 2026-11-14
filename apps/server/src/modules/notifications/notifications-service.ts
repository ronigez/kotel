import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { NotificationDto, NotificationListDto, NotificationPayload } from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import { notifications } from '../../db/schema.ts';

/** התראות אישיות בתוך המערכת. נוצרות רק על ידי השרת, כחלק מהפעולה שגרמה להן. */
export class NotificationsService {
  constructor(private readonly db: Db) {}

  /** יוצר התראה. מקבל טרנזקציה כדי שההתראה תישמר רק אם הפעולה כולה הצליחה. */
  async create(executor: DbExecutor, userId: string, payload: NotificationPayload, at: Date): Promise<void> {
    await this.createMany(executor, [userId], payload, at);
  }

  async createMany(
    executor: DbExecutor,
    userIds: readonly string[],
    payload: NotificationPayload,
    at: Date,
  ): Promise<void> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return;
    await executor.insert(notifications).values(
      unique.map((userId) => ({
        userId,
        kind: payload.kind,
        payload: payload as unknown as Record<string, unknown>,
        createdAt: at,
      })),
    );
  }

  async list(userId: string, limit: number): Promise<NotificationListDto> {
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.id))
      .limit(limit);
    const items: NotificationDto[] = rows.map((row) => ({
      id: String(row.id),
      createdAt: row.createdAt.toISOString(),
      read: row.readAt !== null,
      payload: row.payload as unknown as NotificationPayload,
    }));
    return { items, unreadCount: await this.unreadCount(userId) };
  }

  async unreadCount(userId: string): Promise<number> {
    const rows = await this.db
      .select({ value: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return rows[0]?.value ?? 0;
  }

  async markAllRead(userId: string, at: Date): Promise<void> {
    await this.db
      .update(notifications)
      .set({ readAt: at })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  }
}
