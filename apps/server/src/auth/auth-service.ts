import { randomBytes } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import type { AppConfig } from '../config/env.ts';
import type { Db } from '../db/client.ts';
import { loginAttempts } from '../db/schema.ts';
import { AppError, errors } from '../http/errors.ts';
import type { AuditService } from '../modules/audit/audit-service.ts';
import type { UsersService } from '../modules/users/users-service.ts';
import type { AuthProvider } from './provider.ts';
import { resolveRole } from './roles.ts';
import type { SessionContext, SessionService } from './session-service.ts';

/**
 * תהליך ההתחברות וההתנתקות.
 *
 * השירות הזה מחבר בין ספק ההזדהות, טבלת המשתמשים, ה-Sessions ויומן הפעולות.
 * הוא לא יודע איזה ספק מחובר, ועובד רק מול הממשק AuthProvider.
 */

const LOGIN_ATTEMPT_TTL_MS = 10 * 60_000;

/**
 * מונע Open Redirect: אחרי התחברות מפנים רק לנתיב פנימי במערכת.
 * כל ערך אחר (כתובת מלאה, ‎//host‎, לוכסן הפוך) מוחלף בעמוד הבית.
 */
export function sanitizeReturnTo(value: string | undefined | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/';
  }
  if (hasControlCharacter(value) || value.startsWith('/api/')) {
    return '/';
  }
  return value;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 0x20) return true;
  }
  return false;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly provider: AuthProvider,
    private readonly sessions: SessionService,
    private readonly usersService: UsersService,
    private readonly audit: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get redirectUri(): string {
    return new URL('/api/auth/callback', this.config.http.publicUrl).href;
  }

  async beginLogin(returnTo: string | undefined): Promise<{ attemptId: string; redirectUrl: string }> {
    const { redirectUrl, transient } = await this.provider.startLogin({ redirectUri: this.redirectUri });
    const attemptId = randomBytes(24).toString('base64url');
    const now = this.now();

    await this.db.delete(loginAttempts).where(lt(loginAttempts.expiresAt, now));
    await this.db.insert(loginAttempts).values({
      id: attemptId,
      state: transient.state,
      nonce: transient.nonce,
      codeVerifier: transient.codeVerifier,
      returnTo: sanitizeReturnTo(returnTo),
      createdAt: now,
      expiresAt: new Date(now.getTime() + LOGIN_ATTEMPT_TTL_MS),
    });
    return { attemptId, redirectUrl };
  }

  /**
   * משלים התחברות אחרי החזרה מספק ההזדהות.
   * ניסיון ההתחברות נמחק מיד, כך שאי אפשר להשתמש באותה חזרה פעמיים.
   */
  async completeLogin(
    attemptId: string | undefined,
    callbackUrl: URL,
    meta: RequestMeta,
  ): Promise<{ sessionToken: string; expiresAt: Date; returnTo: string }> {
    if (!attemptId) {
      throw errors.loginFailed();
    }
    const deleted = await this.db.delete(loginAttempts).where(eq(loginAttempts.id, attemptId)).returning();
    const attempt = deleted[0];
    const now = this.now();
    if (!attempt || attempt.expiresAt <= now) {
      throw errors.loginFailed('תהליך ההתחברות פג. נסו להתחבר שוב');
    }

    let identity;
    try {
      identity = await this.provider.completeLogin({
        callbackUrl,
        transient: { state: attempt.state, nonce: attempt.nonce, codeVerifier: attempt.codeVerifier },
      });
    } catch (cause) {
      await this.audit.record({
        action: 'auth.login_failed',
        details: { reason: cause instanceof Error ? cause.message : 'unknown' },
        ip: meta.ip,
      });
      throw new AppError(401, 'LOGIN_FAILED', 'ההתחברות נכשלה. נסו שוב', undefined);
    }

    const role = resolveRole(identity.groups, this.config.auth.adminGroups);
    const { user, created, previousRole } = await this.usersService.upsertFromIdentity(identity, role, now, this.config.auth.bootstrapFirstAdmin);

    if (!user.isActive) {
      await this.audit.record({
        action: 'auth.login_blocked',
        actor: { id: user.id, role: user.role },
        details: { reason: 'account_disabled' },
        ip: meta.ip,
      });
      throw errors.accountDisabled();
    }

    await this.sessions.purgeExpired();
    const session = await this.sessions.create({
      userId: user.id,
      idToken: identity.idToken,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    await this.audit.record({
      action: 'auth.login',
      actor: { id: user.id, role: user.role },
      details: { provider: this.provider.kind, firstLogin: created },
      ip: meta.ip,
    });
    const becameFirstAdmin = user.roleManagedInApp && user.role === 'admin' && previousRole !== 'admin';
    if (becameFirstAdmin || (previousRole !== null && previousRole !== user.role)) {
      await this.audit.record({
        action: 'auth.role_changed',
        actor: { id: user.id, role: user.role },
        targetType: 'user',
        targetId: user.id,
        details: { from: previousRole, to: user.role, source: becameFirstAdmin ? 'first_admin' : 'identity_provider' },
        ip: meta.ip,
      });
    }

    return { sessionToken: session.token, expiresAt: session.expiresAt, returnTo: attempt.returnTo };
  }

  async logout(context: SessionContext, meta: RequestMeta): Promise<{ redirectUrl: string | null }> {
    await this.sessions.destroy(context.sessionId);
    await this.audit.record({
      action: 'auth.logout',
      actor: { id: context.user.id, role: context.user.role },
      ip: meta.ip,
    });

    try {
      const redirectUrl = await this.provider.buildLogoutUrl({
        idToken: context.idToken,
        postLogoutRedirectUri: new URL('/login', this.config.http.publicUrl).href,
      });
      return { redirectUrl };
    } catch {
      // ה-Session המקומי כבר נמחק. אם הספק לא זמין, המשתמש עדיין מנותק מהמערכת.
      return { redirectUrl: null };
    }
  }
}
