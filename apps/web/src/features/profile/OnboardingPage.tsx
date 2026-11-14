import { Navigate, useNavigate } from 'react-router';
import { useToast } from '../../components/toast.tsx';
import { FullPage } from '../../components/ui.tsx';
import { useMe } from '../auth/session.tsx';
import { ProfileForm } from './ProfileForm.tsx';

/** המסך הראשון של משתמש חדש: בוחרים כינוי ואווטאר לפני שנכנסים לקהילה. */
export function OnboardingPage() {
  const me = useMe();
  const navigate = useNavigate();
  const toast = useToast();

  if (!me.needsOnboarding) {
    return <Navigate to="/" replace />;
  }

  return (
    <FullPage>
      <main className="stone-card w-full max-w-xl animate-[rise-in_0.35s_ease-out] p-6 sm:p-8">
        <p className="font-display text-sm font-semibold text-primary">ברוכים הבאים לכותל</p>
        <h1 className="mt-1 text-3xl font-extrabold">איך נקרא לך כאן?</h1>
        <p className="mt-2 mb-6 max-w-[52ch] text-ink-soft">
          בכותל כולם מופיעים בכינוי ובאווטאר. כך אפשר להציע, לשאול ולהצביע בחופשיות. אפשר לשנות את שניהם בכל
          רגע.
        </p>
        <ProfileForm
          me={me}
          submitLabel="כניסה לכותל"
          onSaved={(updated) => {
            toast.success(`נעים להכיר, ${updated.nickname}`);
            void navigate('/', { replace: true });
          }}
        />
      </main>
    </FullPage>
  );
}
