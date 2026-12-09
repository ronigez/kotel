import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  BUG_REGISTRY_FILTERS,
  type BugRegistryDto,
  type BugRegistryFilter,
} from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useMe } from '../auth/session.tsx';
import { BugCard } from '../cubes/parts.tsx';
import { useCubes, useMyCubes } from '../cubes/queries.ts';

const FILTER_LABELS: Record<BugRegistryFilter, string> = {
  open: 'תקלות פתוחות',
  all: 'כל התקלות',
  public: 'חשופות לכלל המשתמשים',
  private: 'תקלות פרטיות',
  resolved: 'נפתרו או נסגרו',
};

export function BugsPage() {
  const me = useMe();
  const [filter, setFilter] = useState<BugRegistryFilter>('open');
  const [search, setSearch] = useSearchParams();
  const cubeId = /^\d+$/.test(search.get('cube') ?? '') ? search.get('cube')! : '';
  const cubes = useCubes();
  const mine = useMyCubes();
  // גם קובייה לא פעילה שבבעלות המשתמש מוצגת בסינון.
  const options = new Map([...(cubes.data ?? []), ...(mine.data ?? [])].map((cube) => [cube.id, cube.name]));
  const params = new URLSearchParams({ filter });
  if (cubeId) params.set('cubeId', cubeId);
  const query = useQuery({
    queryKey: ['bugs', filter, cubeId],
    queryFn: () => api.get<BugRegistryDto>(`/api/bugs?${params.toString()}`),
  });
  const filters = BUG_REGISTRY_FILTERS.filter((value) => me.role === 'admin' || me.ownsCubes || value !== 'private');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">מאגר תקלות</h1>
          <p className="mt-1 text-ink-soft">
            {me.role === 'admin' ? 'כל דיווחי התקלות, כולל דיווחים פרטיים.' : me.ownsCubes ? 'תקלות שנחשפו לכלל המשתמשים, וכל התקלות בקוביות שלך.' : 'דיווחי תקלות שנחשפו לכלל המשתמשים.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
        {options.size > 0 ? (
          <label className="flex flex-col gap-1 font-semibold">
            קובייה
            <select className="field-input" value={cubeId} onChange={(event) => setSearch(event.target.value ? { cube: event.target.value } : {}, { replace: true })}>
              <option value="">כל הקוביות</option>
              {[...options].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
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
      </div>

      {query.isPending ? <Spinner label="טוען תקלות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data ? <p className="text-sm text-ink-soft">{query.data.total} תקלות</p> : null}
      {query.data?.items.length === 0 ? <EmptyState title="לא נמצאו תקלות">אפשר לבחור מסנן אחר או לפתוח דיווח על תקלה.</EmptyState> : null}
      {query.data && query.data.items.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {query.data.items.map((bug) => (
            <li key={bug.id}>
              <BugCard bug={bug} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
