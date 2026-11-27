import { and, desc, eq, lt } from 'drizzle-orm';
import type { AuditEntryDto, AuditPageDto, Role } from '@kotel/shared';
import type { Db, DbExecutor } from '../../db/client.ts';
import { auditLog, users } from '../../db/schema.ts';

/**
 * יומן הפעולות (Audit Log).
 *
 * כל פעולה משמעותית נרשמת כאן: מי ביצע, מה, על מה, מתי ומאיזו כתובת.
 * השירות חושף רק הוספה וקריאה. אין בו עדכון או מחיקה, ואין נתיב API שמאפשר אותם.
 */

export interface AuditEvent {
  action: string;
  actor?: { id: string; role: Role } | null;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ip?: string | null;
}

export const AUDIT_PAGE_SIZE_MAX = 100;

export class AuditService {
  constructor(private readonly db: Db) {}

  /**
   * רושם פעולה ביומן. כשהפעולה רצה בטרנזקציה מעבירים אותה כאן, כדי שהרישום
   * יישמר יחד איתה: פעולה שבוטלה לא תירשם, ופעולה שהצליחה לא תישאר בלי רישום.
   */
  async record(event: AuditEvent, executor: DbExecutor = this.db): Promise<void> {
    await executor.insert(auditLog).values({
      action: event.action,
      actorUserId: event.actor?.id ?? null,
      actorRole: event.actor?.role ?? null,
      targetType: event.targetType ?? null,
      targetId: event.targetId ?? null,
      details: event.details ?? null,
      ip: event.ip ?? null,
    });
  }

  /** מחזיר רשומות מהחדשה לישנה. `before` הוא המזהה האחרון מהעמוד הקודם. */
  async list(params: { limit: number; before?: number; targetType?: string; targetId?: string }): Promise<AuditPageDto> {
    const limit = Math.min(Math.max(params.limit, 1), AUDIT_PAGE_SIZE_MAX);
    const rows = await this.db
      .select({ entry: auditLog, actorRealName: users.realName })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.actorUserId, users.id))
      .where(
        and(
          params.before ? lt(auditLog.id, params.before) : undefined,
          params.targetType ? eq(auditLog.targetType, params.targetType) : undefined,
          params.targetId ? eq(auditLog.targetId, params.targetId) : undefined,
        ),
      )
      .orderBy(desc(auditLog.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const items: AuditEntryDto[] = page.map(({ entry, actorRealName }) => ({
      id: String(entry.id),
      at: entry.at.toISOString(),
      action: entry.action,
      actorId: entry.actorUserId,
      actorRealName,
      actorRole: entry.actorRole,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
      ip: entry.ip,
    }));
    const last = page.at(-1);
    return {
      items,
      nextCursor: rows.length > limit && last ? String(last.entry.id) : null,
    };
  }
}
