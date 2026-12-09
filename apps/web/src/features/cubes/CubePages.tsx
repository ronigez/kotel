import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { UpdateDto } from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { ApiError } from '../../lib/api.ts';
import { UserChip } from '../comments/Thread.tsx';
import { useUpdates } from '../updates/UpdatesPage.tsx';
import { CubeUpdateEditor } from './CubeUpdateEditor.tsx';
import { CubeBugs, ManagedUpdates } from './parts.tsx';
import { useCube, useCubes } from './queries.ts';

/** כל הקוביות. */
export function CubesPage() {
  const query = useCubes();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">קוביות</h1>
        <p className="mt-1 text-ink-soft">בעמוד של כל קובייה: מי אחראי עליה, מה התחדש בה, ואילו תקלות ידועות.</p>
      </div>
      {query.isPending ? <Spinner label="טוען קוביות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data?.length === 0 ? <EmptyState title="עדיין אין קוביות">מנהלי Flow מוסיפים קוביות באזור הניהול.</EmptyState> : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {query.data?.map((cube) => (
          <li key={cube.id}>
            <Link to={`/cubes/${cube.id}`} className="stone-card flex h-full flex-col gap-1 p-5 hover:bg-surface-2">
              <span className="font-display text-lg font-bold">{cube.name}</span>
              {cube.description ? <span className="line-clamp-2 text-ink-soft">{cube.description}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** עמוד קובייה: בעלים, עדכונים ותקלות. בעל הקובייה ומנהל מבצעים כאן את הפעולות שלהם. */
export function CubePage() {
  const id = Number(useParams().id);
  const query = useCube(id);
  const updates = useUpdates(new URLSearchParams({ cubeId: String(id), limit: '50' }), query.isSuccess);
  const [editing, setEditing] = useState<UpdateDto | 'new' | null>(null);

  if (!Number.isInteger(id) || id <= 0 || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <EmptyState
        title="הקובייה לא נמצאה"
        action={
          <Link to="/cubes" className="btn btn-secondary btn-sm mt-2">
            לכל הקוביות
          </Link>
        }
      />
    );
  }
  if (query.isPending) return <Spinner label="טוען את הקובייה" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  const cube = query.data;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-extrabold">{cube.name}</h1>
          {cube.description ? <p className="mt-1 max-w-[65ch] text-ink-soft">{cube.description}</p> : null}
          {cube.isActive ? null : <p className="mt-1 font-semibold text-coral">הקובייה לא פעילה</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {cube.canManage && cube.isActive && editing === null ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              פרסום עדכון
            </button>
          ) : null}
          {cube.isActive ? (
            <Link to={`/inquiries/new?type=bug&cube=${cube.id}`} className="btn btn-secondary">
              דיווח על תקלה
            </Link>
          ) : null}
        </div>
      </div>

      <section aria-labelledby="cube-owners" className="flex flex-col gap-2">
        <h2 id="cube-owners" className="font-display font-semibold">
          בעלי הקובייה
        </h2>
        {cube.owners.length > 0 ? (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {cube.owners.map((owner) => (
              <UserChip key={owner.id} user={owner} />
            ))}
          </div>
        ) : (
          <p className="text-ink-soft">עדיין לא הוגדרו בעלים. צוות Flow מטפל בקובייה.</p>
        )}
        {cube.isOwner ? (
          <p className="text-sm text-ink-soft">כבעלי הקובייה אפשר לפרסם עדכונים, לחשוף תקלות ולאמת שתקלה נפתרה.</p>
        ) : null}
      </section>

      {editing !== null ? (
        <CubeUpdateEditor key={editing === 'new' ? 'new' : editing.id} cubes={[cube]} cubeId={cube.id} existing={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
      ) : null}

      <section aria-labelledby="cube-updates" className="flex flex-col gap-3">
        <h2 id="cube-updates" className="text-xl font-bold">
          מה חדש בקובייה?
        </h2>
        {updates.isPending ? <Spinner label="טוען עדכונים" /> : null}
        {updates.isError ? <Banner tone="error">{updates.error.message}</Banner> : null}
        {updates.data?.items.length === 0 ? <EmptyState title="עדיין אין עדכונים בקובייה הזו" /> : null}
        {updates.data ? <ManagedUpdates items={updates.data.items} onEdit={setEditing} /> : null}
      </section>

      <section aria-labelledby="cube-bugs" className="flex flex-col gap-3">
        <h2 id="cube-bugs" className="text-xl font-bold">
          תקלות
        </h2>
        <p className="text-sm text-ink-soft">{cube.canManage ? 'כל התקלות בקובייה, גם הפרטיות. זהות המדווחים מוסתרת.' : 'תקלות שנחשפו לכלל המשתמשים.'}</p>
        <CubeBugs cubeId={cube.id} />
      </section>
    </div>
  );
}
