import type { MeDto } from '@kotel/shared';

const TOTAL_LEVELS = 12;

/**
 * הדרגה של המשתמש כקיר קטן של 12 אבנים: אבן לכל דרגה, והאבנים שהושגו מוארות.
 * מתחתיו מד התקדמות לדרגה הבאה.
 */
export function RankLadder({ me }: { me: MeDto }) {
  const percent = Math.round(me.rankProgress * 100);
  return (
    <div className="flex flex-col gap-3">
      <div
        className="grid grid-cols-12 gap-1"
        role="img"
        aria-label={`דרגה ${me.rank.level} מתוך ${TOTAL_LEVELS}: ${me.rank.name}`}
      >
        {Array.from({ length: TOTAL_LEVELS }, (_, index) => {
          const level = index + 1;
          const reached = level <= me.rank.level;
          const isCurrent = level === me.rank.level;
          return (
            <span
              key={level}
              className={`h-3.5 rounded-[3px] ${
                reached ? 'bg-gold-fill shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)]' : 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]'
              } ${isCurrent ? 'outline-2 outline-offset-1 outline-gold' : ''}`}
            />
          );
        })}
      </div>

      {me.nextRank ? (
        <div className="flex flex-col gap-1.5">
          <div
            className="h-2.5 overflow-hidden rounded-full bg-surface-2 shadow-[inset_0_1px_2px_var(--edge-dark)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="התקדמות לדרגה הבאה"
          >
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
          </div>
          <p className="text-ink-soft">
            עוד <strong className="font-semibold text-ink tabular-nums">{me.pointsToNextRank}</strong> נקודות לדרגה{' '}
            <strong className="font-semibold text-ink">{me.nextRank.name}</strong>
          </p>
        </div>
      ) : (
        <p className="font-semibold text-gold">הגעת לדרגה הגבוהה ביותר בכותל</p>
      )}
    </div>
  );
}
