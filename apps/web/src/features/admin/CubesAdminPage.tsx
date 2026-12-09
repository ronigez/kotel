import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type { AdminCubeDto, AdminUserDto, CubeChange } from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Field, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useDebounced } from '../../lib/format.ts';

export const ADMIN_CUBES_KEY = ['cubes', 'admin'] as const;

function useCubeMutation<T>(run: (input: T) => Promise<unknown>, success: string, onDone?: () => void) {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      toast.success(success);
      for (const key of ['cubes', 'updates', 'inquiries', 'bugs', 'me']) void queryClient.invalidateQueries({ queryKey: [key] });
      onDone?.();
    },
    onError: (error) => toast.error(error.message),
  });
}

/** חיפוש משתמש מבין מי שהתחבר למערכת, ושיוך שלו כבעל הקובייה. */
function OwnerPicker({ cube }: { cube: AdminCubeDto }) {
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const query = useQuery({
    queryKey: ['admin', 'users', q],
    queryFn: () => api.get<AdminUserDto[]>(`/api/admin/users?q=${encodeURIComponent(q)}`),
    enabled: q.length >= 2,
  });
  const add = useCubeMutation((userId: string) => api.put<void>(`/api/admin/cubes/${cube.id}/owners/${userId}`), 'המשתמש שויך לקובייה', () => setSearch(''));
  const assigned = new Set(cube.owners.map((owner) => owner.id));
  const results = query.data?.filter((user) => user.isActive && !assigned.has(user.id)).slice(0, 8) ?? [];

  return (
    <div className="flex flex-col gap-2">
      <Field id={`owner-search-${cube.id}`} label="הוספת בעל קובייה" hint="לפחות שני תווים. מוצגים משתמשים שהתחברו למערכת.">
        <input
          id={`owner-search-${cube.id}`}
          type="search"
          className="field-input max-w-md"
          placeholder="שם, כינוי או דוא״ל"
          maxLength={80}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Field>
      {query.isFetching ? <Spinner label="מחפש משתמשים" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {q.length >= 2 && query.isSuccess && results.length === 0 ? <p className="text-ink-soft">לא נמצאו משתמשים לשיוך.</p> : null}
      {q.length >= 2 && results.length > 0 ? (
        <ul className="flex max-w-md flex-col gap-1">
          {results.map((user) => (
            <li key={user.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2">
              <span className="min-w-0">
                <span className="font-semibold">{user.realName}</span>
                {user.nickname ? <span className="text-ink-soft"> ({user.nickname})</span> : null}
              </span>
              <button type="button" className="btn btn-secondary btn-sm" disabled={add.isPending} aria-label={`שיוך ${user.realName}`} onClick={() => add.mutate(user.id)}>
                שיוך
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function CubeRow({ cube }: { cube: AdminCubeDto }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: cube.name, description: cube.description });
  const update = useCubeMutation((change: CubeChange) => api.patch<void>(`/api/admin/cubes/${cube.id}`, change), 'הקובייה עודכנה');
  const remove = useCubeMutation((userId: string) => api.delete<void>(`/api/admin/cubes/${cube.id}/owners/${userId}`), 'השיוך הוסר');

  return (
    <li className="stone-card flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">
            <Link to={`/cubes/${cube.id}`} className="hover:text-primary hover:underline">
              {cube.name}
            </Link>
            {cube.isActive ? null : <span className="rounded-full bg-coral-soft px-2 py-0.5 text-xs text-coral">לא פעילה</span>}
          </h2>
          <p className="text-sm text-ink-soft">
            מזהה {cube.id} · {cube.owners.length > 0 ? `בעלים: ${cube.owners.map((owner) => owner.realName).join(', ')}` : 'אין בעלים'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" aria-expanded={open} aria-label={`${open ? 'סגירת' : 'ניהול'} ${cube.name}`} onClick={() => setOpen(!open)}>
          {open ? 'סגירה' : 'ניהול'}
        </button>
      </div>
      {open ? (
        <div className="flex flex-col gap-5 border-t border-line pt-4">
          {cube.owners.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {cube.owners.map((owner) => (
                <li key={owner.id} className="flex items-center gap-2 rounded-full bg-primary-soft py-1 ps-3 pe-1">
                  <span className="font-semibold">{owner.realName}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-coral"
                    disabled={remove.isPending}
                    aria-label={`הסרת ${owner.realName}`}
                    onClick={() => {
                      if (window.confirm(`להסיר את ${owner.realName} מבעלי "${cube.name}"? עדכונים ותקלות קודמים יישמרו.`)) remove.mutate(owner.id);
                    }}
                  >
                    הסרה
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <OwnerPicker cube={cube} />
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              update.mutate(form);
            }}
          >
            <Field id={`cube-name-${cube.id}`} label="שם הקובייה">
              <input id={`cube-name-${cube.id}`} className="field-input max-w-md" maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </Field>
            <Field id={`cube-description-${cube.id}`} label="תיאור">
              <textarea id={`cube-description-${cube.id}`} className="field-input" rows={2} maxLength={500} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn btn-secondary btn-sm" disabled={update.isPending}>
                שמירת הפרטים
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={update.isPending} onClick={() => update.mutate({ isActive: !cube.isActive })}>
                {cube.isActive ? 'סימון כלא פעילה' : 'החזרה לפעילות'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </li>
  );
}

/** קטלוג הקוביות ושיוך בעלי קוביות. */
export function CubesAdminPage() {
  const [name, setName] = useState('');
  const query = useQuery({ queryKey: ADMIN_CUBES_KEY, queryFn: () => api.get<AdminCubeDto[]>('/api/admin/cubes') });
  const create = useCubeMutation((value: string) => api.post<void>('/api/admin/cubes', { name: value }), 'הקובייה נוספה', () => setName(''));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">קוביות ובעלי קוביות</h1>
        <p className="mt-1 max-w-[65ch] text-ink-soft">בעל קובייה מפרסם עדכונים ומטפל בתקלות רק בקוביות שלו. הסרת שיוך מבטלת את ההרשאות מיד, ושומרת את מה שהמשתמש כבר פרסם.</p>
      </div>
      <form
        className="stone-card flex flex-wrap items-end gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(name);
        }}
      >
        <div className="min-w-60 flex-1">
          <Field id="new-cube" label="קובייה חדשה">
            <input id="new-cube" className="field-input" maxLength={80} placeholder="שם הקובייה" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={create.isPending || name.trim().length < 2}>
          הוספה
        </button>
      </form>
      {query.isPending ? <Spinner label="טוען קוביות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data?.length === 0 ? <EmptyState title="עדיין אין קוביות">הוסיפו את הקובייה הראשונה, ואז שייכו לה בעלים.</EmptyState> : null}
      <ul className="flex flex-col gap-3">
        {query.data?.map((cube) => (
          <CubeRow key={cube.id} cube={cube} />
        ))}
      </ul>
    </div>
  );
}
