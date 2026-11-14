import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import type { AchievementDto, AchievementKey, ChallengeDto, PublicProfileDto } from '@kotel/shared';
import { Banner, EmptyState, Spinner } from '../../components/ui.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { Avatar } from '../profile/Avatar.tsx';

/* ------------------------------ אתגרים ------------------------------ */

/** אתגרי השבוע, עם ההתקדמות של המשתמש. ההתקדמות מחושבת בשרת מהפעילות האמיתית. */
export function WeeklyChallenges() {
  const query = useQuery({ queryKey: ['challenges'], queryFn: () => api.get<ChallengeDto[]>('/api/challenges'), staleTime: 30_000 });
  if (query.isPending) return <Spinner label="טוען אתגרים" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  if (query.data.length === 0) return <EmptyState title="אין אתגרים השבוע">אתגרים חדשים יופיעו כאן כשצוות Flow יפרסם אותם.</EmptyState>;

  return (
    <ul className="flex flex-col gap-3">
      {query.data.map((challenge) => {
        const percent = Math.round((challenge.progress / challenge.target) * 100);
        return (
          <li key={challenge.id} className={`rounded-lg border p-3 ${challenge.completed ? 'border-leaf/40 bg-leaf-soft' : 'border-line bg-surface-2'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display font-semibold">{challenge.title}</p>
                {challenge.description ? <p className="text-sm text-ink-soft">{challenge.description}</p> : null}
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${challenge.completed ? 'bg-leaf text-white' : 'bg-gold-soft text-gold'}`}>
                {challenge.completed ? 'הושלם' : `+${challenge.bonusPoints}`}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div
                className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface shadow-[inset_0_1px_2px_var(--edge-dark)]"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={challenge.target}
                aria-valuenow={challenge.progress}
                aria-label={`התקדמות באתגר ${challenge.title}`}
              >
                <div className={`h-full rounded-full ${challenge.completed ? 'bg-leaf' : 'bg-primary'}`} style={{ width: `${percent}%` }} />
              </div>
              <span className="text-sm font-semibold tabular-nums">
                {challenge.progress} מתוך {challenge.target}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------ הישגים ------------------------------ */

const MEDAL_ICONS: Record<AchievementKey, string> = {
  first_request: 'M5 14h14v5H5zm2-5h10v5H7zm2-5h6v5H9z',
  idea_king: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.1A6 6 0 0 0 12 3z',
  top_commenter: 'M4 5h16v11H9l-5 4z',
  community_helper: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
  cube_king: 'M4 18h16l1-10-5 4-4-7-4 7-5-4z',
  weekly_cannon: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
};

/** רשימת ההישגים. הישג שעוד לא הושג מוצג אפור, עם התנאי לקבלתו. */
export function AchievementsGrid({ achievements }: { achievements: AchievementDto[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {achievements.map((achievement) => {
        const earned = achievement.awardedAt !== null;
        return (
          <li key={achievement.key} className={`flex items-center gap-3 rounded-lg border p-3 ${earned ? 'border-gold/40 bg-gold-soft' : 'border-line bg-surface-2 opacity-70'}`}>
            <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${earned ? 'bg-gold-fill text-[#3a2a05]' : 'bg-surface text-ink-soft'}`}>
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <path d={MEDAL_ICONS[achievement.key]} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="font-display font-semibold">
                {achievement.name}
                <span className="sr-only">{earned ? ' (הושג)' : ' (עוד לא הושג)'}</span>
              </p>
              <p className="text-sm text-ink-soft">{achievement.description}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function MyAchievements() {
  const query = useQuery({ queryKey: ['achievements'], queryFn: () => api.get<AchievementDto[]>('/api/achievements') });
  if (query.isPending) return <Spinner label="טוען הישגים" />;
  if (query.isError) return <Banner tone="error">{query.error.message}</Banner>;
  return <AchievementsGrid achievements={query.data} />;
}

/* --------------------------- פרופיל ציבורי --------------------------- */

const memberSince = new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric' });

/** הכרטיס הציבורי של משתמש: כינוי, אווטאר, דרגה והישגים. השם האמיתי לא מוצג ולא נשלח. */
export function PublicProfilePage() {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['profile', id], queryFn: () => api.get<PublicProfileDto>(`/api/users/${id}/profile`) });

  if (query.isPending) return <Spinner label="טוען את הפרופיל" />;
  if (query.isError) {
    return query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400) ? (
      <EmptyState
        title="המשתמש לא נמצא"
        action={
          <Link to="/" className="btn btn-secondary btn-sm mt-2">
            חזרה לעמוד הבית
          </Link>
        }
      />
    ) : (
      <Banner tone="error">{query.error.message}</Banner>
    );
  }
  const profile = query.data;
  const earned = profile.achievements.filter((achievement) => achievement.awardedAt !== null).length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <section className="stone-card flex flex-wrap items-center gap-5 p-6">
        <Avatar avatarKey={profile.avatarKey} size={96} decorative />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-3xl font-extrabold">
            {profile.nickname}
            {profile.isTeam ? <span className="rounded-full bg-violet-soft px-3 py-0.5 text-base font-semibold text-violet">צוות Flow</span> : null}
          </h1>
          <p className="mt-1 text-ink-soft">
            דרגה {profile.rank.level}: <span className="font-semibold text-ink">{profile.rank.name}</span>
          </p>
          <p className="text-sm text-ink-soft">בכותל מאז {memberSince.format(new Date(profile.memberSince))}</p>
        </div>
        <div className="rounded-lg bg-gold-soft px-5 py-3 text-center">
          <p className="font-display text-3xl font-extrabold tabular-nums text-gold">{profile.points}</p>
          <p className="text-sm font-semibold text-gold">נקודות</p>
        </div>
      </section>

      <section className="stone-card flex flex-col gap-4 p-6" aria-labelledby="public-achievements">
        <h2 id="public-achievements" className="text-xl font-bold">
          הישגים ({earned} מתוך {profile.achievements.length})
        </h2>
        <AchievementsGrid achievements={profile.achievements} />
      </section>
    </div>
  );
}
