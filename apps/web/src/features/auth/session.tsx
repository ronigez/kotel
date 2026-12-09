import { useMutation, useQuery } from '@tanstack/react-query';
import type { LogoutDto, MeDto } from '@kotel/shared';
import { ApiError, api, setCsrfToken } from '../../lib/api.ts';

/**
 * מצב ההתחברות של המשתמש. המקור היחיד הוא השרת (‎/api/me‎):
 * הדפדפן לא שומר שום מידע על המשתמש מעבר ל-Cookie שהוא לא יכול לקרוא.
 */

/** סביבת פיתוח: המשתמש ביקש לבחור משתמש דמה, ולכן לא נכנסים אוטומטית. */
export const SWITCH_USER_FLAG = 'kotel.switchUser';
export const ME_QUERY_KEY = ['me'] as const;
const SESSION_EXPIRED_FLAG = 'kotel.sessionExpired';

export type SessionState =
  | { status: 'loading' }
  | { status: 'error'; message: string; retry: () => void }
  | { status: 'anonymous' }
  | { status: 'authenticated'; me: MeDto };

async function fetchMe(): Promise<MeDto | null> {
  try {
    const me = await api.get<MeDto>('/api/me');
    setCsrfToken(me.csrfToken);
    return me;
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthenticated) {
      setCsrfToken(null);
      if (error.code === 'SESSION_EXPIRED') markSessionExpired();
      return null;
    }
    throw error;
  }
}

export function useSession(): SessionState {
  const query = useQuery({ queryKey: ME_QUERY_KEY, queryFn: fetchMe, staleTime: 60_000, retry: 1 });
  if (query.isPending) return { status: 'loading' };
  if (query.isError) {
    const message = query.error instanceof ApiError ? query.error.message : 'משהו השתבש. נסו שוב בעוד רגע';
    return { status: 'error', message, retry: () => void query.refetch() };
  }
  return query.data ? { status: 'authenticated', me: query.data } : { status: 'anonymous' };
}

/** לשימוש במסכים שמוצגים רק למשתמש מחובר. */
export function useMe(): MeDto {
  const session = useSession();
  if (session.status !== 'authenticated') {
    throw new Error('useMe נקרא בלי משתמש מחובר');
  }
  return session.me;
}

export function useLogout() {
  return useMutation({
    mutationFn: () => api.post<LogoutDto>('/api/auth/logout'),
    onSuccess: (result) => {
      setCsrfToken(null);
      // טעינה מלאה של הדף מוחקת מהזיכרון את כל המידע של המשתמש שהתנתק, וזה חשוב
      // בעמדות משותפות. כשיש ספק הזדהות מתנתקים גם אצלו, כדי שהמשתמש הבא לא ייכנס אוטומטית.
      window.location.assign(result.redirectUrl ?? '/login');
    },
  });
}

export function markSessionExpired(): void {
  try {
    sessionStorage.setItem(SESSION_EXPIRED_FLAG, '1');
  } catch {
    // אם האחסון חסום, ההודעה פשוט לא תוצג.
  }
}

/** מחזיר true פעם אחת אחרי שההתחברות פגה, כדי להציג הודעה במסך הכניסה. */
export function consumeSessionExpired(): boolean {
  try {
    const expired = sessionStorage.getItem(SESSION_EXPIRED_FLAG) === '1';
    sessionStorage.removeItem(SESSION_EXPIRED_FLAG);
    return expired;
  } catch {
    return false;
  }
}

export function loginUrl(returnTo: string): string {
  return `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
}
