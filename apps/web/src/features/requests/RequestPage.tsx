import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  type RequestDetailDto,
  type RequestStatus,
} from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, EmptyState, Field, Spinner } from '../../components/ui.tsx';
import { ApiError } from '../../lib/api.ts';
import { formatDateTime, formatRelative } from '../../lib/format.ts';
import { useMe } from '../auth/session.tsx';
import { ReportButton, Thread } from '../comments/Thread.tsx';
import { Avatar } from '../profile/Avatar.tsx';
import { StatusBadge, VoteStone } from './parts.tsx';
import { useChangeStatus, useDeleteRequest, useMergeRequest, useRequest } from './queries.ts';

const FIELD_LABELS: Record<string, string> = {
  title: 'שם הקובייה',
  description: 'תיאור קצר',
  need: 'הצורך',
  importance: 'למה זה חשוב',
  benefit: 'איך זה יעזור לאחרים',
  extra: 'מידע נוסף',
};

function TextSection({ title, text }: { title: string; text: string }) {
  if (!text) return null;
  return (
    <section>
      <h2 className="mb-1 text-lg font-bold">{title}</h2>
      <p className="max-w-[70ch] whitespace-pre-wrap">{text}</p>
    </section>
  );
}

function StatusTimeline({ request }: { request: RequestDetailDto }) {
  return (
    <section className="stone-card p-5" aria-labelledby="timeline-title">
      <h2 id="timeline-title" className="mb-3 text-lg font-bold">
        מה קרה עם הבקשה
      </h2>
      <ol className="flex flex-col gap-3">
        {request.history.map((entry, index) => (
          <li key={index} className="flex gap-3">
            <span
              aria-hidden="true"
              className={`mt-1.5 h-3 w-3 shrink-0 rounded-[3px] ${
                index === request.history.length - 1 ? 'bg-gold-fill' : 'bg-line-strong'
              }`}
            />
            <div className="min-w-0">
              <p className="font-semibold">
                {entry.from === null ? 'הבקשה הוגשה' : REQUEST_STATUS_LABELS[entry.to]}
                <span className="ms-2 text-sm font-normal text-ink-soft">{formatDateTime(entry.at)}</span>
              </p>
              {entry.note ? <p className="text-ink-soft">{entry.note}</p> : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** מחיקה בשני שלבים, כדי שלחיצה בטעות לא תמחק בקשה. */
function DeleteButton({ request }: { request: RequestDetailDto }) {
  const [confirming, setConfirming] = useState(false);
  const remove = useDeleteRequest(request.id);
  const navigate = useNavigate();
  const toast = useToast();

  if (!confirming) {
    return (
      <button type="button" className="btn btn-ghost btn-sm text-coral" onClick={() => setConfirming(true)}>
        מחיקת הבקשה
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-coral-soft p-3" role="alertdialog" aria-label="אישור מחיקה">
      <p className="font-semibold">
        למחוק את הבקשה? הנקודות שהתקבלו עליה, גם שלך וגם של מי שהצביע, יירדו. אי אפשר לשחזר.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-sm bg-coral text-white"
          disabled={remove.isPending}
          onClick={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                toast.success('הבקשה נמחקה');
                void navigate('/requests', { replace: true });
              },
              onError: (error) => toast.error(error.message),
            })
          }
        >
          {remove.isPending ? <Spinner /> : null}
          כן, למחוק
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirming(false)}>
          ביטול
        </button>
      </div>
    </div>
  );
}

function AdminPanel({ request }: { request: RequestDetailDto }) {
  const toast = useToast();
  const navigate = useNavigate();
  const changeStatus = useChangeStatus(request.id);
  const merge = useMergeRequest(request.id);
  const [status, setStatus] = useState<RequestStatus>(request.status);
  const [note, setNote] = useState('');
  const [targetId, setTargetId] = useState('');

  const statusFields = changeStatus.error instanceof ApiError ? changeStatus.error.fields : undefined;
  const mergeFields = merge.error instanceof ApiError ? merge.error.fields : undefined;

  const submitStatus = (event: FormEvent): void => {
    event.preventDefault();
    changeStatus.mutate(
      { status, note },
      {
        onSuccess: () => {
          setNote('');
          toast.success('הסטטוס עודכן, והמגיש והמצביעים קיבלו התראה');
        },
      },
    );
  };

  const submitMerge = (event: FormEvent): void => {
    event.preventDefault();
    const target = Number(targetId);
    merge.mutate(target, {
      onSuccess: () => {
        toast.success(`הבקשה אוחדה לבקשה ${target}`);
        void navigate(`/requests/${target}`, { replace: true });
      },
    });
  };

  return (
    <section className="stone-card flex flex-col gap-5 border-violet/40 p-5" aria-labelledby="admin-title">
      <div>
        <p className="font-display text-sm font-semibold text-violet">ניהול</p>
        <h2 id="admin-title" className="text-lg font-bold">
          טיפול בבקשה
        </h2>
      </div>

      {request.author ? (
        <div className="flex items-center gap-3 rounded-lg bg-surface-2 p-3">
          <Avatar avatarKey={request.author.avatarKey} size={40} decorative />
          <div className="min-w-0">
            <p className="font-semibold">{request.author.realName}</p>
            <p className="text-sm text-ink-soft">
              המגיש. כינוי: {request.author.nickname ?? 'עוד לא נבחר'}. גלוי רק למנהלים.
            </p>
          </div>
        </div>
      ) : null}

      <form onSubmit={submitStatus} className="flex flex-col gap-3">
        <Field id="admin-status" label="סטטוס">
          <select
            id="admin-status"
            className="field-input"
            value={status}
            onChange={(event) => setStatus(event.target.value as RequestStatus)}
          >
            {REQUEST_STATUSES.map((option) => (
              <option key={option} value={option}>
                {REQUEST_STATUS_LABELS[option]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="admin-note"
          label={status === 'rejected' ? 'הסבר (חובה בדחייה)' : 'הסבר'}
          hint="ההסבר מוצג לכל המשתמשים בעמוד הבקשה."
          error={statusFields?.note}
        >
          <textarea
            id="admin-note"
            className="field-input"
            rows={3}
            maxLength={1000}
            value={note}
            aria-invalid={statusFields?.note ? true : undefined}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        {changeStatus.error && !statusFields ? <Banner tone="error">{changeStatus.error.message}</Banner> : null}
        <button type="submit" className="btn btn-primary self-start" disabled={changeStatus.isPending}>
          {changeStatus.isPending ? <Spinner /> : null}
          עדכון הסטטוס
        </button>
      </form>

      <form onSubmit={submitMerge} className="flex flex-col gap-3 border-t border-line pt-5">
        <Field
          id="merge-target"
          label="איחוד לבקשה אחרת"
          hint="אם זו בקשה כפולה, מזינים את מספר הבקשה המקורית. ההצבעות יעברו אליה, והבקשה הזו תוסתר."
          error={mergeFields?.targetId}
        >
          <input
            id="merge-target"
            className="field-input"
            inputMode="numeric"
            placeholder="מספר הבקשה המקורית"
            value={targetId}
            aria-invalid={mergeFields?.targetId ? true : undefined}
            onChange={(event) => setTargetId(event.target.value.replace(/\D/g, ''))}
          />
        </Field>
        {merge.error && !mergeFields ? <Banner tone="error">{merge.error.message}</Banner> : null}
        <button type="submit" className="btn btn-secondary self-start" disabled={merge.isPending || targetId === ''}>
          {merge.isPending ? <Spinner /> : null}
          איחוד
        </button>
      </form>

      {request.revisions && request.revisions.length > 0 ? (
        <details className="border-t border-line pt-4">
          <summary className="cursor-pointer font-display font-semibold">
            היסטוריית עריכות ({request.revisions.length})
          </summary>
          <ul className="mt-3 flex flex-col gap-3">
            {request.revisions.map((revision, index) => (
              <li key={index} className="rounded-lg bg-surface-2 p-3">
                <p className="text-sm text-ink-soft">
                  {formatDateTime(revision.at)} · {revision.editedByAdmin ? 'נערך על ידי מנהל' : 'נערך על ידי המגיש'}
                </p>
                {Object.entries(revision.before).map(([field, value]) => (
                  <p key={field} className="mt-1">
                    <span className="font-semibold">{FIELD_LABELS[field] ?? field} לפני העריכה:</span>{' '}
                    <span className="whitespace-pre-wrap">{value || '(ריק)'}</span>
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

export function RequestPage() {
  const id = Number(useParams().id);
  const me = useMe();
  const query = useRequest(id);

  if (!Number.isInteger(id) || id <= 0) return <Navigate to="/requests" replace />;
  if (query.isPending) return <Spinner label="טוען את הבקשה" />;
  if (query.isError) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return notFound ? (
      <EmptyState
        title="הבקשה לא נמצאה"
        action={
          <Link to="/requests" className="btn btn-secondary btn-sm mt-2">
            לכל הבקשות
          </Link>
        }
      >
        ייתכן שהיא נמחקה.
      </EmptyState>
    ) : (
      <Banner tone="error">{query.error.message}</Banner>
    );
  }

  const request = query.data;
  if (request.mergedIntoId !== null && me.role !== 'admin') {
    return <Navigate to={`/requests/${request.mergedIntoId}`} replace />;
  }

  return (
    <div className="flex flex-col gap-6">
      <Link to="/requests" className="self-start font-semibold text-primary hover:underline">
        ← לכל הבקשות
      </Link>

      {request.mergedIntoId !== null ? (
        <Banner tone="info">
          הבקשה הזו אוחדה ל
          <Link to={`/requests/${request.mergedIntoId}`} className="underline">
            בקשה {request.mergedIntoId}
          </Link>
          . משתמשים רגילים מועברים אליה אוטומטית.
        </Banner>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <article className="stone-card flex flex-col gap-5 p-6">
            <header className="flex items-start gap-4">
              <VoteStone request={request} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={request.status} />
                  {request.isMine ? (
                    <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary-strong">
                      בקשה שלי
                    </span>
                  ) : null}
                </div>
                <h1 className="text-2xl font-extrabold sm:text-3xl">{request.title}</h1>
                <p className="mt-1 text-sm text-ink-soft">
                  בקשה {request.id} · הוגשה <time dateTime={request.createdAt}>{formatRelative(request.createdAt)}</time>
                </p>
              </div>
            </header>

            {request.statusNote ? (
              <Banner tone={request.status === 'rejected' ? 'warning' : 'info'}>
                <span className="font-normal">
                  <strong className="font-semibold">הסבר מצוות Flow:</strong> {request.statusNote}
                </span>
              </Banner>
            ) : null}

            <p className="max-w-[70ch] text-lg">{request.description}</p>
            <TextSection title="מה הצורך?" text={request.need} />
            <TextSection title="למה זה חשוב?" text={request.importance} />
            <TextSection title="איך זה יעזור לאחרים?" text={request.benefit} />
            <TextSection title="מידע נוסף" text={request.extra} />

            {request.canEdit || request.canDelete || !request.isMine ? (
              <footer className="flex flex-wrap items-start gap-3 border-t border-line pt-4">
                {request.canEdit ? (
                  <Link to={`/requests/${request.id}/edit`} className="btn btn-secondary btn-sm">
                    עריכה
                  </Link>
                ) : null}
                {request.canDelete ? <DeleteButton request={request} /> : null}
                {request.isMine ? null : (
                  <span className="ms-auto">
                    <ReportButton targetType="request" targetId={request.id} />
                  </span>
                )}
              </footer>
            ) : null}
          </article>
          <Thread targetType="request" targetId={request.id} canComment={request.mergedIntoId === null} />
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          <StatusTimeline request={request} />
          {me.role === 'admin' && request.mergedIntoId === null ? <AdminPanel key={request.status} request={request} /> : null}
        </aside>
      </div>
    </div>
  );
}
