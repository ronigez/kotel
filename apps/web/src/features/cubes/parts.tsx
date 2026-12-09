import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { BUG_STATUS_LABELS, type BugRegistryDto, type BugRegistryItemDto, type BugStatus, type InquiryVisibility, type UpdateDto } from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatDateTime } from '../../lib/format.ts';
import { UpdateCard } from '../updates/UpdatesPage.tsx';
import { useBugUpdate } from './queries.ts';

const BUG_STATUS_STYLES: Record<BugStatus, string> = {
  new: 'bg-gold-soft text-gold',
  in_progress: 'bg-sky-soft text-sky',
  awaiting_verification: 'bg-violet-soft text-violet',
  resolved: 'bg-leaf-soft text-leaf',
  closed: 'bg-surface-2 text-ink-soft',
};

export function BugStatusChip({ status }: { status: BugStatus }) {
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold ${BUG_STATUS_STYLES[status]}`}>{BUG_STATUS_LABELS[status]}</span>;
}

/** מבחין בין תקלה פרטית לתקלה ציבורית. */
export function VisibilityChip({ visibility }: { visibility: InquiryVisibility }) {
  return visibility === 'public' ? (
    <span className="shrink-0 rounded-full bg-leaf-soft px-2.5 py-0.5 text-sm font-semibold text-leaf">חשופה לכלל המשתמשים</span>
  ) : (
    <span className="shrink-0 rounded-full bg-violet-soft px-2.5 py-0.5 text-sm font-semibold text-violet">פרטית</span>
  );
}

/** חשיפה או הסתרה של תקלה, בלחיצה אחת. */
export function ExposureButton({ id, visibility }: { id: number; visibility: InquiryVisibility }) {
  const update = useBugUpdate();
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm self-start"
      disabled={update.isPending}
      onClick={() => update.mutate({ id, change: { visibility: visibility === 'public' ? 'private' : 'public' } })}
    >
      {visibility === 'public' ? 'הפיכה לפרטית' : 'חשיפה לכל המשתמשים'}
    </button>
  );
}

export function BugCard({ bug }: { bug: BugRegistryItemDto }) {
  return (
    <article className="stone-card flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <BugStatusChip status={bug.status} />
        <VisibilityChip visibility={bug.visibility} />
        {bug.cubeId !== null ? (
          <Link to={`/cubes/${bug.cubeId}`} className="text-sm font-semibold text-primary hover:underline">
            קובייה: {bug.cubeName}
          </Link>
        ) : bug.cubeName ? (
          <span className="text-sm text-ink-soft">קובייה: {bug.cubeName}</span>
        ) : null}
      </div>
      <h3 className="text-lg font-bold">
        <Link to={`/inquiries/${bug.id}`} className="rounded hover:text-primary hover:underline">
          {bug.title}
        </Link>
      </h3>
      <p className="whitespace-pre-wrap break-words text-ink-soft">{bug.excerpt}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-soft">
        <span>{bug.authorName ?? 'מדווח אנונימי'}</span>
        <time dateTime={bug.openedAt}>נפתחה {formatDateTime(bug.openedAt)}</time>
        {bug.canManage ? (
          <span className="ms-auto">
            <ExposureButton id={bug.id} visibility={bug.visibility} />
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function CubeBugs({ cubeId }: { cubeId: number }) {
  const query = useQuery({
    queryKey: ['bugs', 'cube', cubeId],
    queryFn: () => api.get<BugRegistryDto>(`/api/bugs?filter=all&limit=50&cubeId=${cubeId}`),
  });
  if (query.isPending) return <Spinner label="טוען תקלות" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.items.length === 0) return <EmptyState title="אין תקלות להצגה בקובייה הזו" />;
  return (
    <ul className="flex flex-col gap-3">
      {query.data.items.map((bug) => (
        <li key={bug.id}>
          <BugCard bug={bug} />
        </li>
      ))}
    </ul>
  );
}

/** עדכונים עם כפתורי עריכה והסרה למי שרשאי. */
export function ManagedUpdates({ items, onEdit }: { items: UpdateDto[]; onEdit: (update: UpdateDto) => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: number) => api.delete<void>(`/api/cube-updates/${id}`),
    onSuccess: () => {
      toast.success('העדכון הוסר');
      for (const key of ['updates', 'cubes', 'home']) void queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <ul className="flex flex-col gap-3">
      {items.map((update) => (
        <li key={update.id} className="stone-card flex flex-col gap-3 p-5">
          <UpdateCard update={update} bare />
          {update.canEdit ? (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(update)}>
                {update.isPublished ? 'עריכה' : 'המשך עריכה ופרסום'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-coral"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`להסיר את העדכון "${update.title}"? אי אפשר לשחזר.`)) remove.mutate(update.id);
                }}
              >
                הסרה
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
