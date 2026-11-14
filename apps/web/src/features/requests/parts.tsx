import { Link } from 'react-router';
import { REQUEST_STATUS_LABELS, type RequestStatus, type RequestSummaryDto } from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { formatRelative } from '../../lib/format.ts';
import { Avatar } from '../profile/Avatar.tsx';
import { useVote } from './queries.ts';

const STATUS_STYLES: Record<RequestStatus, string> = {
  new: 'bg-sky-soft text-sky',
  reviewing: 'bg-violet-soft text-violet',
  approved: 'bg-leaf-soft text-leaf',
  in_development: 'bg-gold-soft text-gold',
  available: 'bg-leaf text-white',
  rejected: 'bg-coral-soft text-coral',
};

export function StatusBadge({ status }: { status: RequestStatus }) {
  return (
    <span className={`inline-block shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold ${STATUS_STYLES[status]}`}>
      {REQUEST_STATUS_LABELS[status]}
    </span>
  );
}

function describePoints(delta: number): string {
  const amount = Math.abs(delta);
  return delta > 0 ? `קיבלת ${amount} נקודות` : `ירדו ${amount} נקודות`;
}

/**
 * כפתור ההצבעה: אבן עם חץ ומספר ההצבעות. אבן שהצבעת עליה מוזהבת.
 * בבקשה של המשתמש עצמו, או בבקשה סגורה, האבן מציגה רק את המספר.
 */
export function VoteStone({ request, size = 'md' }: { request: RequestSummaryDto; size?: 'md' | 'lg' }) {
  const vote = useVote(request.id);
  const toast = useToast();
  const dimensions = size === 'lg' ? 'h-24 w-20 text-3xl' : 'h-[4.5rem] w-14 text-xl';
  const reason = request.isMine ? 'זו בקשה שלך' : 'ההצבעה נסגרה';

  if (!request.canVote) {
    return (
      <div
        className={`flex shrink-0 flex-col items-center justify-center rounded-lg bg-surface-2 font-display font-extrabold tabular-nums text-ink-soft shadow-[inset_0_0_0_1px_var(--line)] ${dimensions}`}
        title={reason}
      >
        <span aria-hidden="true">{request.voteCount}</span>
        <span className="sr-only">
          {request.voteCount} הצבעות. {reason}
        </span>
        <span className="text-xs font-semibold" aria-hidden="true">
          הצבעות
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={vote.isPending}
      aria-pressed={request.hasVoted}
      aria-label={request.hasVoted ? `ביטול ההצבעה. ${request.voteCount} הצבעות` : `הצבעה בעד. ${request.voteCount} הצבעות`}
      onClick={() =>
        vote.mutate(!request.hasVoted, {
          onSuccess: (result) => {
            if (result.pointsDelta !== 0) toast.success(describePoints(result.pointsDelta));
          },
          onError: (error) => toast.error(error.message),
        })
      }
      className={`flex shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg font-display font-extrabold tabular-nums transition-transform active:translate-y-0.5 disabled:cursor-wait ${dimensions} ${
        request.hasVoted
          ? 'bg-gold-fill text-[#3a2a05] shadow-[inset_0_-3px_0_rgb(0_0_0/0.2),inset_0_2px_0_rgb(255_255_255/0.35)]'
          : 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--line-strong),0_3px_0_var(--line-strong)] hover:-translate-y-0.5 hover:bg-gold-soft'
      }`}
    >
      <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
        <path d="M2 10l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{request.voteCount}</span>
    </button>
  );
}

export function RequestCard({ request }: { request: RequestSummaryDto }) {
  return (
    <article className="stone-card flex items-start gap-4 p-4">
      <VoteStone request={request} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="min-w-0 text-lg font-bold">
            <Link to={`/requests/${request.id}`} className="rounded hover:text-primary hover:underline">
              {request.title}
            </Link>
          </h3>
          <StatusBadge status={request.status} />
          {request.isMine ? (
            <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary-strong">שלי</span>
          ) : null}
        </div>
        <p className="line-clamp-2 text-ink-soft">{request.description}</p>
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-ink-soft">
          <span>בקשה {request.id}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={request.createdAt}>{formatRelative(request.createdAt)}</time>
          {request.author ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1.5">
                <Avatar avatarKey={request.author.avatarKey} size={20} decorative />
                הוגשה על ידי {request.author.realName}
              </span>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}
