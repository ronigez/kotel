import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { UPDATE_TYPES, UPDATE_TYPE_LABELS, type UpdateDto, type UpdateIcon, type UpdateListDto, type UpdateType } from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatDateTime, useDebounced } from '../../lib/format.ts';
import { useCubes } from '../cubes/queries.ts';

/** האייקונים של העדכונים, מצוירים כאן. */
const ICON_PATHS: Record<UpdateIcon, string> = {
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  rocket: 'M12 3c3 2 5 5.5 5 9l-2 3H9l-2-3c0-3.5 2-7 5-9zM9 15l-2 4 3-1M15 15l2 4-3-1M12 9.5h.01',
  wrench: 'M14.5 6.5a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.5-8.5a4 4 0 0 0-2-2z',
  megaphone: 'M4 10v4h3l8 4V6l-8 4zm15-1.5a4 4 0 0 1 0 7M7 14l1.5 5H11',
  star: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  sparkles: 'M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6zM18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z',
  gift: 'M4 11h16v9H4zm-1-4h18v4H3zm9 0v13M12 7c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z',
};

const TYPE_STYLES: Record<UpdateType, string> = {
  new_cube: 'bg-gold-soft text-gold',
  cube_upgrade: 'bg-sky-soft text-sky',
  system_change: 'bg-violet-soft text-violet',
  general: 'bg-surface-2 text-ink-soft',
  important: 'bg-coral-soft text-coral',
  capability: 'bg-gold-soft text-gold',
  behavior_change: 'bg-violet-soft text-violet',
  fix: 'bg-leaf-soft text-leaf',
  output_change: 'bg-sky-soft text-sky',
  source_change: 'bg-sky-soft text-sky',
  user_info: 'bg-surface-2 text-ink-soft',
};

export function UpdateIconBadge({ iconKey, type, size = 44 }: { iconKey: UpdateIcon; type: UpdateType; size?: number }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-lg ${TYPE_STYLES[type]}`} style={{ width: size, height: size }}>
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICON_PATHS[iconKey]} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function UpdateCard({ update, compact = false, bare = false }: { update: UpdateDto; compact?: boolean; bare?: boolean }) {
  return (
    <article className={`flex items-start gap-3 ${compact || bare ? '' : 'stone-card p-5'}`}>
      <UpdateIconBadge iconKey={update.iconKey} type={update.type} size={compact ? 40 : 48} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className={`font-bold ${compact ? '' : 'text-lg'}`}>{update.title}</h3>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold ${TYPE_STYLES[update.type]}`}>
            {UPDATE_TYPE_LABELS[update.type]}
          </span>
          {update.isNew ? <span className="shrink-0 rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold text-white">חדש</span> : null}
          {update.isImportant ? <span className="shrink-0 rounded-full bg-coral px-2.5 py-0.5 text-sm font-semibold text-white">חשוב</span> : null}
          {update.isPinned ? (
            <span className="shrink-0 rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary-strong">נעוץ</span>
          ) : null}
          {update.isPublished ? null : (
            <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-0.5 text-sm font-semibold text-ink-soft">לא מפורסם</span>
          )}
        </div>
        <p className={`max-w-[70ch] whitespace-pre-wrap break-words ${compact ? 'line-clamp-2 text-ink-soft' : ''}`}>{update.body}</p>
        {!compact && update.imageUrl ? (
          <img src={update.imageUrl} alt={`תמונה לעדכון: ${update.title}`} loading="lazy" className="my-1 max-h-96 max-w-full self-start rounded-lg border border-line" />
        ) : null}
        {!compact && update.linkUrl ? (
          <a href={update.linkUrl} target="_blank" rel="noopener noreferrer" className="self-start font-semibold text-primary hover:underline">
            לפרטים נוספים (נפתח בחלון חדש)
          </a>
        ) : null}
        <p className="text-sm text-ink-soft">
          {update.cubeId !== null ? (
            <>
              <Link to={`/cubes/${update.cubeId}`} className="font-semibold text-primary hover:underline">
                קובייה: {update.cubeName}
              </Link>
              {' · '}
            </>
          ) : update.cubeName ? (
            `קובייה: ${update.cubeName} · `
          ) : null}
          {update.author ? `${update.author.nickname} · ` : ''}
          {formatDateTime(update.publishedAt ?? update.createdAt)}
          {update.cubeId !== null && update.publishedAt !== null && Date.parse(update.updatedAt) - Date.parse(update.publishedAt) > 60_000
            ? ` · נערך ${formatDateTime(update.updatedAt)}`
            : ''}
        </p>
      </div>
    </article>
  );
}

export function useUpdates(params: URLSearchParams, enabled = true) {
  return useQuery({
    queryKey: ['updates', params.toString()],
    queryFn: () => api.get<UpdateListDto>(`/api/updates?${params.toString()}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** "מה חדש?": העדכונים מצוות Flow ומבעלי הקוביות, עם היסטוריה שאפשר לחפש ולסנן. */
export function UpdatesPage() {
  const [type, setType] = useState<UpdateType | ''>('');
  const [search, setSearch] = useState('');
  const [cubeId, setCubeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = useDebounced(search.trim());

  const params = new URLSearchParams({ limit: '50' });
  if (type) params.set('type', type);
  if (cubeId) params.set('cubeId', cubeId);
  if (q) params.set('q', q);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const query = useUpdates(params);
  const hasFilters = Boolean(type || cubeId || q || from || to);
  const cubes = useCubes();
  const queryClient = useQueryClient();

  // העדכונים נחשבים כנקראו ביציאה מהעמוד, כדי שהסימון "חדש" יישאר כל עוד קוראים.
  useEffect(
    () => () => {
      api
        .post<void>('/api/updates/seen')
        .then(() => queryClient.invalidateQueries({ queryKey: ['updates'] }))
        .catch(() => undefined);
    },
    [queryClient],
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">מה חדש?</h1>
        <p className="mt-1 max-w-[60ch] text-ink-soft">קוביות חדשות, שדרוגים, שינויים והודעות מצוות Flow ומבעלי הקוביות. כל העדכונים נשמרים כאן.</p>
      </div>

      <div className="stone-card flex flex-wrap items-end gap-3 p-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="update-type" className="text-sm font-semibold">
            סוג
          </label>
          <select id="update-type" className="field-input w-auto" value={type} onChange={(event) => setType(event.target.value as UpdateType | '')}>
            <option value="">כל הסוגים</option>
            {UPDATE_TYPES.map((option) => (
              <option key={option} value={option}>
                {UPDATE_TYPE_LABELS[option]}
              </option>
            ))}
          </select>
        </div>
        {cubes.data && cubes.data.length > 0 ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="update-cube" className="text-sm font-semibold">
              קובייה
            </label>
            <select id="update-cube" className="field-input w-auto" value={cubeId} onChange={(event) => setCubeId(event.target.value)}>
              <option value="">כל הקוביות</option>
              {cubes.data.map((cube) => (
                <option key={cube.id} value={cube.id}>
                  {cube.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex min-w-40 flex-1 flex-col gap-1">
          <label htmlFor="update-search" className="text-sm font-semibold">
            חיפוש
          </label>
          <input id="update-search" type="search" className="field-input" placeholder="כותרת או שם קובייה" maxLength={80} value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="update-from" className="text-sm font-semibold">
            מתאריך
          </label>
          <input id="update-from" type="date" className="field-input" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="update-to" className="text-sm font-semibold">
            עד תאריך
          </label>
          <input id="update-to" type="date" className="field-input" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </div>
      </div>

      {query.isPending ? <Spinner label="טוען עדכונים" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && query.data.items.length === 0 ? (
        hasFilters ? (
          <EmptyState title="לא נמצאו עדכונים מתאימים">נסו לשנות את החיפוש או את התאריכים.</EmptyState>
        ) : (
          <EmptyState title="עדיין אין עדכונים">כאן יופיעו קוביות חדשות, שדרוגים והודעות מצוות Flow.</EmptyState>
        )
      ) : null}
      {query.data && query.data.items.length > 0 ? (
        <ul className={`flex flex-col gap-3 ${query.isPlaceholderData ? 'opacity-60' : ''}`}>
          {query.data.items.map((update) => (
            <li key={update.id}>
              <UpdateCard update={update} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
