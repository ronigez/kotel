import type { AvatarKey } from './avatars.ts';

/** הפעולות שמזכות בנקודות. הניקוד לכל פעולה נשמר בבסיס הנתונים ומנהל יכול לשנות אותו. */
export const POINT_ACTIONS = [
  'request_submitted',
  'request_vote',
  'helpful_comment',
  'discussion_participation',
  'bug_verified',
  'weekly_challenge',
  'admin_adjustment',
] as const;
export type PointAction = (typeof POINT_ACTIONS)[number];

/** טבלת הניקוד הראשונית מהאפיון. משמשת לזריעת בסיס הנתונים בהתקנה ראשונה. */
export const DEFAULT_POINT_RULES: Record<PointAction, { points: number; label: string }> = {
  request_submitted: { points: 10, label: 'הגשת בקשה לקובייה' },
  request_vote: { points: 2, label: 'הצבעה על בקשה' },
  helpful_comment: { points: 10, label: 'תגובה שסומנה כמועילה' },
  discussion_participation: { points: 3, label: 'השתתפות בדיון' },
  bug_verified: { points: 10, label: 'דיווח על תקלה שאומתה' },
  weekly_challenge: { points: 15, label: 'השלמת אתגר שבועי' },
  // תיקון ידני של מנהל. הסכום נקבע בכל תיקון בנפרד, ולכן אין לו ערך קבוע.
  admin_adjustment: { points: 0, label: 'תיקון ניקוד על ידי מנהל' },
};

const ISRAEL_TIME_ZONE = 'Asia/Jerusalem';
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

interface IsraelClock {
  year: number;
  month: number;
  day: number;
  weekday: number;
  /** כמה מילישניות שעון ישראל מקדים את UTC ברגע הזה. */
  offsetMs: number;
}

function israelClock(instant: Date): IsraelClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ISRAEL_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
  }).formatToParts(instant);
  const read = (type: string): string => parts.find((part) => part.type === type)?.value ?? '0';
  const year = Number(read('year'));
  const month = Number(read('month'));
  const day = Number(read('day'));
  const localAsUtc = Date.UTC(year, month - 1, day, Number(read('hour')), Number(read('minute')), Number(read('second')));
  return {
    year,
    month,
    day,
    weekday: WEEKDAY_INDEX[read('weekday')] ?? 0,
    offsetMs: localAsUtc - Math.floor(instant.getTime() / 1000) * 1000,
  };
}

/**
 * תחילת השבוע של טבלת המובילים: יום ראשון בשעה 00:00 לפי שעון ישראל.
 *
 * החישוב לא תלוי באזור הזמן של השרת, ומתחשב במעבר בין שעון קיץ לשעון חורף:
 * ההפרש מ-UTC נבדק בחצות של יום ראשון עצמו, ולא ברגע הנוכחי.
 */
export function startOfIsraelWeek(now: Date): Date {
  const clock = israelClock(now);
  const sundayMidnightAsUtc = Date.UTC(clock.year, clock.month - 1, clock.day - clock.weekday);
  // ניחוש ראשון עם ההפרש הנוכחי, ואז תיקון לפי ההפרש שהיה בתוקף בחצות של יום ראשון.
  const guess = new Date(sundayMidnightAsUtc - clock.offsetMs);
  return new Date(sundayMidnightAsUtc - israelClock(guess).offsetMs);
}

export interface LeaderboardEntryDto {
  position: number;
  /** מזהה המשתמש. משמש רק לזיהוי השורה של המשתמש המחובר. */
  userId: string;
  nickname: string;
  avatarKey: AvatarKey | null;
  rankName: string;
  /** הנקודות שנצברו בשבוע הנוכחי בלבד. */
  weeklyPoints: number;
}

export interface LeaderboardDto {
  weekStart: string;
  entries: LeaderboardEntryDto[];
  /** הנקודות של המשתמש המחובר השבוע, גם אם הוא לא בטבלה. */
  myWeeklyPoints: number;
}
