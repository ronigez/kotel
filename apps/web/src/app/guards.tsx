import { Navigate, Outlet, useLocation } from 'react-router';
import { Banner, EmptyState, FullPage, Spinner } from '../components/ui.tsx';
import { useMe, useSession } from '../features/auth/session.tsx';

/**
 * שומרי הניווט בצד הלקוח. הם קובעים רק מה מוצג.
 * ההרשאות האמיתיות נאכפות בשרת, בכל בקשה.
 */

export function RequireAuth() {
  const session = useSession();
  const location = useLocation();

  if (session.status === 'loading') {
    return (
      <FullPage>
        <Spinner label="טוען את הכותל" size={32} />
      </FullPage>
    );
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
  if (session.status === 'anonymous') {
    const returnTo = `${location.pathname}${location.search}`;
    const target = returnTo === '/' ? '/login' : `/login?returnTo=${encodeURIComponent(returnTo)}`;
    return <Navigate to={target} replace />;
  }
  if (session.me.needsOnboarding && location.pathname !== '/welcome') {
    return <Navigate to="/welcome" replace />;
  }
  return <Outlet />;
}

export function RequireAdmin() {
  const me = useMe();
  if (me.role !== 'admin') {
    return <EmptyState title="האזור הזה פתוח למנהלי Flow בלבד" />;
  }
  return <Outlet />;
}
