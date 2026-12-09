import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import type { AuthConfigDto } from '@kotel/shared';
import { Banner, FullPage, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { SWITCH_USER_FLAG } from './session.tsx';

/**
 * בחירת משתמש דמה בסביבת הפיתוח, במקום התחברות מול Keycloak.
 * השרת חוסם את המצב הזה ב-production, והמסך מציג אז רק הודעה.
 */
export function DevLoginPage() {
  const [params] = useSearchParams();
  const state = params.get('state');
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api.get<AuthConfigDto>('/api/auth/config') });

  useEffect(() => {
    if (config.data?.mode === 'dev' && state && !sessionStorage.getItem(SWITCH_USER_FLAG)) {
      window.location.assign(
        `/api/auth/callback?state=${encodeURIComponent(state)}&persona=dana`,
      );
    }
  }, [config.data, state]);

  return (
    <FullPage>
      <main className="stone-card flex w-full max-w-md flex-col gap-5 p-6 sm:p-8">
        <div>
          <span className="rounded-full bg-gold-soft px-3 py-1 text-sm font-semibold text-gold">סביבת פיתוח</span>
          <h1 className="mt-3 text-2xl font-extrabold">בחירת משתמש דמה</h1>
          <p className="mt-1 text-ink-soft">ברשת הסגורה המסך הזה לא קיים, וההתחברות היא מול ה-Keycloak הארגוני.</p>
        </div>

        {config.isPending ? <Spinner /> : null}
        {config.isError ? <Banner tone="error">{config.error.message}</Banner> : null}

        {config.data && (config.data.mode !== 'dev' || !state) ? (
          <>
            <Banner tone="warning">
              {config.data.mode === 'setup'
                ? 'ההתחברות הארגונית עדיין לא הוגדרה.'
                : config.data.mode !== 'dev'
                  ? 'מצב הפיתוח כבוי בסביבה הזו.'
                  : 'צריך להתחיל את ההתחברות ממסך הכניסה.'}
            </Banner>
            <Link to="/login" className="btn btn-secondary self-start">
              חזרה למסך הכניסה
            </Link>
          </>
        ) : null}

        {config.data?.mode === 'dev' && state ? (
          <ul className="flex flex-col gap-3">
            {config.data.devPersonas.map((persona) => (
              <li key={persona.id}>
                <a
                  className="btn btn-secondary w-full justify-between"
                  onClick={() => sessionStorage.removeItem(SWITCH_USER_FLAG)}
                  href={`/api/auth/callback?state=${encodeURIComponent(state)}&persona=${encodeURIComponent(persona.id)}`}
                >
                  <span>{persona.displayName}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-sm ${
                      persona.role === 'admin' ? 'bg-violet-soft text-violet' : 'bg-surface-2 text-ink-soft'
                    }`}
                  >
                    {persona.description}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </main>
    </FullPage>
  );
}
