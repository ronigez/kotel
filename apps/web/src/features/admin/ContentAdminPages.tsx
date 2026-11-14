import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  CHALLENGE_METRICS,
  CHALLENGE_METRIC_LABELS,
  UPDATE_ICONS,
  UPDATE_ICON_LABELS,
  UPDATE_TYPES,
  UPDATE_TYPE_LABELS,
  type AchievementDto,
  type ChallengeDto,
  type ChallengeMetric,
  type PointRuleDto,
  type Rank,
  type UpdateDto,
  type UpdateIcon,
  type UpdateType,
} from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Field, Spinner } from '../../components/ui.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { UpdateCard, UpdateIconBadge, useUpdates } from '../updates/UpdatesPage.tsx';

/* ------------------------------ עדכונים ------------------------------ */

interface UpdateForm {
  type: UpdateType;
  title: string;
  body: string;
  cubeName: string;
  iconKey: UpdateIcon;
  isPinned: boolean;
  isPublished: boolean;
}

const EMPTY_UPDATE: UpdateForm = { type: 'new_cube', title: '', body: '', cubeName: '', iconKey: 'cube', isPinned: false, isPublished: true };

function UpdateEditor({ existing, onDone }: { existing: UpdateDto | null; onDone: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<UpdateForm>(
    existing
      ? { type: existing.type, title: existing.title, body: existing.body, cubeName: existing.cubeName, iconKey: existing.iconKey, isPinned: existing.isPinned, isPublished: existing.isPublished }
      : EMPTY_UPDATE,
  );
  const save = useMutation({
    mutationFn: () => (existing ? api.put<UpdateDto>(`/api/admin/updates/${existing.id}`, form) : api.post<UpdateDto>('/api/admin/updates', form)),
    onSuccess: () => {
      toast.success(form.isPublished ? 'העדכון פורסם' : 'העדכון נשמר ולא מפורסם');
      void queryClient.invalidateQueries({ queryKey: ['updates'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      onDone();
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : undefined;
  const set = <K extends keyof UpdateForm>(key: K, value: UpdateForm[K]): void => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="stone-card flex flex-col gap-5 border-violet/40 p-5">
      <h2 className="text-xl font-bold">{existing ? 'עריכת עדכון' : 'עדכון חדש'}</h2>
      {save.error && !fields ? <Banner tone="error">{save.error.message}</Banner> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="update-form-type" label="סוג העדכון" hint={form.type === 'important' ? 'הודעה חשובה שולחת התראה אישית לכל המשתמשים בפרסום.' : undefined}>
          <select id="update-form-type" className="field-input" value={form.type} onChange={(event) => set('type', event.target.value as UpdateType)}>
            {UPDATE_TYPES.map((type) => (
              <option key={type} value={type}>
                {UPDATE_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="update-form-cube" label="שם הקובייה" hint="רשות. מאפשר לחפש את העדכון בארכיון לפי קובייה.">
          <input id="update-form-cube" className="field-input" maxLength={80} value={form.cubeName} onChange={(event) => set('cubeName', event.target.value)} />
        </Field>
      </div>
      <Field id="update-form-title" label="כותרת" error={fields?.title}>
        <input id="update-form-title" className="field-input" maxLength={120} value={form.title} onChange={(event) => set('title', event.target.value)} />
      </Field>
      <Field id="update-form-body" label="תוכן" error={fields?.body}>
        <textarea id="update-form-body" className="field-input" rows={5} maxLength={5000} value={form.body} onChange={(event) => set('body', event.target.value)} />
      </Field>
      <fieldset>
        <legend className="mb-2 font-display font-semibold">אייקון</legend>
        <div className="flex flex-wrap gap-2">
          {UPDATE_ICONS.map((icon) => (
            <label
              key={icon}
              className={`cursor-pointer rounded-lg border-2 p-1.5 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-(--focus) ${
                form.iconKey === icon ? 'border-primary bg-primary-soft' : 'border-transparent hover:bg-surface-2'
              }`}
            >
              <input type="radio" name="iconKey" className="sr-only" checked={form.iconKey === icon} aria-label={UPDATE_ICON_LABELS[icon]} onChange={() => set('iconKey', icon)} />
              <UpdateIconBadge iconKey={icon} type={form.type} size={40} />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-(--primary)" checked={form.isPublished} onChange={(event) => set('isPublished', event.target.checked)} />
          מפורסם
        </label>
        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-(--primary)" checked={form.isPinned} onChange={(event) => set('isPinned', event.target.checked)} />
          נעוץ בראש העמוד
        </label>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? <Spinner /> : null}
          שמירה
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDone}>
          ביטול
        </button>
      </div>
    </form>
  );
}

export function UpdatesAdminPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<UpdateDto | 'new' | null>(null);
  const query = useUpdates(new URLSearchParams({ limit: '50', includeDrafts: '1' }));
  const remove = useMutation({
    mutationFn: (id: number) => api.delete<void>(`/api/admin/updates/${id}`),
    onSuccess: () => {
      toast.success('העדכון נמחק');
      void queryClient.invalidateQueries({ queryKey: ['updates'] });
    },
    onError: (error) => toast.error(error.message),
  });
  const quick = useMutation({
    mutationFn: ({ update, change }: { update: UpdateDto; change: Partial<UpdateDto> }) => api.put<UpdateDto>(`/api/admin/updates/${update.id}`, { ...update, ...change }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['updates'] }),
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">עדכונים</h1>
        {editing === null ? (
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            עדכון חדש
          </button>
        ) : null}
      </div>
      {editing !== null ? <UpdateEditor key={editing === 'new' ? 'new' : editing.id} existing={editing === 'new' ? null : editing} onDone={() => setEditing(null)} /> : null}

      {query.isPending ? <Spinner label="טוען עדכונים" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && query.data.items.length === 0 ? <EmptyState title="עדיין אין עדכונים">העדכון הראשון יופיע לכל המשתמשים בעמוד הבית.</EmptyState> : null}
      <ul className="flex flex-col gap-3">
        {query.data?.items.map((update) => (
          <li key={update.id} className="stone-card flex flex-col gap-3 p-5">
            <UpdateCard update={update} compact />
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(update)}>
                עריכה
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={quick.isPending} onClick={() => quick.mutate({ update, change: { isPinned: !update.isPinned } })}>
                {update.isPinned ? 'הסרת הנעיצה' : 'נעיצה'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={quick.isPending} onClick={() => quick.mutate({ update, change: { isPublished: !update.isPublished } })}>
                {update.isPublished ? 'הסרה מפרסום' : 'פרסום'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm text-coral" disabled={remove.isPending} onClick={() => remove.mutate(update.id)}>
                מחיקה
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------ משחקיות ------------------------------ */

function PointRulesEditor() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['point-rules'], queryFn: () => api.get<PointRuleDto[]>('/api/point-rules') });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (rules: { action: string; points: number }[]) => api.put<void>('/api/admin/point-rules', { rules }),
    onSuccess: () => {
      toast.success('הניקוד עודכן. השינוי חל על פעולות חדשות');
      setDraft({});
      void queryClient.invalidateQueries({ queryKey: ['point-rules'] });
      void queryClient.invalidateQueries({ queryKey: ['challenges'] });
    },
    onError: (error) => toast.error(error.message),
  });
  if (query.isPending) return <Spinner />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  const valueOf = (rule: PointRuleDto): string => draft[rule.action] ?? String(rule.points);
  const dirty = Object.keys(draft).length > 0;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(query.data.map((rule) => ({ action: rule.action, points: Number(valueOf(rule)) || 0 })));
      }}
    >
      <ul className="divide-y divide-line">
        {query.data.map((rule) => (
          <li key={rule.action} className="flex items-center justify-between gap-4 py-2.5">
            <label htmlFor={`rule-${rule.action}`} className="font-semibold">
              {rule.label}
            </label>
            <input
              id={`rule-${rule.action}`}
              className="field-input w-24 text-center tabular-nums"
              inputMode="numeric"
              value={valueOf(rule)}
              onChange={(event) => setDraft((current) => ({ ...current, [rule.action]: event.target.value.replace(/\D/g, '').slice(0, 4) }))}
            />
          </li>
        ))}
      </ul>
      <button type="submit" className="btn btn-primary self-start" disabled={!dirty || save.isPending}>
        שמירת הניקוד
      </button>
    </form>
  );
}

function RanksEditor() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['ranks'], queryFn: () => api.get<Rank[]>('/api/ranks') });
  const [draft, setDraft] = useState<Rank[] | null>(null);
  const save = useMutation({
    mutationFn: (ranks: Rank[]) => api.put<void>('/api/admin/ranks', { ranks }),
    onSuccess: () => {
      toast.success('הדרגות עודכנו. דרגה שמשתמש כבר השיג לא יורדת');
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ['ranks'] });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
  if (query.isPending) return <Spinner />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  const ranks = draft ?? query.data;
  const edit = (level: number, change: Partial<Rank>): void => setDraft(ranks.map((rank) => (rank.level === level ? { ...rank, ...change } : rank)));
  const rankError = save.error instanceof ApiError ? (save.error.fields?.ranks ?? save.error.message) : save.error?.message;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(ranks);
      }}
    >
      {rankError ? <Banner tone="error">{rankError}</Banner> : null}
      <ul className="flex flex-col gap-2">
        {ranks.map((rank) => (
          <li key={rank.level} className="grid grid-cols-[2rem_1fr_6.5rem] items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-gold-soft font-display font-bold tabular-nums text-gold">{rank.level}</span>
            <input className="field-input" aria-label={`שם דרגה ${rank.level}`} maxLength={40} value={rank.name} onChange={(event) => edit(rank.level, { name: event.target.value })} />
            <input
              className="field-input text-center tabular-nums"
              aria-label={`סף הנקודות של דרגה ${rank.level}`}
              inputMode="numeric"
              disabled={rank.level === 1}
              value={rank.minPoints}
              onChange={(event) => edit(rank.level, { minPoints: Number(event.target.value.replace(/\D/g, '').slice(0, 6)) })}
            />
          </li>
        ))}
      </ul>
      <button type="submit" className="btn btn-primary self-start" disabled={draft === null || save.isPending}>
        שמירת הדרגות
      </button>
    </form>
  );
}

function ChallengesEditor() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['challenges', 'admin'], queryFn: () => api.get<ChallengeDto[]>('/api/admin/challenges') });
  const [form, setForm] = useState({ title: '', description: '', metric: 'votes_cast' as ChallengeMetric, target: '3' });
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: ['challenges'] });
  const onError = (error: Error): void => toast.error(error.message);
  const create = useMutation({
    mutationFn: () => api.post<void>('/api/admin/challenges', { ...form, target: Number(form.target), isActive: true }),
    onSuccess: () => {
      toast.success('האתגר נוסף');
      setForm({ title: '', description: '', metric: 'votes_cast', target: '3' });
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (challenge: ChallengeDto) => api.put<void>(`/api/admin/challenges/${challenge.id}`, { ...challenge, isActive: !challenge.isActive }),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({ mutationFn: (id: number) => api.delete<void>(`/api/admin/challenges/${id}`), onSuccess: refresh, onError });
  const fields = create.error instanceof ApiError ? create.error.fields : undefined;

  return (
    <div className="flex flex-col gap-4">
      {query.isPending ? <Spinner /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      <ul className="flex flex-col gap-2">
        {query.data?.map((challenge) => (
          <li key={challenge.id} className={`flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 ${challenge.isActive ? '' : 'opacity-60'}`}>
            <div className="min-w-0 flex-1">
              <p className="font-display font-semibold">{challenge.title}</p>
              <p className="text-sm text-ink-soft">
                {CHALLENGE_METRIC_LABELS[challenge.metric]}: {challenge.target} · {challenge.isActive ? 'פעיל' : 'מושבת'}
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" disabled={toggle.isPending} onClick={() => toggle.mutate(challenge)}>
              {challenge.isActive ? 'השבתה' : 'הפעלה'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm text-coral" disabled={remove.isPending} onClick={() => remove.mutate(challenge.id)}>
              מחיקה
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-col gap-3 rounded-lg bg-surface-2 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <p className="font-display font-semibold">אתגר חדש</p>
        {create.error && !fields ? <Banner tone="error">{create.error.message}</Banner> : null}
        <Field id="challenge-title" label="שם האתגר" error={fields?.title}>
          <input id="challenge-title" className="field-input" maxLength={80} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        </Field>
        <Field id="challenge-description" label="תיאור" hint="רשות.">
          <input id="challenge-description" className="field-input" maxLength={300} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          <Field id="challenge-metric" label="מה סופרים">
            <select id="challenge-metric" className="field-input" value={form.metric} onChange={(event) => setForm({ ...form, metric: event.target.value as ChallengeMetric })}>
              {CHALLENGE_METRICS.map((metric) => (
                <option key={metric} value={metric}>
                  {CHALLENGE_METRIC_LABELS[metric]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="challenge-target" label="יעד" error={fields?.target}>
            <input id="challenge-target" className="field-input text-center tabular-nums" inputMode="numeric" value={form.target} onChange={(event) => setForm({ ...form, target: event.target.value.replace(/\D/g, '').slice(0, 3) })} />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary self-start" disabled={create.isPending}>
          הוספת האתגר
        </button>
      </form>
    </div>
  );
}

function AchievementsEditor() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['achievements'], queryFn: () => api.get<AchievementDto[]>('/api/achievements') });
  const [draft, setDraft] = useState<Record<string, { name: string; description: string }>>({});
  const save = useMutation({
    mutationFn: (key: string) => api.put<void>(`/api/admin/achievements/${key}`, draft[key]),
    onSuccess: (_result, key) => {
      toast.success('ההישג עודכן');
      setDraft((current) => Object.fromEntries(Object.entries(current).filter(([entry]) => entry !== key)));
      void queryClient.invalidateQueries({ queryKey: ['achievements'] });
    },
    onError: (error) => toast.error(error.message),
  });
  if (query.isPending) return <Spinner />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;

  return (
    <ul className="flex flex-col gap-3">
      {query.data.map((achievement) => {
        const value = draft[achievement.key] ?? { name: achievement.name, description: achievement.description };
        const edit = (change: Partial<typeof value>): void => setDraft((current) => ({ ...current, [achievement.key]: { ...value, ...change } }));
        return (
          <li key={achievement.key} className="grid gap-2 sm:grid-cols-[12rem_1fr_auto]">
            <input className="field-input" aria-label="שם ההישג" maxLength={40} value={value.name} onChange={(event) => edit({ name: event.target.value })} />
            <input className="field-input" aria-label={`תיאור ההישג ${achievement.name}`} maxLength={200} value={value.description} onChange={(event) => edit({ description: event.target.value })} />
            <button type="button" className="btn btn-secondary btn-sm" disabled={!draft[achievement.key] || save.isPending} onClick={() => save.mutate(achievement.key)}>
              שמירה
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="stone-card flex flex-col gap-4 p-5">
      <div>
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="text-ink-soft">{hint}</p>
      </div>
      {children}
    </section>
  );
}

export function GamificationAdminPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold">משחקיות</h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel title="ניקוד לפי פעולה" hint="שינוי חל על פעולות חדשות. נקודות שכבר ניתנו לא משתנות.">
          <PointRulesEditor />
        </Panel>
        <Panel title="אתגרים שבועיים" hint="ההתקדמות נספרת מהפעילות של כל משתמש, ומתאפסת בכל יום ראשון.">
          <ChallengesEditor />
        </Panel>
        <Panel title="דרגות" hint="אפשר לשנות שמות וספי נקודות. דרגה שמשתמש כבר השיג לא יורדת.">
          <RanksEditor />
        </Panel>
        <Panel title="הישגים" hint="אפשר לשנות שם ותיאור. התנאי לקבלת כל הישג קבוע במערכת.">
          <AchievementsEditor />
        </Panel>
      </div>
    </div>
  );
}
