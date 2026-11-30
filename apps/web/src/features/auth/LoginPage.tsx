import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router';
import type { AuthConfigDto } from '@kotel/shared';
import { Banner, FullPage, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { KotelWall } from '../wall/KotelWall.tsx';
import { consumeSessionExpired, loginUrl, useSession } from './session.tsx';

const ERROR_MESSAGES: Record<string, string> = {
  login_failed: 'ההתחברות לא הצליחה. נסו שוב.',
  account_disabled: 'החשבון הושבת. פנו לצוות Flow.',
  provider_unavailable: 'מערכת ההזדהות הארגונית לא זמינה כרגע. נסו שוב בעוד כמה דקות.',
  setup_required: 'המערכת עדיין לא הוגדרה. יש לפנות לצוות התמיכה כדי להפעיל התחברות ארגונית.',
};

const WALL_SEEN_FLAG = 'kotel.wallSeen';

function wallAlreadySeen(): boolean {
  try {
    return sessionStorage.getItem(WALL_SEEN_FLAG) === '1';
  } catch {
    return false;
  }
}

/**
 * מסך הכניסה: הכותל נבנה, עובר עליו פס אור, ואז מופיע כפתור ההתחברות.
 * מי שכבר ראה את האנימציה באותה לשונית מקבל קיר בנוי, כדי לא לחכות שוב.
 */
export function LoginPage() {
  const session = useSession();
  const authConfig = useQuery({
    queryKey: ['auth-config'],
    queryFn: () => api.get<AuthConfigDto>('/api/auth/config'),
  });
  const [params] = useSearchParams();
  const [instant] = useState(wallAlreadySeen);
  const [built, setBuilt] = useState(instant);
  const [expired] = useState(consumeSessionExpired);
  const [redirecting, setRedirecting] = useState(false);

  const returnTo = params.get('returnTo') ?? '/';
  const errorMessage = ERROR_MESSAGES[params.get('error') ?? ''];

  if (session.status === 'authenticated') {
    return <Navigate to="/" replace />;
  }
  if (session.status === 'error') {
    return (
      <FullPage>
        <div className="flex max-w-md flex-col gap-4">
          <Banner tone="error">{session.message}</Banner>
          <button type="button" className="btn btn-secondary self-start" onClick={session.retry}>
            ניסיון נוסף
          </button>
        </div>
      </FullPage>
    );
  }

  const handleBuilt = (): void => {
    setBuilt(true);
    try {
      sessionStorage.setItem(WALL_SEEN_FLAG, '1');
    } catch {
      // בלי אחסון האנימציה פשוט תוצג שוב בפעם הבאה.
    }
  };

  return (
    <KotelWall instant={instant} onBuilt={handleBuilt} className="min-h-dvh">
      <main className="relative z-10 flex min-h-dvh flex-col justify-end">
        <div
          className={`bg-gradient-to-t from-black/85 via-black/60 to-transparent px-4 pt-28 pb-10 transition-all duration-700 sm:pb-14 ${
            built ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-4 opacity-0'
          }`}
        >
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center text-[#f3eee2]">
            <h1 className="text-6xl font-extrabold tracking-wide drop-shadow-lg sm:text-7xl">הכותל</h1>
            <p className="text-lg text-[#f3eee2]/85">קהילת המשתמשים של Flow</p>

            {expired && !errorMessage ? (
              <div className="w-full text-start">
                <Banner tone="info">ההתחברות פגה מטעמי אבטחה. צריך להתחבר מחדש.</Banner>
              </div>
            ) : null}
            {errorMessage ? (
              <div className="w-full text-start">
                <Banner tone="error">{errorMessage}</Banner>
              </div>
            ) : null}
            {authConfig.data?.mode === 'setup' ? (
              <div className="w-full text-start">
                <Banner tone="warning">
                  ההתחברות הארגונית עדיין לא הוגדרה. יש להגדיר את החיבור הארגוני לפני שניתן יהיה להתחבר.
                </Banner>
              </div>
            ) : null}
            {authConfig.data?.temporaryStorage ? (
              <div className="w-full text-start">
                <Banner tone="warning">הנתונים נשמרים זמנית ויימחקו כשהשרת יופעל מחדש.</Banner>
              </div>
            ) : null}

            {authConfig.data?.mode === 'setup' ? null : (
              <a
                href={loginUrl(returnTo)}
                className="btn btn-lg mt-1 bg-[#efe6cf] text-[#1f2326] shadow-[0_3px_0_#b9ac8b] hover:brightness-105 active:translate-y-0.5"
                aria-disabled={redirecting || !built}
                tabIndex={built ? 0 : -1}
                onClick={() => setRedirecting(true)}
              >
                {redirecting ? <Spinner label="מעביר להתחברות" /> : null}
                התחברות ארגונית
              </a>
            )}
            <p className="text-sm text-[#f3eee2]/70">הכניסה עם המשתמש הארגוני שלך, בלי סיסמה נוספת</p>
          </div>
        </div>
      </main>
    </KotelWall>
  );
}
