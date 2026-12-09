import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import {
  BUG_STATUS_LABELS,
  REQUEST_STATUS_LABELS,
  type LeaderboardDto,
  type NotificationListDto,
  type NotificationPayload,
} from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatRelative } from '../../lib/format.ts';
import { useMe } from '../auth/session.tsx';
import { Avatar } from '../profile/Avatar.tsx';

/* ------------------------------ התראות ------------------------------ */

const NOTIFICATIONS_KEY = ['notifications'] as const;
/** ההתראות נבדקות כל חצי דקה. זה פשוט, ועובד דרך כל Proxy ברשת הסגורה. */
const POLL_INTERVAL_MS = 30_000;

function useNotifications() {
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => api.get<NotificationListDto>('/api/notifications'),
    refetchInterval: POLL_INTERVAL_MS,
  });
}

const threadLink = (targetType: 'request' | 'inquiry', id: number): string =>
  targetType === 'request' ? `/requests/${id}` : `/inquiries/${id}`;

const INQUIRY_CHANGE_TEXT: Record<Extract<NotificationPayload, { kind: 'inquiry_updated' }>['change'], string> = {
  answered: 'נענתה',
  closed: 'נסגרה',
  reopened: 'נפתחה מחדש',
  bug_verified: 'אומתה כתקלה, וקיבלת נקודות',
  made_public: 'נחשפה לכל המשתמשים, בלי הכינוי שלך',
  made_private: 'הפכה לפרטית',
  removed: 'הוסרה על ידי צוות Flow',
};

interface NotificationText {
  text: string;
  detail?: string;
  link?: string;
}

/** מנסח את ההתראה מהנתונים שלה. הניסוח כאן, והנתונים בשרת, כך שאפשר לשנות ניסוח בלי לגעת בנתונים. */
function describe(payload: NotificationPayload): NotificationText {
  switch (payload.kind) {
    case 'request_status_changed':
      return {
        text: payload.isAuthor
          ? `הבקשה שלך "${payload.title}" עברה לסטטוס: ${REQUEST_STATUS_LABELS[payload.status]}`
          : `בקשה שהצבעת עליה, "${payload.title}", עברה לסטטוס: ${REQUEST_STATUS_LABELS[payload.status]}`,
        detail: payload.note ?? undefined,
        link: `/requests/${payload.requestId}`,
      };
    case 'request_merged':
      return {
        text: `הבקשה "${payload.title}" אוחדה לבקשה "${payload.targetTitle}"`,
        detail: 'ההצבעות עברו לבקשה המאוחדת.',
        link: `/requests/${payload.targetId}`,
      };
    case 'request_removed':
      return { text: `הבקשה שלך "${payload.title}" הוסרה על ידי צוות Flow` };
    case 'rank_up':
      return { text: `עלית לדרגה ${payload.level}: ${payload.name}`, link: '/profile' };
    case 'thread_comment': {
      const who = payload.fromTeam ? 'צוות Flow הגיב' : 'נוספה תגובה';
      const where = payload.isOwner
        ? payload.targetType === 'request'
          ? 'לבקשה שלך'
          : 'לפנייה שלך'
        : 'בדיון שהשתתפת בו';
      return { text: `${who} ${where}: "${payload.title}"`, link: threadLink(payload.targetType, payload.targetId) };
    }
    case 'comment_helpful':
      return { text: `תגובה שלך סומנה כמועילה בדיון "${payload.title}"`, link: threadLink(payload.targetType, payload.targetId) };
    case 'comment_moderated':
      return {
        text:
          payload.action === 'hidden'
            ? `תגובה שלך בדיון "${payload.title}" הוסתרה על ידי צוות Flow`
            : `תגובה שלך בדיון "${payload.title}" נערכה על ידי צוות Flow`,
      };
    case 'inquiry_updated':
      return {
        text: `הפנייה שלך "${payload.title}" ${INQUIRY_CHANGE_TEXT[payload.change]}`,
        link: payload.change === 'removed' ? undefined : `/inquiries/${payload.inquiryId}`,
      };
    case 'official_answer':
      return { text: `צוות Flow בחר בתגובה שלך כתשובה הרשמית בפנייה "${payload.title}"`, link: `/inquiries/${payload.inquiryId}` };
    case 'bug_status_changed':
      return {
        text:
          payload.status === 'awaiting_verification'
            ? `התקלה שפתחת "${payload.title}" נפתרה וממתינה לאימות שלך`
            : `התקלה שפתחת "${payload.title}" עברה לסטטוס: ${BUG_STATUS_LABELS[payload.status]}`,
        link: `/inquiries/${payload.inquiryId}`,
      };
    case 'cube_bug_opened':
      return { text: `תקלה חדשה בקובייה שלך "${payload.cubeName}": ${payload.title}`, link: `/inquiries/${payload.inquiryId}` };
    case 'cube_bug_comment':
      return { text: `נוספה תגובה לתקלה בקובייה שלך "${payload.cubeName}": ${payload.title}`, link: `/inquiries/${payload.inquiryId}` };
    case 'bug_tagged':
      return { text: `צוות Flow תייג אותך בתקלה בקובייה "${payload.cubeName}": ${payload.title}`, link: `/inquiries/${payload.inquiryId}` };
    case 'update_published':
      return { text: `הודעה חשובה מצוות Flow: ${payload.title}`, link: '/updates' };
    case 'challenge_completed':
      return { text: `השלמת את האתגר "${payload.title}" וקיבלת ${payload.points} נקודות`, link: '/' };
    case 'achievement_earned':
      return { text: `קיבלת הישג חדש: ${payload.name}`, link: '/profile' };
    case 'points_adjusted':
      return {
        text: payload.delta > 0 ? `צוות Flow הוסיף לך ${payload.delta} נקודות` : `צוות Flow הוריד לך ${Math.abs(payload.delta)} נקודות`,
        detail: payload.reason,
        link: '/profile',
      };
  }
}

/** הפעמון בסרגל העליון, עם מספר ההתראות שלא נקראו. */
export function NotificationBell() {
  const query = useNotifications();
  const unread = query.data?.unreadCount ?? 0;
  return (
    <Link
      to="/notifications"
      className="relative grid h-10 w-10 place-items-center rounded-lg hover:bg-surface-2"
      aria-label={unread > 0 ? `התראות, ${unread} שלא נקראו` : 'התראות'}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-coral px-1 text-xs font-bold text-white tabular-nums"
        >
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </Link>
  );
}

export function NotificationsPage() {
  const query = useNotifications();
  const queryClient = useQueryClient();
  const markRead = useMutation({
    mutationFn: () => api.post<void>('/api/notifications/read-all'),
    onSuccess: () => {
      // המונה בפעמון מתאפס מיד. ההדגשה של ההתראות החדשות נשארת עד שיוצאים מהעמוד.
      queryClient.setQueryData<NotificationListDto>(NOTIFICATIONS_KEY, (current) =>
        current ? { ...current, unreadCount: 0 } : current,
      );
    },
  });

  const unread = query.data?.unreadCount ?? 0;
  const { mutate } = markRead;
  useEffect(() => {
    if (unread > 0) mutate();
  }, [unread, mutate]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <h1 className="text-3xl font-extrabold">התראות</h1>
      {query.isPending ? <Spinner label="טוען התראות" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.data && query.data.items.length === 0 ? (
        <EmptyState title="אין התראות">
          כאן יופיעו עדכונים על הבקשות שהגשת, על בקשות שהצבעת עליהן ועל עליות בדרגה.
        </EmptyState>
      ) : null}
      {query.data && query.data.items.length > 0 ? (
        <ul className="stone-card divide-y divide-line">
          {query.data.items.map((item) => {
            const { text, detail, link } = describe(item.payload);
            return (
              <li key={item.id} className={`flex gap-3 p-4 ${item.read ? '' : 'bg-primary-soft/50'}`}>
                <span
                  aria-hidden="true"
                  className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-[2px] ${item.read ? 'bg-line-strong' : 'bg-primary'}`}
                />
                <div className="min-w-0 flex-1">
                  <p className={item.read ? '' : 'font-semibold'}>
                    {link ? (
                      <Link to={link} className="hover:underline">
                        {text}
                      </Link>
                    ) : (
                      text
                    )}
                    {item.read ? null : <span className="sr-only"> (חדשה)</span>}
                  </p>
                  {detail ? <p className="text-ink-soft">{detail}</p> : null}
                  <time className="text-sm text-ink-soft" dateTime={item.createdAt}>
                    {formatRelative(item.createdAt)}
                  </time>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/* --------------------------- מובילי השבוע --------------------------- */

const MEDAL_STYLES = ['bg-gold-fill text-[#3a2a05]', 'bg-[#c9ced3] text-[#2a2f33]', 'bg-[#d99a5b] text-[#3a2209]'];

/** טבלת המובילים השבועית. מוצגים כינויים ואווטארים בלבד. */
export function WeeklyLeaderboard() {
  const me = useMe();
  const query = useQuery({
    queryKey: ['leaderboard', 'weekly'],
    queryFn: () => api.get<LeaderboardDto>('/api/leaderboard/weekly'),
    staleTime: 60_000,
  });

  if (query.isPending) return <Spinner label="טוען את טבלת המובילים" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  const board = query.data;

  if (board.entries.length === 0) {
    return (
      <EmptyState title="השבוע רק התחיל">
        אף אחד עוד לא צבר נקודות השבוע. בקשה חדשה או הצבעה, והמקום הראשון שלך.
      </EmptyState>
    );
  }

  const iAmListed = board.entries.some((entry) => entry.userId === me.id);
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-1.5">
        {board.entries.map((entry) => {
          const isMe = entry.userId === me.id;
          return (
            <li
              key={entry.userId}
              className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${isMe ? 'bg-primary-soft' : ''}`}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-md font-display text-sm font-bold tabular-nums ${
                  MEDAL_STYLES[entry.position - 1] ?? 'bg-surface-2 text-ink-soft'
                }`}
              >
                {entry.position}
              </span>
              <Avatar avatarKey={entry.avatarKey} size={34} decorative />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate font-display font-semibold">
                  <Link to={`/users/${entry.userId}`} className="hover:underline">
                    {entry.nickname}
                  </Link>
                  {isMe ? <span className="ms-1.5 text-sm font-normal text-ink-soft">(אני)</span> : null}
                </p>
                <p className="truncate text-sm text-ink-soft">{entry.rankName}</p>
              </div>
              <span className="font-display font-bold tabular-nums text-gold">
                {entry.weeklyPoints}
                <span className="sr-only"> נקודות השבוע</span>
              </span>
            </li>
          );
        })}
      </ol>
      {!iAmListed ? (
        <p className="text-ink-soft">
          צברת השבוע <strong className="font-semibold text-ink tabular-nums">{board.myWeeklyPoints}</strong> נקודות.
        </p>
      ) : null}
      <p className="text-sm text-ink-soft">הטבלה מתאפסת בכל יום ראשון. הנקודות והדרגה שלך נשארות.</p>
    </div>
  );
}
