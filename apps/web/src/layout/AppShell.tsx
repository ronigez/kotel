import { Link, NavLink, Outlet } from 'react-router';
import { useToast } from '../components/toast.tsx';
import { useLogout, useMe } from '../features/auth/session.tsx';
import { NotificationBell } from '../features/community/community.tsx';
import { Avatar } from '../features/profile/Avatar.tsx';

const NAV_LINKS = [
  { to: '/requests', label: 'בקשות לקוביות' },
  { to: '/inquiries', label: 'פניות' },
  { to: '/bugs', label: 'תקלות' },
  { to: '/updates', label: 'מה חדש' },
];

const FLOW_ACADEMY_URL = import.meta.env.VITE_FLOW_ACADEMY_URL?.trim();

function BrandMark() {
  return (
    <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="var(--wall-night)" />
      <rect x="4" y="5" width="11" height="6" rx="1" fill="#d8cfb8" />
      <rect x="17" y="5" width="11" height="6" rx="1" fill="#c9bfa5" />
      <rect x="4" y="13" width="7" height="6" rx="1" fill="#c9bfa5" />
      <rect x="13" y="13" width="15" height="6" rx="1" fill="#e9b949" />
      <rect x="4" y="21" width="14" height="6" rx="1" fill="#d8cfb8" />
      <rect x="20" y="21" width="8" height="6" rx="1" fill="#bdb298" />
    </svg>
  );
}

const navLinkClass = ({ isActive }: { isActive: boolean }): string =>
  `shrink-0 rounded-md px-3 py-1.5 font-display font-semibold ${
    isActive ? 'bg-primary-soft text-primary-strong' : 'text-ink hover:bg-surface-2'
  }`;

export function AppShell() {
  const me = useMe();
  const logout = useLogout();
  const toast = useToast();

  const handleLogout = (): void => {
    logout.mutate(undefined, { onError: (error) => toast.error(error.message) });
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="btn btn-primary sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-4 focus-visible:z-50"
      >
        דילוג לתוכן
      </a>

      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
          <Link to="/" className="flex items-center gap-2.5 rounded-md">
            <BrandMark />
            <span className="font-display text-xl font-extrabold">הכותל</span>
          </Link>

          <nav aria-label="ניווט ראשי" className="order-last flex w-full items-center gap-1 overflow-x-auto md:order-none md:w-auto">
            <NavLink to="/" end className={navLinkClass}>
              בית
            </NavLink>
            {NAV_LINKS.map((link) => (
              <NavLink key={link.to} to={link.to} className={navLinkClass}>
                {link.label}
              </NavLink>
            ))}
            {FLOW_ACADEMY_URL ? (
              <a
                href={FLOW_ACADEMY_URL}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm shrink-0"
                aria-label="לאקדמיה — נפתח בחלון חדש"
              >
                לאקדמיה
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M14 5h5v5M19 5l-8 8m-1-7H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            ) : null}
            {me.role === 'admin' ? (
              <NavLink to="/admin" className={navLinkClass}>
                ניהול
              </NavLink>
            ) : null}
          </nav>

          <div className="ms-auto flex items-center gap-2">
            <NotificationBell />
            <Link
              to="/profile"
              className="flex items-center gap-2.5 rounded-lg py-1 ps-1 pe-3 hover:bg-surface-2"
              aria-label={`הפרופיל שלי: ${me.nickname ?? ''}`}
            >
              <Avatar avatarKey={me.avatarKey} size={36} decorative />
              <span className="hidden min-w-0 flex-col leading-tight sm:flex">
                <span className="truncate font-display font-semibold">{me.nickname}</span>
                <span className="text-sm text-ink-soft">{me.rank.name}</span>
              </span>
            </Link>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} disabled={logout.isPending}>
              התנתקות
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-line py-4 text-center text-sm text-ink-soft">הכותל · קהילת המשתמשים של Flow</footer>
    </div>
  );
}
