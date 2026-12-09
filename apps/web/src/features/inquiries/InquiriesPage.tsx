import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  INQUIRY_STATUS_LABELS,
  INQUIRY_TYPES,
  INQUIRY_TYPE_LABELS,
  type InquiryStatus,
  type InquirySummaryDto,
  type InquiryType,
} from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatRelative, useDebounced } from '../../lib/format.ts';
import { Avatar } from '../profile/Avatar.tsx';

const TYPE_STYLES: Record<InquiryType, string> = {
  question: 'bg-sky-soft text-sky',
  suggestion: 'bg-leaf-soft text-leaf',
  bug: 'bg-coral-soft text-coral',
};
const STATUS_STYLES: Record<InquiryStatus, string> = {
  open: 'bg-gold-soft text-gold',
  answered: 'bg-leaf-soft text-leaf',
  closed: 'bg-surface-2 text-ink-soft',
};

export function InquiryBadges({ inquiry }: { inquiry: InquirySummaryDto }) {
  return (
    <>
      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold ${TYPE_STYLES[inquiry.type]}`}>
        {INQUIRY_TYPE_LABELS[inquiry.type]}
      </span>
      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold ${STATUS_STYLES[inquiry.status]}`}>
        {INQUIRY_STATUS_LABELS[inquiry.status]}
      </span>
      {inquiry.visibility === 'private' ? (
        <span className="shrink-0 rounded-full bg-violet-soft px-2.5 py-0.5 text-sm font-semibold text-violet">פרטית</span>
      ) : null}
      {inquiry.bugVerified ? (
        <span className="shrink-0 rounded-full bg-leaf px-2.5 py-0.5 text-sm font-semibold text-white">תקלה מאושרת</span>
      ) : null}
      {inquiry.hasOfficialAnswer ? (
        <span className="shrink-0 rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary-strong">✓ יש תשובה רשמית</span>
      ) : null}
      {inquiry.isHot ? (
        <span className="shrink-0 rounded-full bg-coral px-2.5 py-0.5 text-sm font-semibold text-white">דיון חם</span>
      ) : null}
    </>
  );
}

export function InquiryCard({ inquiry, compact = false }: { inquiry: InquirySummaryDto; compact?: boolean }) {
  return (
    <article className={`flex items-start gap-3 ${compact ? '' : 'stone-card p-4'}`}>
      <div
        className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-surface-2 text-center leading-none shadow-[inset_0_0_0_1px_var(--line)]"
        title="תגובות"
      >
        <span>
          <span className="block font-display text-xl font-extrabold tabular-nums">{inquiry.commentCount}</span>
          <span className="text-xs font-semibold text-ink-soft">תגובות</span>
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="font-bold">
          <Link to={`/inquiries/${inquiry.id}`} className="rounded hover:text-primary hover:underline">
            {inquiry.title}
          </Link>
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <InquiryBadges inquiry={inquiry} />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 text-sm text-ink-soft">
          {inquiry.author ? (
            <span className="flex items-center gap-1.5">
              <Avatar avatarKey={inquiry.author.avatarKey} size={18} decorative />
              {inquiry.author.nickname}
            </span>
          ) : (
            <span>{inquiry.isMine ? 'פנייה שלי' : 'מדווח אנונימי'}</span>
          )}
          {inquiry.authorRealName ? <span>({inquiry.authorRealName})</span> : null}
          <span aria-hidden="true">·</span>
          {inquiry.cubeName ? (
            <>
              {inquiry.cubeId !== null ? (
                <Link to={`/cubes/${inquiry.cubeId}`} className="hover:underline">
                  קובייה: {inquiry.cubeName}
                </Link>
              ) : (
                <span>קובייה: {inquiry.cubeName}</span>
              )}
              <span aria-hidden="true">·</span>
            </>
          ) : null}
          <span>פעילות אחרונה {formatRelative(inquiry.lastActivityAt)}</span>
        </div>
      </div>
    </article>
  );
}

const NEW_ACTIONS: { type: InquiryType; label: string }[] = [
  { type: 'question', label: 'שאלה על קובייה' },
  { type: 'suggestion', label: 'הצעה לשיפור' },
  { type: 'bug', label: 'דיווח על תקלה' },
];

/** רשימת הפניות: שאלות, הצעות ודיווחי תקלות, ומעליה "הכי מדוברים השבוע". */
export function InquiriesPage() {
  const [type, setType] = useState<InquiryType | ''>('');
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({ limit: '50' });
  if (type) params.set('type', type);
  if (mine) params.set('mine', '1');
  if (q) params.set('q', q);
  const list = useQuery({
    queryKey: ['inquiries', 'list', type, mine, q],
    queryFn: () => api.get<InquirySummaryDto[]>(`/api/inquiries?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  const hot = useQuery({ queryKey: ['inquiries', 'hot'], queryFn: () => api.get<InquirySummaryDto[]>('/api/inquiries/hot') });
  const hasFilters = Boolean(type || mine || q);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">פניות</h1>
          <p className="mt-1 max-w-[60ch] text-ink-soft">
            שאלות על קוביות, הצעות לשיפור ודיווחי תקלות. שאלות והצעות פתוחות לכולם. דיווח על תקלה נשלח לצוות Flow
            ולבעלי הקובייה.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {NEW_ACTIONS.map((action) => (
            <Link key={action.type} to={`/inquiries/new?type=${action.type}`} className="btn btn-secondary btn-sm">
              {action.label}
            </Link>
          ))}
        </div>
      </div>

      {hot.data && hot.data.length > 0 ? (
        <section className="stone-card flex flex-col gap-3 p-5" aria-labelledby="hot-title">
          <h2 id="hot-title" className="text-xl font-bold">
            הכי מדוברים השבוע
          </h2>
          <ul className="flex flex-col gap-4">
            {hot.data.map((inquiry) => (
              <li key={inquiry.id}>
                <InquiryCard inquiry={inquiry} compact />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="stone-card flex flex-wrap items-center gap-3 p-3">
        <label className="sr-only" htmlFor="inquiry-type">
          סוג פנייה
        </label>
        <select id="inquiry-type" className="field-input w-auto" value={type} onChange={(event) => setType(event.target.value as InquiryType | '')}>
          <option value="">כל הסוגים</option>
          {INQUIRY_TYPES.map((option) => (
            <option key={option} value={option}>
              {INQUIRY_TYPE_LABELS[option]}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="inquiry-search">
          חיפוש פנייה
        </label>
        <input
          id="inquiry-search"
          type="search"
          className="field-input min-w-40 flex-1"
          placeholder="חיפוש לפי כותרת, תוכן או שם קובייה"
          maxLength={80}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-(--primary)" checked={mine} onChange={(event) => setMine(event.target.checked)} />
          רק הפניות שלי
        </label>
      </div>

      {list.isPending ? <Spinner label="טוען פניות" /> : null}
      {list.isError ? <Banner tone="error">{list.error.message}</Banner> : null}
      {list.data && list.data.length === 0 ? (
        hasFilters ? (
          <EmptyState title="לא נמצאו פניות מתאימות">נסו לשנות את החיפוש או את הסינון.</EmptyState>
        ) : (
          <EmptyState title="עדיין אין פניות">יש שאלה על קובייה, או רעיון לשיפור? כאן המקום.</EmptyState>
        )
      ) : null}
      {list.data && list.data.length > 0 ? (
        <ul className={`flex flex-col gap-3 ${list.isPlaceholderData ? 'opacity-60' : ''}`}>
          {list.data.map((inquiry) => (
            <li key={inquiry.id}>
              <InquiryCard inquiry={inquiry} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
