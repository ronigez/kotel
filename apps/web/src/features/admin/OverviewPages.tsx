import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  HOME_SECTIONS,
  HOME_SECTION_LABELS,
  INQUIRY_TYPE_LABELS,
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  type ActivityItemDto,
  type AdminUserDto,
  type HomeSettingsDto,
  type InquiryType,
  type ReportDto,
  type StatsDto,
} from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Field, Spinner } from '../../components/ui.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDateTime, formatRelative, useDebounced } from '../../lib/format.ts';
import { useMe } from '../auth/session.tsx';
import { Avatar } from '../profile/Avatar.tsx';
import { REPORTS_KEY } from './AdminLayout.tsx';

/* ------------------------------ נתונים ------------------------------ */

function StatTile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="stone-card p-4">
      <p className="text-sm font-semibold text-ink-soft">{label}</p>
      <p className="font-display text-3xl font-extrabold tabular-nums">{value.toLocaleString('he-IL')}</p>
      {hint ? <p className="text-sm text-ink-soft">{hint}</p> : null}
    </div>
  );
}

const SERIES = [
  { key: 'requests', label: 'בקשות לקוביות' },
  { key: 'inquiries', label: 'פניות' },
  { key: 'comments', label: 'תגובות' },
] as const;
type SeriesKey = (typeof SERIES)[number]['key'];

const dayLabel = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' });

const CHART = { width: 320, height: 96, gap: 2, axis: 18 };

/**
 * גרף עמודות קטן למדד אחד. שלושת המדדים מוצגים כשלושה גרפים נפרדים ולא כגרף
 * אחד צבעוני, כך שהכותרת מזהה כל מדד והקריאה לא תלויה בהבחנה בין צבעים.
 */
function MiniBars({ daily, series, label }: { daily: StatsDto['daily']; series: SeriesKey; label: string }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const values = daily.map((day) => day[series]);
  const total = values.reduce((sum, value) => sum + value, 0);
  const max = Math.max(1, ...values);
  const slot = CHART.width / daily.length;
  const barWidth = slot - CHART.gap;
  const active = hovered === null ? null : daily[hovered];

  return (
    <figure className="flex min-w-0 flex-col gap-1">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="font-display font-semibold">{label}</span>
        <span className="text-sm text-ink-soft tabular-nums" aria-live="polite">
          {active ? `${dayLabel.format(new Date(active.date))}: ${active[series]}` : `סה״כ ${total}`}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${CHART.width} ${CHART.height + CHART.axis}`}
        role="img"
        aria-label={`${label} לפי יום בשבועיים האחרונים, סה״כ ${total}. הנתונים מופיעים גם בטבלה שמתחת.`}
        // בתוך הגרף הכיוון הוא משמאל לימין. בלי זה, עיגון הטקסט מתהפך בעמוד בעברית והתוויות יוצאות מהמסגרת.
        direction="ltr"
        onPointerLeave={() => setHovered(null)}
      >
        <line x1="0" x2={CHART.width} y1={CHART.height + 0.5} y2={CHART.height + 0.5} stroke="var(--line-strong)" />
        <line x1="0" x2={CHART.width} y1="0.5" y2="0.5" stroke="var(--line)" strokeDasharray="3 3" />
        <text x={CHART.width} y="11" fontSize="10" fill="var(--ink-soft)" textAnchor="end">
          {max}
        </text>
        {daily.map((day, index) => {
          // הזמן מתקדם משמאל לימין, כמקובל בגרפים, גם בממשק בעברית.
          const x = index * slot + CHART.gap / 2;
          const barHeight = Math.max((day[series] / max) * (CHART.height - 14), day[series] > 0 ? 3 : 0);
          const radius = Math.min(3, barHeight);
          const top = CHART.height - barHeight;
          return (
            <g key={day.date} onPointerEnter={() => setHovered(index)}>
              {/* אזור המגע רחב מהעמודה עצמה, כדי שקל יהיה לעמוד עליה. */}
              <rect x={index * slot} y="0" width={slot} height={CHART.height} fill="transparent" />
              {barHeight > 0 ? (
                <path
                  d={`M${x},${CHART.height} V${top + radius} Q${x},${top} ${x + radius},${top} H${x + barWidth - radius} Q${x + barWidth},${top} ${x + barWidth},${top + radius} V${CHART.height} Z`}
                  fill="var(--primary)"
                  opacity={hovered === null || hovered === index ? 1 : 0.45}
                />
              ) : null}
            </g>
          );
        })}
        {[0, daily.length - 1].map((index) => (
          <text
            key={index}
            x={index === 0 ? 0 : CHART.width}
            y={CHART.height + 13}
            fontSize="10"
            fill="var(--ink-soft)"
            textAnchor={index === 0 ? 'start' : 'end'}
          >
            {dayLabel.format(new Date(daily[index]!.date))}
          </text>
        ))}
      </svg>
    </figure>
  );
}

function ActivityChart({ daily }: { daily: StatsDto['daily'] }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-6 md:grid-cols-3">
        {SERIES.map((series) => (
          <MiniBars key={series.key} daily={daily} series={series.key} label={series.label} />
        ))}
      </div>
      <details>
        <summary className="cursor-pointer font-semibold text-primary">הצגת הנתונים כטבלה</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[360px] text-start tabular-nums">
            <thead>
              <tr className="border-b border-line text-sm text-ink-soft">
                <th scope="col" className="py-1.5 text-start">
                  תאריך
                </th>
                {SERIES.map((series) => (
                  <th key={series.key} scope="col" className="py-1.5 text-start">
                    {series.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {daily.map((day) => (
                <tr key={day.date} className="border-b border-line last:border-0">
                  <td className="py-1.5">{dayLabel.format(new Date(day.date))}</td>
                  <td>{day.requests}</td>
                  <td>{day.inquiries}</td>
                  <td>{day.comments}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function StatsPage() {
  const query = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api.get<StatsDto>('/api/admin/stats') });
  if (query.isPending) return <Spinner label="טוען נתונים" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  const stats = query.data;
  const handled = stats.requests.total - (stats.requests.byStatus.new ?? 0);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold">נתונים</h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="משתמשים" value={stats.users.total} hint={`${stats.users.activeThisWeek} התחברו השבוע`} />
        <StatTile label="בקשות לקוביות" value={stats.requests.total} hint={`${stats.requests.votes} הצבעות`} />
        <StatTile label="פניות" value={stats.inquiries.total} hint={`${stats.inquiries.open} פתוחות`} />
        <StatTile label="תגובות" value={stats.comments.total} hint={`${stats.comments.thisWeek} השבוע`} />
      </div>

      {stats.reports.open > 0 ? (
        <Banner tone="warning">
          {stats.reports.open === 1 ? 'יש דיווח אחד על תוכן שמחכה לטיפול.' : `יש ${stats.reports.open} דיווחים על תוכן שמחכים לטיפול.`}{' '}
          <Link to="/admin/reports" className="underline">
            לתור הדיווחים
          </Link>
        </Banner>
      ) : null}

      <section className="stone-card flex flex-col gap-4 p-5" aria-labelledby="chart-title">
        <h2 id="chart-title" className="text-xl font-bold">
          פעילות בשבועיים האחרונים
        </h2>
        <ActivityChart daily={stats.daily} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="stone-card flex flex-col gap-3 p-5" aria-labelledby="progress-title">
          <h2 id="progress-title" className="text-xl font-bold">
            התקדמות בטיפול בבקשות
          </h2>
          <p className="text-ink-soft">
            {handled} מתוך {stats.requests.total} בקשות כבר עברו את הסטטוס "חדשה".
          </p>
          <ul className="flex flex-col gap-2">
            {REQUEST_STATUSES.map((status) => {
              const value = stats.requests.byStatus[status] ?? 0;
              const percent = stats.requests.total > 0 ? (value / stats.requests.total) * 100 : 0;
              return (
                <li key={status} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-2">
                  <span className="text-sm font-semibold">{REQUEST_STATUS_LABELS[status]}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-surface-2">
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
                  </span>
                  <span className="text-end font-semibold tabular-nums">{value}</span>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-ink-soft">
            פניות לפי סוג:{' '}
            {(Object.keys(INQUIRY_TYPE_LABELS) as InquiryType[]).map((type) => `${INQUIRY_TYPE_LABELS[type]} ${stats.inquiries.byType[type] ?? 0}`).join(' · ')}
          </p>
        </section>

        <section className="stone-card flex flex-col gap-3 p-5" aria-labelledby="top-title">
          <h2 id="top-title" className="text-xl font-bold">
            הבקשות הפופולריות
          </h2>
          {stats.topRequests.length === 0 ? (
            <p className="text-ink-soft">עדיין אין בקשות.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {stats.topRequests.map((request) => (
                <li key={request.id} className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-gold-soft font-display font-bold tabular-nums text-gold">{request.voteCount}</span>
                  <Link to={`/requests/${request.id}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">
                    {request.title}
                  </Link>
                  <span className="shrink-0 text-sm text-ink-soft">{REQUEST_STATUS_LABELS[request.status as keyof typeof REQUEST_STATUS_LABELS]}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

/* ------------------------------ דיווחים ------------------------------ */

const TARGET_LABELS: Record<ReportDto['targetType'], string> = { request: 'בקשה', inquiry: 'פנייה', comment: 'תגובה' };

export function ReportsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: REPORTS_KEY, queryFn: () => api.get<ReportDto[]>('/api/admin/reports') });
  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'dismiss' | 'remove' }) => api.post<void>(`/api/admin/reports/${id}/resolve`, { action }),
    onSuccess: (_result, variables) => {
      toast.success(variables.action === 'remove' ? 'התוכן הוסר' : 'הדיווח נדחה');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (error) => toast.error(error.message),
  });

  // כמה משתמשים יכולים לדווח על אותו תוכן. מוצג פריט אחד לכל תוכן, עם כל הסיבות שנכתבו.
  const grouped = new Map<string, { first: ReportDto; reasons: string[]; reporters: string[] }>();
  for (const report of query.data ?? []) {
    const key = `${report.targetType}:${report.targetId}`;
    const group = grouped.get(key) ?? { first: report, reasons: [], reporters: [] };
    if (report.reason) group.reasons.push(report.reason);
    group.reporters.push(report.reporterRealName);
    grouped.set(key, group);
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold">דיווחים על תוכן</h1>
      {query.isPending ? <Spinner label="טוען דיווחים" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && grouped.size === 0 ? <EmptyState title="אין דיווחים פתוחים">כשמשתמש ילחץ על "דווח", הדיווח יופיע כאן.</EmptyState> : null}
      <ul className="flex flex-col gap-3">
        {[...grouped.values()].map(({ first, reasons, reporters }) => (
          <li key={`${first.targetType}:${first.targetId}`} className="stone-card flex flex-col gap-3 p-5">
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
              <span className="rounded-full bg-coral-soft px-2.5 py-0.5 font-semibold text-coral">{TARGET_LABELS[first.targetType]}</span>
              <span>{reporters.length === 1 ? 'דיווח אחד' : `${reporters.length} דיווחים`}</span>
              <span aria-hidden="true">·</span>
              <span>דווח על ידי {reporters.join(', ')}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={first.createdAt}>{formatRelative(first.createdAt)}</time>
            </div>
            <blockquote className="rounded-lg bg-surface-2 p-3 whitespace-pre-wrap break-words">{first.excerpt}</blockquote>
            {first.contentAuthorRealName ? <p className="text-sm text-ink-soft">נכתב על ידי {first.contentAuthorRealName}</p> : null}
            {reasons.length > 0 ? (
              <p>
                <span className="font-semibold">סיבת הדיווח:</span> {reasons.join(' · ')}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm bg-coral text-white" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: first.id, action: 'remove' })}>
                הסרת התוכן
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: first.id, action: 'dismiss' })}>
                התוכן תקין
              </button>
              {first.link ? (
                <Link to={first.link} className="btn btn-ghost btn-sm">
                  צפייה בהקשר
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------ משתמשים ------------------------------ */

function PointsAdjustForm({ user, onDone }: { user: AdminUserDto; onDone: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const adjust = useMutation({
    mutationFn: () => api.post<void>(`/api/admin/users/${user.id}/points`, { delta: Number(delta), reason }),
    onSuccess: () => {
      toast.success('הניקוד תוקן, והמשתמש קיבל התראה');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      onDone();
    },
  });
  const fields = adjust.error instanceof ApiError ? adjust.error.fields : undefined;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    adjust.mutate();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg bg-surface-2 p-4">
      <p className="font-display font-semibold">תיקון ניקוד ל{user.realName}</p>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <Field id={`delta-${user.id}`} label="נקודות" hint="מספר שלילי מוריד." error={fields?.delta}>
          <input id={`delta-${user.id}`} className="field-input" dir="ltr" inputMode="numeric" value={delta} onChange={(event) => setDelta(event.target.value.replace(/[^\d-]/g, ''))} />
        </Field>
        <Field id={`reason-${user.id}`} label="סיבה" hint="הסיבה נרשמת ביומן ומוצגת למשתמש." error={fields?.reason}>
          <input id={`reason-${user.id}`} className="field-input" maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </div>
      {adjust.error && !fields ? <Banner tone="error">{adjust.error.message}</Banner> : null}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={adjust.isPending || delta === '' || delta === '-'}>
          תיקון
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          ביטול
        </button>
      </div>
    </form>
  );
}

export function UsersPage() {
  const me = useMe();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const q = useDebounced(search.trim());
  const query = useQuery({
    queryKey: ['admin', 'users', q],
    queryFn: () => api.get<AdminUserDto[]>(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });
  const update = useMutation({
    mutationFn: ({ id, change }: { id: string; change: Record<string, boolean | string> }) => api.patch<void>(`/api/admin/users/${id}`, change),
    onSuccess: () => {
      toast.success('המשתמש עודכן');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">משתמשים</h1>
        <p className="mt-1 max-w-[65ch] text-ink-soft">אפשר למנות כל משתמש שהתחבר למערכת למנהל, ולהסיר הרשאת ניהול. מנהל שמונה כאן נשאר מנהל גם אם אינו בקבוצה ב-Keycloak. משתמש בקבוצת המנהלים שטרם שונה ידנית ימונה למנהל בהתחברות.</p>
      </div>
      <div>
        <label htmlFor="user-search" className="sr-only">
          חיפוש משתמש
        </label>
        <input id="user-search" type="search" className="field-input max-w-md" placeholder="חיפוש לפי שם, כינוי או דוא״ל" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>

      {query.isPending ? <Spinner label="טוען משתמשים" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && query.data.length === 0 ? <EmptyState title="לא נמצאו משתמשים" /> : null}
      <ul className="flex flex-col gap-3">
        {query.data?.map((user) => (
          <li key={user.id} className={`stone-card flex flex-col gap-3 p-4 ${user.isActive ? '' : 'opacity-70'}`}>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar avatarKey={user.avatarKey} size={44} decorative />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-display font-semibold">
                  {user.realName}
                  {user.role === 'admin' ? <span className="rounded-full bg-violet-soft px-2 py-0.5 text-xs text-violet">מנהל</span> : null}
                  {user.isActive ? null : <span className="rounded-full bg-coral-soft px-2 py-0.5 text-xs text-coral">מושבת</span>}
                  {user.excludedFromLeaderboard ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-soft">מוחרג מהמובילים</span> : null}
                </p>
                <p className="text-sm text-ink-soft">
                  כינוי: {user.nickname ?? 'עוד לא נבחר'} · {user.rankName} · <span className="tabular-nums">{user.points}</span> נקודות ·{' '}
                  <span className="tabular-nums">{user.requestCount}</span> בקשות · <span className="tabular-nums">{user.commentCount}</span> תגובות
                </p>
                <p className="text-sm text-ink-soft">{user.lastLoginAt ? `התחברות אחרונה ${formatDateTime(user.lastLoginAt)}` : 'עוד לא התחבר'}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdjusting(adjusting === user.id ? null : user.id)}>
                תיקון ניקוד
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={update.isPending}
                onClick={() => update.mutate({ id: user.id, change: { excludedFromLeaderboard: !user.excludedFromLeaderboard } })}
              >
                {user.excludedFromLeaderboard ? 'החזרה לטבלת המובילים' : 'החרגה מטבלת המובילים'}
              </button>
              {user.nickname ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={update.isPending} onClick={() => update.mutate({ id: user.id, change: { resetNickname: true } })}>
                  איפוס כינוי
                </button>
              ) : null}
              {user.id === me.id ? null : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={update.isPending}
                  onClick={() => {
                    const making = user.role !== 'admin';
                    const text = making ? `למנות את ${user.realName} למנהל? תהיה לו גישה מלאה לאזור הניהול.` : `להסיר את ${user.realName} מניהול?`;
                    if (window.confirm(text)) update.mutate({ id: user.id, change: { role: making ? 'admin' : 'user' } });
                  }}
                >
                  {user.role === 'admin' ? 'הסרה מניהול' : 'מינוי למנהל'}
                </button>
              )}
              {user.id === me.id ? null : (
                <button
                  type="button"
                  className={`btn btn-sm ${user.isActive ? 'btn-ghost text-coral' : 'btn-secondary'}`}
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: user.id, change: { isActive: !user.isActive } })}
                >
                  {user.isActive ? 'השבתת החשבון' : 'הפעלת החשבון'}
                </button>
              )}
            </div>
            {adjusting === user.id ? <PointsAdjustForm user={user} onDone={() => setAdjusting(null)} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------ עמוד הבית ------------------------------ */

export const HOME_KEY = ['home'] as const;
export interface HomeData {
  sections: HomeSettingsDto;
  activity: ActivityItemDto[];
}

export function HomeSettingsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: HOME_KEY, queryFn: () => api.get<HomeData>('/api/home') });
  const save = useMutation({
    mutationFn: (sections: HomeSettingsDto) => api.put<void>('/api/admin/home-settings', sections),
    onSuccess: () => {
      toast.success('עמוד הבית עודכן');
      void queryClient.invalidateQueries({ queryKey: HOME_KEY });
    },
    onError: (error) => toast.error(error.message),
  });

  if (query.isPending) return <Spinner label="טוען הגדרות" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  const sections = query.data.sections;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">עמוד הבית</h1>
        <p className="mt-1 max-w-[65ch] text-ink-soft">
          בוחרים אילו אזורים מוצגים לכל המשתמשים. הכרטיס האישי והפעולות המהירות מוצגים תמיד. עדכונים נעוצים והודעות חשובות
          מנוהלים בלשונית "עדכונים".
        </p>
      </div>
      <ul className="stone-card divide-y divide-line">
        {HOME_SECTIONS.map((section) => (
          <li key={section} className="flex items-center justify-between gap-4 p-4">
            <label htmlFor={`section-${section}`} className="font-display font-semibold">
              {HOME_SECTION_LABELS[section]}
            </label>
            <input
              id={`section-${section}`}
              type="checkbox"
              className="h-6 w-6 accent-(--primary)"
              checked={sections[section]}
              disabled={save.isPending}
              onChange={(event) => save.mutate({ ...sections, [section]: event.target.checked })}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
