import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { InquirySummaryDto } from '@kotel/shared';
import { useToast } from '../../components/toast.tsx';
import { Banner, Spinner } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useMe } from '../auth/session.tsx';
import { MyAchievements } from '../community/gamification.tsx';
import { InquiryBadges } from '../inquiries/InquiriesPage.tsx';
import { StatusBadge } from '../requests/parts.tsx';
import { useRequests } from '../requests/queries.ts';
import { Avatar } from './Avatar.tsx';
import { ProfileForm } from './ProfileForm.tsx';
import { RankLadder } from './RankLadder.tsx';

function Card({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="stone-card flex flex-col gap-4 p-6" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-xl font-bold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function MyRequests() {
  const query = useRequests({ sort: 'new', mine: true, limit: 20 });
  if (query.isPending) return <Spinner label="טוען בקשות" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.items.length === 0) return <p className="text-ink-soft">עוד לא הגשת בקשות.</p>;
  return (
    <ul className="divide-y divide-line">
      {query.data.items.map((request) => (
        <li key={request.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
          <Link to={`/requests/${request.id}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">
            {request.title}
          </Link>
          <StatusBadge status={request.status} />
          <span className="text-sm text-ink-soft tabular-nums">{request.voteCount} הצבעות</span>
        </li>
      ))}
    </ul>
  );
}

function MyInquiries() {
  const query = useQuery({ queryKey: ['inquiries', 'mine'], queryFn: () => api.get<InquirySummaryDto[]>('/api/inquiries?mine=1&limit=20') });
  if (query.isPending) return <Spinner label="טוען פניות" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.length === 0) return <p className="text-ink-soft">עוד לא פתחת פניות.</p>;
  return (
    <ul className="divide-y divide-line">
      {query.data.map((inquiry) => (
        <li key={inquiry.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2.5">
          <Link to={`/inquiries/${inquiry.id}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">
            {inquiry.title}
          </Link>
          <InquiryBadges inquiry={inquiry} />
          <span className="text-sm text-ink-soft tabular-nums">{inquiry.commentCount} תגובות</span>
        </li>
      ))}
    </ul>
  );
}

/** האזור האישי: דרגה, הישגים, הבקשות והפניות של המשתמש, ועריכת הכינוי והאווטאר. גלוי רק למשתמש עצמו. */
export function ProfilePage() {
  const me = useMe();
  const toast = useToast();

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold">האזור האישי</h1>

      <section className="stone-card flex flex-col gap-5 p-6" aria-label="הדרגה שלי">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar avatarKey={me.avatarKey} size={72} decorative />
          <div className="min-w-0 flex-1">
            <p className="font-display text-2xl font-bold">{me.nickname}</p>
            <p className="text-ink-soft">
              דרגה {me.rank.level}: <span className="font-semibold text-ink">{me.rank.name}</span> ·{' '}
              <span className="tabular-nums">{me.points}</span> נקודות
            </p>
          </div>
          <Link to={`/users/${me.id}`} className="btn btn-secondary btn-sm">
            כך אחרים רואים אותי
          </Link>
        </div>
        <RankLadder me={me} />
      </section>

      <Card id="my-achievements" title="ההישגים שלי">
        <MyAchievements />
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card id="my-requests" title="הבקשות שלי" action={<Link to="/requests" className="font-semibold text-primary hover:underline">לכל הבקשות</Link>}>
          <MyRequests />
        </Card>
        <Card id="my-inquiries" title="הפניות שלי" action={<Link to="/notifications" className="font-semibold text-primary hover:underline">ההתראות שלי</Link>}>
          <MyInquiries />
        </Card>
      </div>

      <Card id="edit-profile" title="כינוי ואווטאר">
        <p className="-mt-2 text-ink-soft">מחובר כ-{me.realName}. השם הזה מגיע מהמערכת הארגונית ומוצג רק לך ולצוות Flow.</p>
        <ProfileForm me={me} submitLabel="שמירה" onSaved={() => toast.success('הפרופיל נשמר')} />
      </Card>
    </div>
  );
}
