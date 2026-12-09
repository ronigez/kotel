import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet } from 'react-router';
import type { ReportDto } from '@kotel/shared';
import { api } from '../../lib/api.ts';
import { useAwaitingQuestions } from './QuestionsAdminPage.tsx';

const TABS = [
  { to: '/admin', label: 'נתונים', end: true },
  { to: '/admin/reports', label: 'דיווחים' },
  { to: '/admin/questions', label: 'שאלות' },
  { to: '/admin/bugs', label: 'תקלות' },
  { to: '/admin/cubes', label: 'קוביות' },
  { to: '/admin/users', label: 'משתמשים' },
  { to: '/admin/updates', label: 'עדכונים' },
  { to: '/admin/gamification', label: 'משחקיות' },
  { to: '/admin/home', label: 'עמוד הבית' },
  { to: '/admin/audit', label: 'יומן פעולות' },
];

export const REPORTS_KEY = ['admin', 'reports'] as const;

/** מסגרת אזור הניהול: כותרת ולשוניות. גלוי למנהלי Flow בלבד, וההרשאה נאכפת בשרת בכל בקשה. */
export function AdminLayout() {
  const reports = useQuery({ queryKey: REPORTS_KEY, queryFn: () => api.get<ReportDto[]>('/api/admin/reports'), refetchInterval: 60_000 });
  const openReports = reports.data?.length ?? 0;
  const awaiting = useAwaitingQuestions().data?.length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="font-display text-sm font-semibold text-violet">ניהול</p>
        <p className="text-ink-soft">ניהול בקשות ופניות נעשה מתוך עמוד הבקשה או הפנייה עצמה.</p>
      </div>
      <nav aria-label="ניווט באזור הניהול" className="flex gap-1 overflow-x-auto border-b border-line pb-px">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `flex shrink-0 items-center gap-1.5 rounded-t-lg border-b-[3px] px-4 py-2 font-display font-semibold ${
                isActive ? 'border-violet text-violet' : 'border-transparent text-ink-soft hover:text-ink'
              }`
            }
          >
            {tab.label}
            {tab.to === '/admin/reports' && openReports > 0 ? (
              <span className="rounded-full bg-coral px-1.5 text-xs font-bold text-white tabular-nums">{openReports}</span>
            ) : null}
            {tab.to === '/admin/questions' && awaiting > 0 ? (
              <span className="rounded-full bg-coral px-1.5 text-xs font-bold text-white tabular-nums" aria-label={`${awaiting} ממתינות לתשובה`}>
                {awaiting >= 50 ? '50+' : awaiting}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
