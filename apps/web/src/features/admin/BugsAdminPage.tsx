import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  BUG_STATUSES,
  BUG_STATUS_LABELS,
  type BugRegistryDto,
  type BugStatus,
  type InquiryVisibility,
} from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatDateTime, useDebounced } from '../../lib/format.ts';

const dateFormat = new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium', timeStyle: 'short' });

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="stone-card p-4">
      <p className="text-sm font-semibold text-ink-soft">{label}</p>
      <p className="font-display text-3xl font-extrabold tabular-nums">{value.toLocaleString('he-IL')}</p>
    </div>
  );
}

export function BugsAdminPage() {
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [status, setStatus] = useState<BugStatus | ''>('');
  const [visibility, setVisibility] = useState<InquiryVisibility | ''>('');
  const [authorId, setAuthorId] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ filter: scope });
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  if (visibility) params.set('visibility', visibility);
  if (authorId) params.set('authorId', authorId);

  const query = useQuery({
    queryKey: ['admin', 'bugs', scope, q, status, visibility, authorId],
    queryFn: () => api.get<BugRegistryDto>(`/api/bugs?${params.toString()}`),
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">מאגר תקלות</h1>
        <p className="mt-1 text-ink-soft">ניהול ומעקב אחר כל דיווחי התקלות, כולל דיווחים פרטיים.</p>
      </div>

      {query.isPending ? <Spinner label="טוען נתוני תקלות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}

      {query.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard label="כל התקלות" value={query.data.summary.total} />
          <SummaryCard label="פתוחות" value={query.data.summary.open} />
          <SummaryCard label="בטיפול" value={query.data.summary.inProgress} />
          <SummaryCard label="חשופות לכלל המשתמשים" value={query.data.summary.public} />
        </div>
      ) : null}

      <div className="stone-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="flex flex-col gap-1 font-semibold">
          חיפוש לפי כותרת
          <input
            type="search"
            className="field-input"
            placeholder="הקלדת כותרת תקלה"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          תצוגה
          <select className="field-input" value={scope} onChange={(event) => setScope(event.target.value as 'open' | 'all')}>
            <option value="open">תקלות פתוחות</option>
            <option value="all">כל התקלות</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          סטטוס
          <select
            className="field-input"
            value={status}
            onChange={(event) => {
              const next = event.target.value as BugStatus | '';
              setStatus(next);
              if (next === 'resolved' || next === 'closed') setScope('all');
            }}
          >
            <option value="">כל הסטטוסים</option>
            {BUG_STATUSES.map((value) => (
              <option key={value} value={value}>
                {BUG_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          חשיפה
          <select
            className="field-input"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as InquiryVisibility | '')}
          >
            <option value="">כל רמות החשיפה</option>
            <option value="public">חשופות לכלל המשתמשים</option>
            <option value="private">פרטיות</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          נפתחו על ידי
          <select className="field-input" value={authorId} onChange={(event) => setAuthorId(event.target.value)}>
            <option value="">כל המשתמשים</option>
            {query.data?.authors.map((author) => (
              <option key={author.id} value={author.id}>
                {author.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {query.data?.items.length === 0 ? <EmptyState title="לא נמצאו תקלות">אפשר לשנות את החיפוש או את הסינון.</EmptyState> : null}
      {query.data && query.data.items.length > 0 ? (
        <div className="stone-card overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-start">
            <thead>
              <tr className="border-b border-line bg-surface-2 text-sm text-ink-soft">
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">תקלה</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">נפתחה על ידי</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">תאריך פתיחה</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">סטטוס</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">חשיפה</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">עדכון אחרון</th>
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((bug) => (
                <tr key={bug.id} className="border-b border-line last:border-0">
                  <td className="max-w-72 px-4 py-3">
                    <Link to={`/inquiries/${bug.id}`} className="font-semibold text-primary hover:underline">
                      {bug.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{bug.authorName ?? 'לא זמין'}</td>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateTime(bug.openedAt)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{BUG_STATUS_LABELS[bug.status]}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {bug.visibility === 'public' ? (
                      <span className="rounded-full bg-leaf-soft px-2.5 py-1 text-sm font-semibold text-leaf">חשופה לכלל המשתמשים</span>
                    ) : (
                      <span className="rounded-full bg-violet-soft px-2.5 py-1 text-sm font-semibold text-violet">פרטית</span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{dateFormat.format(new Date(bug.updatedAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
