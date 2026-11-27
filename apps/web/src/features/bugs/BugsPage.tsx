import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  BUG_REGISTRY_FILTERS,
  BUG_STATUS_LABELS,
  type BugRegistryDto,
  type BugRegistryFilter,
} from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatDateTime } from '../../lib/format.ts';
import { useMe } from '../auth/session.tsx';

const FILTER_LABELS: Record<BugRegistryFilter, string> = {
  open: 'תקלות פתוחות',
  all: 'כל התקלות',
  public: 'חשופות לכלל המשתמשים',
  private: 'תקלות פרטיות',
  resolved: 'נפתרו או נסגרו',
};

const STATUS_STYLES = {
  new: 'bg-gold-soft text-gold',
  in_progress: 'bg-sky-soft text-sky',
  resolved: 'bg-leaf-soft text-leaf',
  closed: 'bg-surface-2 text-ink-soft',
} as const;

export function BugsPage() {
  const me = useMe();
  const [filter, setFilter] = useState<BugRegistryFilter>('open');
  const params = new URLSearchParams({ filter });
  const query = useQuery({
    queryKey: ['bugs', filter],
    queryFn: () => api.get<BugRegistryDto>(`/api/bugs?${params.toString()}`),
  });
  const filters = BUG_REGISTRY_FILTERS.filter((value) => me.role === 'admin' || value !== 'private');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">מאגר תקלות</h1>
          <p className="mt-1 text-ink-soft">
            {me.role === 'admin' ? 'כל דיווחי התקלות, כולל דיווחים פרטיים.' : 'דיווחי תקלות שנחשפו לכלל המשתמשים.'}
          </p>
        </div>
        <label className="flex flex-col gap-1 font-semibold">
          סינון תקלות
          <select className="field-input" value={filter} onChange={(event) => setFilter(event.target.value as BugRegistryFilter)}>
            {filters.map((value) => (
              <option key={value} value={value}>
                {FILTER_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {query.isPending ? <Spinner label="טוען תקלות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data ? <p className="text-sm text-ink-soft">{query.data.total} תקלות</p> : null}
      {query.data?.items.length === 0 ? <EmptyState title="לא נמצאו תקלות">אפשר לבחור מסנן אחר או לפתוח דיווח על תקלה.</EmptyState> : null}
      {query.data && query.data.items.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {query.data.items.map((bug) => (
            <li key={bug.id}>
              <article className="stone-card flex flex-col gap-3 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${STATUS_STYLES[bug.status]}`}>
                    {BUG_STATUS_LABELS[bug.status]}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${
                      bug.visibility === 'public' ? 'bg-leaf-soft text-leaf' : 'bg-violet-soft text-violet'
                    }`}
                  >
                    {bug.visibility === 'public' ? 'חשופה לכלל המשתמשים' : 'פרטית'}
                  </span>
                </div>
                <h2 className="text-lg font-bold">
                  <Link to={`/inquiries/${bug.id}`} className="rounded hover:text-primary hover:underline">
                    {bug.title}
                  </Link>
                </h2>
                <p className="whitespace-pre-wrap break-words text-ink-soft">{bug.excerpt}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
                  <span>{bug.authorName ?? 'מדווח אנונימי'}</span>
                  <time dateTime={bug.openedAt}>נפתחה {formatDateTime(bug.openedAt)}</time>
                </div>
              </article>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
