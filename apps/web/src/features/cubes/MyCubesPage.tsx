import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type { BugRegistryDto, InquirySummaryDto, UpdateDto } from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatRelative } from '../../lib/format.ts';
import { useMe } from '../auth/session.tsx';
import { useUpdates } from '../updates/UpdatesPage.tsx';
import { CubeUpdateEditor } from './CubeUpdateEditor.tsx';
import { BugStatusChip, ManagedUpdates, VisibilityChip } from './parts.tsx';
import { useMyCubes } from './queries.ts';

/** אימות שתקלה נפתרה, על ידי מי שפתח אותה, בעל הקובייה או מנהל. */
export function VerifyButton({ id }: { id: number }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const verify = useMutation({
    mutationFn: () => api.post<void>(`/api/inquiries/${id}/verify-resolution`),
    onSuccess: () => {
      toast.success('תודה, התקלה אומתה כפתורה');
      for (const key of ['inquiries', 'bugs', 'cubes', 'home', 'admin']) void queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <button type="button" className="btn btn-primary btn-sm" disabled={verify.isPending} onClick={() => verify.mutate()}>
      אימות: התקלה נפתרה
    </button>
  );
}

function MyBugRow({ bug }: { bug: Pick<InquirySummaryDto, 'id' | 'title' | 'bugStatus' | 'visibility' | 'cubeName' | 'createdAt'> }) {
  return (
    <li className="stone-card flex flex-wrap items-center gap-3 p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link to={`/inquiries/${bug.id}`} className="font-bold hover:text-primary hover:underline">
          {bug.title}
        </Link>
        <span className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <BugStatusChip status={bug.bugStatus ?? 'new'} />
          <VisibilityChip visibility={bug.visibility} />
          {bug.cubeName ? <span>קובייה: {bug.cubeName}</span> : null}
          <span>נפתחה {formatRelative(bug.createdAt)}</span>
        </span>
      </div>
      {bug.bugStatus === 'awaiting_verification' ? <VerifyButton id={bug.id} /> : null}
    </li>
  );
}

/** האזור האישי של בעל קובייה: הקוביות, העדכונים, התקלות ומה שמחכה לו. */
export function MyCubesPage() {
  const me = useMe();
  const cubes = useMyCubes();
  const updates = useUpdates(new URLSearchParams({ mine: '1', limit: '50' }), me.ownsCubes);
  const bugs = useQuery({
    queryKey: ['inquiries', 'my-bugs'],
    queryFn: () => api.get<InquirySummaryDto[]>('/api/inquiries?mine=1&type=bug&limit=50'),
    enabled: me.ownsCubes,
  });
  const cubeBugs = useQuery({
    queryKey: ['bugs', 'awaiting-verification'],
    queryFn: () => api.get<BugRegistryDto>('/api/bugs?filter=all&status=awaiting_verification&limit=100'),
    enabled: me.ownsCubes,
  });
  // המזהה הוא של קובייה לעדכון חדש, 0 כשהקובייה עוד לא נבחרה.
  const [editing, setEditing] = useState<UpdateDto | number | null>(null);

  if (!me.ownsCubes) return <EmptyState title="האזור הזה פתוח לבעלי קוביות">צוות Flow משייך בעלים לכל קובייה.</EmptyState>;
  if (cubes.isPending) return <Spinner label="טוען את הקוביות שלך" />;
  if (cubes.isError) return <Banner tone="error">{cubes.error.message}</Banner>;

  const drafts = updates.data?.items.filter((update) => !update.isPublished && update.canEdit) ?? [];
  const awaiting = bugs.data?.filter((bug) => bug.bugStatus === 'awaiting_verification') ?? [];
  // תקלות שאחרים פתחו בקוביות שלי. הרשימה מהשרת כוללת גם תקלות ציבוריות בקוביות אחרות.
  const awaitingInMyCubes =
    cubeBugs.data?.items
      .filter((bug) => cubes.data.some((cube) => cube.id === bug.cubeId) && !awaiting.some((mine) => mine.id === bug.id))
      .map((bug) => ({ ...bug, bugStatus: bug.status, createdAt: bug.openedAt })) ?? [];
  const otherBugs = bugs.data?.filter((bug) => bug.bugStatus !== 'awaiting_verification') ?? [];
  const published = updates.data?.items.filter((update) => update.isPublished) ?? [];
  const openEditor = (target: UpdateDto | number): void => {
    setEditing(target);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">הקוביות שלי</h1>
        {editing === null ? (
          <button type="button" className="btn btn-primary" onClick={() => openEditor(0)}>
            פרסום עדכון
          </button>
        ) : null}
      </div>

      {editing !== null ? (
        <CubeUpdateEditor
          key={typeof editing === 'number' ? `new-${editing}` : editing.id}
          cubes={cubes.data.filter((cube) => cube.isActive || (typeof editing !== 'number' && editing.cubeId === cube.id))}
          cubeId={typeof editing === 'number' && editing > 0 ? editing : undefined}
          existing={typeof editing === 'number' ? null : editing}
          onDone={() => setEditing(null)}
        />
      ) : null}

      {cubeBugs.isError ? <Banner tone="error">{cubeBugs.error.message}</Banner> : null}
      {awaiting.length + awaitingInMyCubes.length + drafts.length > 0 ? (
        <section aria-labelledby="waiting-title" className="flex flex-col gap-3 rounded-lg border-2 border-gold/40 bg-gold-soft p-4">
          <h2 id="waiting-title" className="text-xl font-bold">
            פעולות שממתינות לי
          </h2>
          <ul className="flex flex-col gap-3">
            {[...awaiting, ...awaitingInMyCubes].map((bug) => (
              <MyBugRow key={bug.id} bug={bug} />
            ))}
            {drafts.map((draft) => (
              <li key={`draft-${draft.id}`} className="stone-card flex flex-wrap items-center gap-3 p-4">
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{draft.title}</span>
                  <span className="text-sm text-ink-soft">טיוטה שטרם פורסמה · קובייה: {draft.cubeName}</span>
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditor(draft)}>
                  המשך עריכה ופרסום
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="הקוביות שבאחריותי">
        <ul className="grid gap-3 sm:grid-cols-2">
          {cubes.data.map((cube) => (
            <li key={cube.id} className="stone-card flex flex-col gap-3 p-5">
              <h2 className="text-lg font-bold">
                <Link to={`/cubes/${cube.id}`} className="hover:text-primary hover:underline">
                  {cube.name}
                </Link>
              </h2>
              <p className="text-ink-soft">
                {cube.updateCount} עדכונים שפורסמו · {cube.openBugCount} תקלות פתוחות
              </p>
              <div className="flex flex-wrap gap-2">
                {cube.isActive ? (
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={`פרסום עדכון ב${cube.name}`} onClick={() => openEditor(cube.id)}>
                    פרסום עדכון
                  </button>
                ) : null}
                <Link to={`/bugs?cube=${cube.id}`} className="btn btn-secondary btn-sm" aria-label={`צפייה בתקלות של ${cube.name}`}>
                  צפייה בתקלות
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="my-updates" className="flex flex-col gap-3">
        <h2 id="my-updates" className="text-xl font-bold">
          העדכונים שלי
        </h2>
        {updates.isError ? <Banner tone="error">{updates.error.message}</Banner> : null}
        {updates.data && published.length === 0 ? <EmptyState title="עדיין לא פרסמת עדכונים" /> : null}
        <ManagedUpdates items={published} onEdit={openEditor} />
      </section>

      <section aria-labelledby="my-bugs" className="flex flex-col gap-3">
        <h2 id="my-bugs" className="text-xl font-bold">
          התקלות שפתחתי
        </h2>
        {bugs.isError ? <Banner tone="error">{bugs.error.message}</Banner> : null}
        {bugs.data && bugs.data.length === 0 ? <EmptyState title="לא פתחת תקלות" /> : null}
        <ul className="flex flex-col gap-3">
          {[...awaiting, ...otherBugs].map((bug) => (
            <MyBugRow key={bug.id} bug={bug} />
          ))}
        </ul>
      </section>
    </div>
  );
}
