import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BUG_STATUS_LABELS, DEFAULT_HOME_SETTINGS, type ActivityItemDto, type BugRegistryDto, type InquirySummaryDto } from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatRelative } from '../../lib/format.ts';
import { HOME_KEY, type HomeData } from '../admin/OverviewPages.tsx';
import { useMe } from '../auth/session.tsx';
import { WeeklyLeaderboard } from '../community/community.tsx';
import { WeeklyChallenges } from '../community/gamification.tsx';
import { InquiryCard } from '../inquiries/InquiriesPage.tsx';
import { Avatar } from '../profile/Avatar.tsx';
import { RankLadder } from '../profile/RankLadder.tsx';
import { RequestCard } from '../requests/parts.tsx';
import { useRequests } from '../requests/queries.ts';
import { UpdateCard, useUpdates } from '../updates/UpdatesPage.tsx';

const QUICK_ACTIONS = [
  { label: 'בקשה לקובייה חדשה', tone: 'bg-gold-soft text-gold', icon: 'M12 5v14M5 12h14', to: '/requests/new' },
  { label: 'שאלה על קובייה', tone: 'bg-sky-soft text-sky', icon: 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01', to: '/inquiries/new?type=question' },
  { label: 'הצעה לשיפור', tone: 'bg-leaf-soft text-leaf', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.1A6 6 0 0 0 12 3z', to: '/inquiries/new?type=suggestion' },
  { label: 'דיווח על תקלה', tone: 'bg-coral-soft text-coral', icon: 'M12 8v5m0 3.5h.01M10.3 3.9 2.5 17.5a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', to: '/inquiries/new?type=bug' },
];

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="stone-card flex min-w-0 flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const MoreLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="font-semibold text-primary hover:underline">
    {children}
  </Link>
);

function LatestUpdates() {
  const query = useUpdates(new URLSearchParams({ limit: '3' }));
  if (query.isPending) return <Spinner label="טוען עדכונים" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.items.length === 0) {
    return <EmptyState title="עדיין אין עדכונים">כאן יופיעו קוביות חדשות, שדרוגים והודעות מצוות Flow.</EmptyState>;
  }
  return (
    <ul className="flex flex-col gap-4">
      {query.data.items.map((update) => (
        <li key={update.id}>
          <UpdateCard update={update} compact />
        </li>
      ))}
    </ul>
  );
}

function TopRequests() {
  const query = useRequests({ sort: 'top', limit: 4 });
  if (query.isPending) return <Spinner label="טוען בקשות" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.items.length === 0) {
    return (
      <EmptyState
        title="עדיין אין בקשות"
        action={
          <Link to="/requests/new" className="btn btn-primary btn-sm mt-2">
            הגשת הבקשה הראשונה
          </Link>
        }
      >
        חסרה לך קובייה ב-Flow? זה המקום לבקש אותה.
      </EmptyState>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {query.data.items.map((request) => (
        <li key={request.id}>
          <RequestCard request={request} />
        </li>
      ))}
    </ul>
  );
}

function OpenBugs() {
  const query = useQuery({
    queryKey: ['bugs', 'home'],
    queryFn: () => api.get<BugRegistryDto>('/api/bugs?filter=open&limit=4'),
  });
  if (query.isPending) return <Spinner label="טוען תקלות פתוחות" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;

  return (
    <div className="flex flex-col gap-3">
      <p className="font-display text-2xl font-extrabold tabular-nums">{query.data.total} תקלות פתוחות</p>
      {query.data.items.length === 0 ? (
        <EmptyState title="אין תקלות פתוחות">דיווחי תקלות פתוחים יופיעו כאן.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {query.data.items.map((bug) => (
            <li key={bug.id} className="flex flex-wrap items-center justify-between gap-2">
              <Link to={`/inquiries/${bug.id}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">
                {bug.title}
              </Link>
              <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                {BUG_STATUS_LABELS[bug.status]}
              </span>
              {bug.visibility === 'public' ? (
                <span className="shrink-0 rounded-full bg-leaf-soft px-2 py-0.5 text-xs font-semibold text-leaf">
                  חשופה לציבור
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HotDiscussions() {
  const query = useQuery({ queryKey: ['inquiries', 'hot'], queryFn: () => api.get<InquirySummaryDto[]>('/api/inquiries/hot') });
  if (query.isPending) return <Spinner label="טוען דיונים" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.length === 0) {
    return <EmptyState title="עדיין אין דיונים השבוע">שאלה או הצעה שיגיבו עליה תופיע כאן.</EmptyState>;
  }
  return (
    <ul className="flex flex-col gap-4">
      {query.data.map((inquiry) => (
        <li key={inquiry.id}>
          <InquiryCard inquiry={inquiry} compact />
        </li>
      ))}
    </ul>
  );
}

const ACTIVITY_LABELS: Record<ActivityItemDto['kind'], string> = {
  request: 'בקשה חדשה לקובייה',
  inquiry: 'פנייה חדשה',
  bug: 'עדכון תקלה',
  update: 'עדכון מצוות Flow',
  comment: 'תגובה חדשה',
};

function RecentActivity({ items }: { items: ActivityItemDto[] }) {
  if (items.length === 0) return <EmptyState title="עוד אין פעילות">בקשות, פניות ועדכונים חדשים יופיעו כאן.</EmptyState>;
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="flex gap-3">
          <span aria-hidden="true" className="mt-2 h-2.5 w-2.5 shrink-0 rounded-[2px] bg-line-strong" />
          <div className="min-w-0">
            <p className="text-sm text-ink-soft">
              {item.label ?? ACTIVITY_LABELS[item.kind]} · <time dateTime={item.at}>{formatRelative(item.at)}</time>
            </p>
            <Link to={item.link} className="block truncate font-semibold hover:underline">
              {item.title}
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** עמוד הבית: כרטיס אישי, פעולות מהירות, והאזורים שמנהל Flow בחר להציג. */
export function HomePage() {
  const me = useMe();
  const home = useQuery({ queryKey: HOME_KEY, queryFn: () => api.get<HomeData>('/api/home') });
  // עד שההגדרות נטענות מוצגים כל האזורים, כדי שהעמוד לא יקפוץ.
  const show = home.data?.sections ?? DEFAULT_HOME_SETTINGS;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold">שלום, {me.nickname}</h1>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="stone-card flex flex-col gap-5 p-5" aria-label="הכרטיס שלי">
          <div className="flex items-center gap-4">
            <Avatar avatarKey={me.avatarKey} size={76} decorative />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-2xl font-bold">{me.nickname}</p>
              <p className="text-ink-soft">
                דרגה {me.rank.level}: <span className="font-semibold text-ink">{me.rank.name}</span>
              </p>
            </div>
            <div className="rounded-lg bg-gold-soft px-4 py-2 text-center">
              <p className="font-display text-2xl font-extrabold tabular-nums text-gold">{me.points}</p>
              <p className="text-sm font-semibold text-gold">נקודות</p>
            </div>
          </div>
          <RankLadder me={me} />
          <Link to="/profile" className="btn btn-secondary btn-sm self-start">
            האזור האישי
          </Link>
        </section>

        <Section title="מה תרצו לעשות?">
          <div className="grid gap-3 sm:grid-cols-2">
            {QUICK_ACTIONS.map((action) => (
              <Link
                key={action.label}
                to={action.to}
                className="flex items-center gap-3 rounded-lg border border-line-strong bg-surface p-3 shadow-[0_3px_0_var(--line-strong)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
              >
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${action.tone}`}>
                  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
                    <path d={action.icon} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="min-w-0 flex-1 font-display font-semibold">{action.label}</span>
              </Link>
            ))}
          </div>
        </Section>
      </div>

      {show.updates ? (
        <Section title="מה חדש ב-Flow?" action={<MoreLink to="/updates">לכל העדכונים</MoreLink>}>
          <LatestUpdates />
        </Section>
      ) : null}

      <Section title="תקלות פתוחות" action={<MoreLink to="/bugs">למאגר התקלות</MoreLink>}>
        <OpenBugs />
      </Section>

      {show.topRequests || show.leaderboard || show.challenges ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          {show.topRequests ? (
            <Section title="הבקשות המבוקשות" action={<MoreLink to="/requests">לכל הבקשות</MoreLink>}>
              <TopRequests />
            </Section>
          ) : null}
          <div className="flex min-w-0 flex-col gap-6">
            {show.challenges ? (
              <Section title="אתגרי השבוע">
                <WeeklyChallenges />
              </Section>
            ) : null}
            {show.leaderboard ? (
              <Section title="מובילי השבוע">
                <WeeklyLeaderboard />
              </Section>
            ) : null}
          </div>
        </div>
      ) : null}

      {show.hotDiscussions || show.recentActivity ? (
        <div className="grid items-start gap-6 md:grid-cols-2">
          {show.hotDiscussions ? (
            <Section title="הדיונים החמים" action={<MoreLink to="/inquiries">לכל הפניות</MoreLink>}>
              <HotDiscussions />
            </Section>
          ) : null}
          {show.recentActivity ? (
            <Section title="פעילות אחרונה">
              {home.isPending ? <Spinner /> : home.isError ? <Banner tone="error">{home.error.message}</Banner> : <RecentActivity items={home.data.activity} />}
            </Section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
