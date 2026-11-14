import { useState } from 'react';
import { Link } from 'react-router';
import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  type RequestSort,
  type RequestStatus,
} from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { useDebounced } from '../../lib/format.ts';
import { RequestCard } from './parts.tsx';
import { useRequests } from './queries.ts';

const PAGE_SIZE = 20;
const SORT_LABELS: Record<RequestSort, string> = { top: 'הכי מבוקשות', new: 'חדשות' };

/** רשימת הבקשות לקוביות, עם מיון, סינון וחיפוש. */
export function RequestsPage() {
  const [sort, setSort] = useState<RequestSort>('top');
  const [status, setStatus] = useState<RequestStatus | ''>('');
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const q = useDebounced(search.trim());

  const query = useRequests({ sort, status: status || undefined, q: q || undefined, mine, limit });
  const hasFilters = Boolean(status || q || mine);
  const resetPaging = (): void => setLimit(PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">בקשות לקוביות</h1>
          <p className="mt-1 max-w-[60ch] text-ink-soft">
            כאן מציעים קוביות חדשות ל-Flow ומצביעים על ההצעות של אחרים. ככל שבקשה מקבלת יותר הצבעות, היא עולה
            בסדר העדיפויות של הצוות.
          </p>
        </div>
        <Link to="/requests/new" className="btn btn-primary">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
          בקשה חדשה
        </Link>
      </div>

      <div className="stone-card flex flex-wrap items-center gap-3 p-3">
        <div role="group" aria-label="מיון" className="flex rounded-lg bg-surface-2 p-1">
          {(Object.keys(SORT_LABELS) as RequestSort[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={sort === option}
              onClick={() => {
                setSort(option);
                resetPaging();
              }}
              className={`cursor-pointer rounded-md px-3 py-1.5 font-display font-semibold ${
                sort === option ? 'bg-surface text-ink shadow-[0_1px_2px_var(--edge-dark)]' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {SORT_LABELS[option]}
            </button>
          ))}
        </div>

        <label className="sr-only" htmlFor="status-filter">
          סינון לפי סטטוס
        </label>
        <select
          id="status-filter"
          className="field-input w-auto"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as RequestStatus | '');
            resetPaging();
          }}
        >
          <option value="">כל הסטטוסים</option>
          {REQUEST_STATUSES.map((option) => (
            <option key={option} value={option}>
              {REQUEST_STATUS_LABELS[option]}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="request-search">
          חיפוש בקשה
        </label>
        <input
          id="request-search"
          type="search"
          className="field-input min-w-40 flex-1"
          placeholder="חיפוש לפי שם או תיאור"
          value={search}
          maxLength={80}
          onChange={(event) => {
            setSearch(event.target.value);
            resetPaging();
          }}
        />

        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-(--primary)"
            checked={mine}
            onChange={(event) => {
              setMine(event.target.checked);
              resetPaging();
            }}
          />
          רק הבקשות שלי
        </label>
      </div>

      {query.isPending ? <Spinner label="טוען בקשות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}

      {query.data && query.data.items.length === 0 ? (
        hasFilters ? (
          <EmptyState title="לא נמצאו בקשות מתאימות">נסו לשנות את החיפוש או את הסינון.</EmptyState>
        ) : (
          <EmptyState
            title="עדיין אין בקשות"
            action={
              <Link to="/requests/new" className="btn btn-primary btn-sm mt-2">
                הגשת הבקשה הראשונה
              </Link>
            }
          >
            חסרה לך קובייה ב-Flow? זה המקום לבקש אותה.
          </EmptyState>
        )
      ) : null}

      {query.data && query.data.items.length > 0 ? (
        <>
          <p className="text-ink-soft" aria-live="polite">
            {query.data.total === 1 ? 'בקשה אחת' : `${query.data.total} בקשות`}
          </p>
          <ul className={`flex flex-col gap-3 ${query.isPlaceholderData ? 'opacity-60' : ''}`}>
            {query.data.items.map((request) => (
              <li key={request.id}>
                <RequestCard request={request} />
              </li>
            ))}
          </ul>
          {query.data.items.length < query.data.total ? (
            <button
              type="button"
              className="btn btn-secondary self-center"
              disabled={query.isFetching}
              onClick={() => setLimit((current) => Math.min(current + PAGE_SIZE, 50))}
            >
              {query.isFetching ? <Spinner /> : null}
              הצגת בקשות נוספות
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
