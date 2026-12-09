import { useInfiniteQuery } from '@tanstack/react-query';
import type { AuditEntryDto, AuditPageDto } from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'התחברות',
  'auth.logout': 'התנתקות',
  'auth.login_failed': 'התחברות שנכשלה',
  'auth.login_blocked': 'התחברות שנחסמה',
  'auth.role_changed': 'שינוי תפקיד',
  'profile.updated': 'עדכון פרופיל',
  'request.edited': 'עריכת בקשה',
  'request.deleted': 'מחיקת בקשה',
  'request.status_changed': 'שינוי סטטוס של בקשה',
  'request.merged': 'איחוד בקשות',
  'inquiry.updated': 'עדכון פנייה',
  'inquiry.deleted': 'מחיקת פנייה',
  'comment.edited': 'עריכת תגובה',
  'comment.hidden': 'הסתרת תגובה',
  'comment.restored': 'החזרת תגובה',
  'comment.deleted': 'מחיקת תגובה',
  'report.dismissed': 'דחיית דיווח',
  'report.content_removed': 'הסרת תוכן שדווח',
  'inquiry.resolution_verified': 'אימות פתרון תקלה',
  'inquiry.owner_tagged': 'תיוג בעל קובייה בתקלה',
  'cube.created': 'הוספת קובייה',
  'cube.updated': 'עדכון קובייה',
  'cube.owner_added': 'הוספת בעל קובייה',
  'cube.owner_removed': 'הסרת בעל קובייה',
  'update.published': 'פרסום עדכון קובייה',
  'update.created': 'יצירת עדכון',
  'update.edited': 'עריכת עדכון',
  'update.deleted': 'מחיקת עדכון',
  'user.updated': 'עדכון משתמש',
  'user.role_changed': 'שינוי תפקיד על ידי מנהל',
  'inquiry.official_answer': 'תשובה רשמית לפנייה',
  'points.adjusted': 'תיקון ניקוד',
  'points.rules_updated': 'שינוי כללי ניקוד',
  'ranks.updated': 'שינוי דרגות',
  'home.settings_updated': 'שינוי עמוד הבית',
};

const dateFormat = new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'medium' });

function describeDetails(entry: AuditEntryDto): string {
  const details = entry.details;
  if (!details) return '';
  switch (entry.action) {
    case 'auth.login':
      return details.firstLogin ? 'התחברות ראשונה' : '';
    case 'auth.role_changed':
      return `${details.source === 'first_admin' ? 'מנהל ראשון: ' : ''}מ-${String(details.from)} ל-${String(details.to)}`;
    case 'user.role_changed':
      return details.role === 'admin' ? 'מונה למנהל' : 'הוסר מניהול';
    case 'profile.updated':
      return [details.nicknameChanged ? 'כינוי' : null, details.avatarChanged ? 'אווטאר' : null]
        .filter(Boolean)
        .join(', ');
    case 'auth.login_blocked':
      return 'החשבון מושבת';
    case 'request.status_changed':
      return `בקשה ${entry.targetId}: מ-${String(details.from)} ל-${String(details.to)}`;
    case 'request.merged':
      return `בקשה ${entry.targetId} אוחדה לבקשה ${String(details.into)}`;
    case 'points.adjusted':
      return `${String(details.delta)} נקודות. ${String(details.reason)}`;
    case 'request.deleted':
    case 'inquiry.deleted':
    case 'update.created':
    case 'update.edited':
    case 'update.deleted':
    case 'update.published':
    case 'inquiry.resolution_verified':
      return [details.title, details.cube].filter(Boolean).map(String).join(' · ');
    case 'inquiry.updated':
      return `פנייה ${entry.targetId}${details.visibility === 'public' ? ': נחשפה לכלל המשתמשים' : details.visibility === 'private' ? ': הפכה לפרטית' : ''}`;
    case 'inquiry.owner_tagged':
      return `פנייה ${entry.targetId}`;
    case 'cube.created':
    case 'cube.updated':
      return String(details.cube ?? '');
    case 'cube.owner_added':
    case 'cube.owner_removed':
      return `${String(details.user ?? '')} · ${String(details.cube ?? '')}`;
    default:
      return '';
  }
}

/**
 * יומן הפעולות. גלוי למנהלי Flow בלבד, וההרשאה נאכפת בשרת.
 * היומן לקריאה בלבד: אין בו עריכה ואין מחיקה.
 */
export function AuditLogPage() {
  const query = useInfiniteQuery({
    queryKey: ['admin', 'audit'],
    queryFn: ({ pageParam }) =>
      api.get<AuditPageDto>(`/api/admin/audit?limit=50${pageParam ? `&before=${pageParam}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });

  const entries = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">יומן פעולות</h1>
        <p className="mt-1 max-w-[65ch] text-ink-soft">
          כל התחברות וכל שינוי במערכת נרשמים כאן עם השם הארגוני של מי שביצע אותם. היומן לקריאה בלבד.
        </p>
      </div>

      {query.isPending ? <Spinner label="טוען את היומן" /> : null}
      {query.isError ? <Banner tone="error">{query.error.message}</Banner> : null}
      {query.isSuccess && entries.length === 0 ? (
        <EmptyState title="היומן ריק">פעולות יופיעו כאן ברגע שמשתמשים יתחברו למערכת.</EmptyState>
      ) : null}

      {entries.length > 0 ? (
        <div className="stone-card overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-start">
            <thead>
              <tr className="border-b border-line bg-surface-2 text-sm text-ink-soft">
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">מתי</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">פעולה</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">מי</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">פרטים</th>
                <th scope="col" className="px-4 py-3 text-start font-display font-semibold">כתובת IP</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{dateFormat.format(new Date(entry.at))}</td>
                  <td className="px-4 py-3 font-semibold">{ACTION_LABELS[entry.action] ?? entry.action}</td>
                  <td className="px-4 py-3">
                    {entry.actorRealName ?? <span className="text-ink-soft">לא מזוהה</span>}
                    {entry.actorRole === 'admin' ? (
                      <span className="ms-2 rounded-full bg-violet-soft px-2 py-0.5 text-xs font-semibold text-violet">
                        מנהל
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{describeDetails(entry)}</td>
                  <td className="px-4 py-3 tabular-nums text-ink-soft" dir="ltr">
                    {entry.ip ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {query.hasNextPage ? (
        <button
          type="button"
          className="btn btn-secondary self-center"
          onClick={() => void query.fetchNextPage()}
          disabled={query.isFetchingNextPage}
        >
          {query.isFetchingNextPage ? <Spinner /> : null}
          טעינת רשומות ישנות יותר
        </button>
      ) : null}
    </div>
  );
}
