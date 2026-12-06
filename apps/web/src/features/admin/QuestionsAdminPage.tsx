import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { InquirySummaryDto } from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useDebounced } from '../../lib/format.ts';
import { InquiryCard } from '../inquiries/InquiriesPage.tsx';

type Scope = 'awaiting' | 'answered';
type TypeFilter = '' | 'question' | 'suggestion';

export const AWAITING_QUESTIONS_KEY = ['inquiries', 'admin', 'awaiting-count'] as const;

/** מספר השאלות וההצעות שמחכות לתשובה רשמית. משמש לתג בלשונית. */
export function useAwaitingQuestions() {
  return useQuery({
    queryKey: AWAITING_QUESTIONS_KEY,
    queryFn: () => api.get<InquirySummaryDto[]>('/api/inquiries?answer=awaiting&limit=50'),
    refetchInterval: 60_000,
  });
}

/** שאלות והצעות שמחכות לתשובה רשמית של צוות Flow, והפניות שכבר נענו. */
export function QuestionsAdminPage() {
  const [scope, setScope] = useState<Scope>('awaiting');
  const [type, setType] = useState<TypeFilter>('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({ answer: scope, limit: '50' });
  if (type) params.set('type', type);
  if (q) params.set('q', q);
  const query = useQuery({
    queryKey: ['inquiries', 'admin', scope, type, q],
    queryFn: () => api.get<InquirySummaryDto[]>(`/api/inquiries?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  // הוותיקות קודם: מי שמחכה הכי הרבה זמן נענה ראשון.
  const items = query.data ? (scope === 'awaiting' ? [...query.data].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : query.data) : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">שאלות והצעות</h1>
        <p className="mt-1 max-w-[65ch] text-ink-soft">
          שאלות על קוביות והצעות לשיפור שעוד אין להן תשובה רשמית של צוות Flow, מהוותיקה לחדשה. נכנסים לפנייה ומפרסמים תשובה רשמית, או מסמנים תגובה קיימת כתשובה הרשמית.
        </p>
      </div>

      <div className="stone-card grid gap-3 p-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 font-semibold">
          תצוגה
          <select className="field-input" value={scope} onChange={(event) => setScope(event.target.value as Scope)}>
            <option value="awaiting">ממתינות לתשובה</option>
            <option value="answered">עם תשובה רשמית</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          סוג
          <select className="field-input" value={type} onChange={(event) => setType(event.target.value as TypeFilter)}>
            <option value="">שאלות והצעות</option>
            <option value="question">שאלות על קוביות</option>
            <option value="suggestion">הצעות לשיפור</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          חיפוש
          <input type="search" className="field-input" placeholder="כותרת, תוכן או שם קובייה" maxLength={80} value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      </div>

      {query.isPending ? <Spinner label="טוען שאלות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && items.length === 0 ? (
        <EmptyState title={scope === 'awaiting' ? 'אין שאלות שמחכות לתשובה' : 'עוד אין פניות עם תשובה רשמית'} />
      ) : null}
      <ul className="flex flex-col gap-3">
        {items.map((inquiry) => (
          <li key={inquiry.id}>
            <InquiryCard inquiry={inquiry} />
          </li>
        ))}
      </ul>
    </div>
  );
}
