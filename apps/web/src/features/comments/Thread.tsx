import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  commentInputSchema,
  type CommentCreatedDto,
  type CommentDto,
  type CommentTarget,
  type PublicUserDto,
  type ReactionKind,
  type ReportTarget,
} from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatRelative } from '../../lib/format.ts';
import { ME_QUERY_KEY, useMe } from '../auth/session.tsx';
import { Avatar } from '../profile/Avatar.tsx';

/** כינוי ואווטאר של משתמש, עם קישור לפרופיל הציבורי שלו. */
export function UserChip({ user, size = 32 }: { user: PublicUserDto; size?: number }) {
  return (
    <Link to={`/users/${user.id}`} className="flex min-w-0 items-center gap-2 rounded-md hover:underline">
      <Avatar avatarKey={user.avatarKey} size={size} decorative />
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-display font-semibold">{user.nickname}</span>
          {user.isTeam ? (
            <span className="shrink-0 rounded-full bg-violet-soft px-2 py-0.5 text-xs font-semibold text-violet">צוות Flow</span>
          ) : null}
        </span>
        <span className="block truncate text-sm text-ink-soft">{user.rankName}</span>
      </span>
    </Link>
  );
}

/** כפתור "דווח" על תוכן. הדיווח נכנס לתור של מנהלי Flow. */
export function ReportButton({ targetType, targetId }: { targetType: ReportTarget; targetId: number }) {
  const toast = useToast();
  const [sent, setSent] = useState(false);
  const report = useMutation({
    mutationFn: () => api.post<void>('/api/reports', { targetType, targetId }),
    onSuccess: () => {
      setSent(true);
      toast.success('הדיווח נשלח לצוות Flow');
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <button
      type="button"
      className="cursor-pointer rounded px-1.5 py-0.5 text-sm text-ink-soft hover:text-coral hover:underline disabled:cursor-default disabled:no-underline"
      disabled={sent || report.isPending}
      onClick={() => report.mutate()}
    >
      {sent ? 'דווח' : 'דווח'}
      <span className="sr-only">{sent ? ' (נשלח)' : ' על התוכן הזה'}</span>
    </button>
  );
}

function ReactionButton({
  active,
  count,
  label,
  activeLabel,
  icon,
  disabled,
  onClick,
}: {
  active: boolean;
  count: number;
  label: string;
  activeLabel: string;
  icon: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold transition-colors disabled:cursor-default disabled:opacity-60 ${
        active ? 'border-primary bg-primary-soft text-primary-strong' : 'border-line-strong hover:bg-surface-2'
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      {active ? activeLabel : label}
      <span className="tabular-nums">{count}</span>
    </button>
  );
}

const LIKE_ICON = 'M7 11v9H4v-9zm0 0 4-7a2 2 0 0 1 2 2v3h5a2 2 0 0 1 2 2.3l-1 6a2 2 0 0 1-2 1.7H7';
const HELPFUL_ICON = 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z';

function CommentItem({ comment, queryKey, targetType, targetId }: { comment: CommentDto; queryKey: readonly unknown[]; targetType: CommentTarget; targetId: number }) {
  const me = useMe();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: ['inquiries'] });
  };
  const onError = (error: Error): void => toast.error(error.message);

  const react = useMutation({
    mutationFn: ({ kind, on }: { kind: ReactionKind; on: boolean }) =>
      on ? api.put<CommentDto>(`/api/comments/${comment.id}/reactions/${kind}`) : api.delete<CommentDto>(`/api/comments/${comment.id}/reactions/${kind}`),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.delete<void>(`/api/comments/${comment.id}`),
    onSuccess: () => {
      toast.success('התגובה נמחקה');
      refresh();
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    },
    onError,
  });
  const moderate = useMutation({
    mutationFn: (change: { hidden?: boolean; body?: string }) => api.patch<void>(`/api/admin/comments/${comment.id}`, change),
    onSuccess: () => {
      setEditing(false);
      refresh();
    },
    onError,
  });

  const markOfficial = useMutation({
    mutationFn: (on: boolean) => api.patch<void>(`/api/admin/inquiries/${targetId}`, { officialAnswerId: on ? comment.id : null }),
    onSuccess: (_result, on) => {
      toast.success(on ? 'התגובה סומנה כתשובה הרשמית' : 'הסימון בוטל');
      refresh();
    },
    onError,
  });

  const isAdmin = me.role === 'admin';
  if (comment.isHidden && !isAdmin) {
    return <li className="rounded-lg bg-surface-2 px-4 py-3 text-ink-soft">התגובה הוסתרה על ידי צוות Flow.</li>;
  }

  return (
    <li
      className={`flex flex-col gap-3 rounded-lg border p-4 ${
        comment.isOfficialAnswer ? 'border-2 border-primary bg-primary-soft' : comment.isHidden ? 'border-line bg-coral-soft/40' : 'border-line bg-surface'
      }`}
    >
      {comment.isOfficialAnswer ? (
        <p className="flex items-center gap-1.5 font-display font-bold text-primary-strong">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          התשובה הרשמית של צוות Flow
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <UserChip user={comment.author} />
        <time className="text-sm text-ink-soft" dateTime={comment.createdAt}>
          {formatRelative(comment.createdAt)}
        </time>
      </div>

      {comment.isHidden ? <p className="text-sm font-semibold text-coral">מוסתרת. רק מנהלים רואים את התוכן.</p> : null}

      {editing ? (
        <div className="flex flex-col gap-2">
          <label className="sr-only" htmlFor={`edit-${comment.id}`}>
            עריכת התגובה
          </label>
          <textarea id={`edit-${comment.id}`} className="field-input" rows={3} value={draft} maxLength={2000} onChange={(event) => setDraft(event.target.value)} />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" disabled={moderate.isPending} onClick={() => moderate.mutate({ body: draft })}>
              שמירה
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              ביטול
            </button>
          </div>
        </div>
      ) : (
        <p className="max-w-[70ch] whitespace-pre-wrap break-words">{comment.body}</p>
      )}
      {comment.editedByAdmin ? <p className="text-sm text-ink-soft">נערך על ידי מנהל</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <ReactionButton
          active={comment.likedByMe}
          count={comment.likeCount}
          label="לייק"
          activeLabel="אהבתי"
          icon={LIKE_ICON}
          disabled={comment.isMine || react.isPending}
          onClick={() => react.mutate({ kind: 'like', on: !comment.likedByMe })}
        />
        <ReactionButton
          active={comment.helpfulByMe}
          count={comment.helpfulCount}
          label="מועילה"
          activeLabel="סימנת כמועילה"
          icon={HELPFUL_ICON}
          disabled={comment.isMine || react.isPending}
          onClick={() => react.mutate({ kind: 'helpful', on: !comment.helpfulByMe })}
        />
        <span className="ms-auto flex flex-wrap items-center gap-1">
          {isAdmin ? (
            <>
              {targetType === 'inquiry' && !comment.isHidden ? (
                <button
                  type="button"
                  className="cursor-pointer rounded px-1.5 py-0.5 text-sm font-semibold text-violet hover:underline"
                  disabled={markOfficial.isPending}
                  onClick={() => markOfficial.mutate(!comment.isOfficialAnswer)}
                >
                  {comment.isOfficialAnswer ? 'ביטול תשובה רשמית' : 'סימון כתשובה רשמית'}
                </button>
              ) : null}
              <button type="button" className="cursor-pointer rounded px-1.5 py-0.5 text-sm text-violet hover:underline" onClick={() => setEditing(true)}>
                עריכה
              </button>
              <button
                type="button"
                className="cursor-pointer rounded px-1.5 py-0.5 text-sm text-violet hover:underline"
                disabled={moderate.isPending}
                onClick={() => moderate.mutate({ hidden: !comment.isHidden })}
              >
                {comment.isHidden ? 'החזרה' : 'הסתרה'}
              </button>
            </>
          ) : null}
          {comment.canDelete ? (
            <button
              type="button"
              className="cursor-pointer rounded px-1.5 py-0.5 text-sm text-ink-soft hover:text-coral hover:underline"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              מחיקה
            </button>
          ) : null}
          {comment.isMine ? null : <ReportButton targetType="comment" targetId={comment.id} />}
        </span>
      </div>
    </li>
  );
}

/** הדיון מתחת לבקשה או לפנייה: רשימת התגובות וטופס להוספת תגובה. */
export function Thread({ targetType, targetId, canComment }: { targetType: CommentTarget; targetId: number; canComment: boolean }) {
  const me = useMe();
  const toast = useToast();
  const queryClient = useQueryClient();
  const queryKey = ['comments', targetType, targetId] as const;
  const [body, setBody] = useState('');
  const [official, setOfficial] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({ queryKey, queryFn: () => api.get<CommentDto[]>(`/api/comments/${targetType}/${targetId}`) });
  const create = useMutation({
    mutationFn: (input: { body: string; official: boolean }) => api.post<CommentCreatedDto>(`/api/comments/${targetType}/${targetId}`, input),
    onSuccess: (result) => {
      setBody('');
      setOfficial(null);
      toast.success(result.comment.isOfficialAnswer ? 'התשובה הרשמית פורסמה' : result.pointsAwarded > 0 ? `התגובה פורסמה. קיבלת ${result.pointsAwarded} נקודות` : 'התגובה פורסמה');
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['inquiries'] });
      void queryClient.invalidateQueries({ queryKey: ['challenges'] });
    },
    onError: (failure) => setError(failure.message),
  });

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const parsed = commentInputSchema.safeParse({ body });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'התגובה לא תקינה');
      return;
    }
    setError(null);
    create.mutate({ body: parsed.data.body, official: canAnswerOfficially && officialChecked });
  };

  const total = query.data?.length ?? 0;
  const hasOfficial = query.data?.some((comment) => comment.isOfficialAnswer) ?? false;
  // התשובה הרשמית מוצגת ראשונה, ושאר הדיון לפי הסדר.
  const ordered = query.data ? [...query.data].sort((a, b) => Number(b.isOfficialAnswer) - Number(a.isOfficialAnswer)) : [];
  const canAnswerOfficially = me.role === 'admin' && targetType === 'inquiry';
  // כשעוד אין תשובה רשמית, תגובת מנהל מסומנת כרשמית כברירת מחדל.
  const officialChecked = official ?? !hasOfficial;
  return (
    <section className="stone-card flex flex-col gap-4 p-5" aria-labelledby="thread-title">
      <h2 id="thread-title" className="text-xl font-bold">
        {total === 0 ? 'דיון' : total === 1 ? 'תגובה אחת' : `${total} תגובות`}
      </h2>

      {query.isPending ? <Spinner label="טוען תגובות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && total === 0 ? <p className="text-ink-soft">עדיין אין תגובות. אפשר להיות הראשונים.</p> : null}
      {query.data && total > 0 ? (
        <ul className="flex flex-col gap-3">
          {ordered.map((comment) => (
            <CommentItem key={comment.id} comment={comment} queryKey={queryKey} targetType={targetType} targetId={targetId} />
          ))}
        </ul>
      ) : null}

      {canComment ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 border-t border-line pt-4">
          <label htmlFor="new-comment" className="font-display font-semibold">
            הוספת תגובה
          </label>
          <textarea
            id="new-comment"
            className="field-input"
            rows={3}
            maxLength={2000}
            value={body}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'new-comment-error' : undefined}
            onChange={(event) => {
              setBody(event.target.value);
              if (error) setError(null);
            }}
          />
          {canAnswerOfficially ? (
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={officialChecked} onChange={(event) => setOfficial(event.target.checked)} />
              {hasOfficial ? 'לפרסם כתשובה רשמית של צוות Flow (תחליף את התשובה הרשמית הקיימת)' : 'לפרסם כתשובה רשמית של צוות Flow'}
            </label>
          ) : null}
          {error ? (
            <p id="new-comment-error" role="alert" className="font-semibold text-coral">
              {error}
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary self-start" disabled={create.isPending}>
            {create.isPending ? <Spinner label="שולח" /> : null}
            פרסום התגובה
          </button>
        </form>
      ) : (
        <p className="border-t border-line pt-4 text-ink-soft">הדיון נסגר ואי אפשר להוסיף תגובות.</p>
      )}
    </section>
  );
}
