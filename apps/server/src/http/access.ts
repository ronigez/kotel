import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { SessionContext, SessionService } from '../auth/session-service.ts';
import { AppError, errors } from './errors.ts';
import type { UserRateLimiter } from './user-rate-limit.ts';

/**
 * אכיפת הזדהות, הרשאות ו-CSRF לכל נתיבי ה-API.
 *
 * ברירת המחדל היא נתיב סגור: כל נתיב תחת ‎/api‎ דורש משתמש מחובר, אלא אם הוגדר
 * במפורש כ-public. כך נתיב חדש שנשכח להגדיר לו הרשאה נשאר מוגן ולא נחשף.
 * ההרשאות נאכפות כאן, בשרת. הממשק רק מסתיר כפתורים.
 */

export type AccessLevel = 'public' | 'user' | 'admin';

declare module 'fastify' {
  interface FastifyRequest {
    /** המשתמש המחובר. null בנתיבים ציבוריים כשאין התחברות. */
    auth: SessionContext | null;
  }
  interface FastifyContextConfig {
    /** רמת הגישה לנתיב. ברירת המחדל היא user. */
    access?: AccessLevel;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-csrf-token';

export function sessionCookieName(secure: boolean): string {
  // הקידומת ‎__Host-‎ מחייבת את הדפדפן לקבל את ה-Cookie רק ב-HTTPS ורק לדומיין הזה.
  return secure ? '__Host-kotel_sid' : 'kotel_sid';
}

function csrfMatches(expected: string, received: unknown): boolean {
  if (typeof received !== 'string') return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(received);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** מחזיר את המשתמש המחובר. לשימוש בנתיבים שאינם public, שבהם תמיד יש משתמש. */
export function requireAuth(request: FastifyRequest): SessionContext {
  if (!request.auth) {
    throw errors.unauthenticated();
  }
  return request.auth;
}

export function registerAccessControl(
  app: FastifyInstance,
  options: { sessions: SessionService; cookieSecure: boolean; userRateLimiter: UserRateLimiter },
): void {
  const cookieName = sessionCookieName(options.cookieSecure);
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) {
      return;
    }
    const access: AccessLevel = request.routeOptions?.config?.access ?? 'user';

    const token = request.cookies[cookieName];
    let hadInvalidSession = false;
    if (token) {
      const resolution = await options.sessions.resolve(token);
      if (resolution.status === 'active') {
        request.auth = resolution.context;
      } else {
        hadInvalidSession = true;
        reply.clearCookie(cookieName, { path: '/' });
      }
    }

    if (access === 'public') {
      return;
    }
    if (!request.auth) {
      throw hadInvalidSession ? errors.sessionExpired() : errors.unauthenticated();
    }
    // ההגבלה היא לפי המשתמש שאומת, ולא לפי ערך ה-Cookie, כדי שאי אפשר יהיה לעקוף אותה בערכים מזויפים.
    // נתיבים ציבוריים, כמו נקודות הבדיקה של התשתית, לא נספרים.
    if (!options.userRateLimiter.allow(request.auth.user.id)) {
      throw new AppError(429, 'RATE_LIMITED', 'יותר מדי בקשות. נסו שוב בעוד דקה');
    }
    if (access === 'admin' && request.auth.user.role !== 'admin') {
      throw errors.forbidden();
    }
    if (!SAFE_METHODS.has(request.method) && !csrfMatches(request.auth.csrfToken, request.headers[CSRF_HEADER])) {
      throw errors.csrfInvalid();
    }
  });
}
