/** דרגה במערכת המשחקיות. הספים נשמרים בבסיס הנתונים ומנהל יכול לשנות אותם. */
export interface Rank {
  level: number;
  name: string;
  minPoints: number;
}

/** ברירת המחדל מהאפיון. משמשת לזריעת בסיס הנתונים בהתקנה ראשונה. */
export const DEFAULT_RANKS: readonly Rank[] = [
  { level: 1, name: 'אבן קטנה', minPoints: 0 },
  { level: 2, name: 'חוצב מתחיל', minPoints: 20 },
  { level: 3, name: 'סותת קוביות', minPoints: 50 },
  { level: 4, name: 'בנאי מתחיל', minPoints: 90 },
  { level: 5, name: 'ארכיטקט הכותל', minPoints: 140 },
  { level: 6, name: 'מוח Flow', minPoints: 200 },
  { level: 7, name: 'אשף הקוביות', minPoints: 280 },
  { level: 8, name: 'מלך הקוביות', minPoints: 370 },
  { level: 9, name: 'אגדת Flow', minPoints: 480 },
  { level: 10, name: 'שומר הכותל', minPoints: 650 },
  { level: 11, name: 'שליט הזרימה', minPoints: 850 },
  { level: 12, name: 'אלוף האולימפוס של Flow', minPoints: 1100 },
];

export interface RankProgress {
  current: Rank;
  /** הדרגה הבאה, או null כשהמשתמש בדרגה הגבוהה ביותר. */
  next: Rank | null;
  /** כמה נקודות חסרות לדרגה הבאה. 0 בדרגה הגבוהה ביותר. */
  pointsToNext: number;
  /** התקדמות בתוך הדרגה הנוכחית, בין 0 ל-1. */
  progress: number;
}

/**
 * מחשב את הדרגה ואת ההתקדמות לפי ניקוד מצטבר.
 *
 * `highestLevelReached` מממש את הכלל "דרגה שהושגה לא יורדת": אם מנהל העלה
 * את הספים אחרי שהמשתמש הגיע לדרגה, המשתמש נשאר בדרגה שכבר השיג.
 */
export function computeRankProgress(
  points: number,
  ranks: readonly Rank[],
  highestLevelReached = 1,
): RankProgress {
  if (ranks.length === 0) {
    throw new Error('רשימת הדרגות ריקה');
  }
  const sorted = [...ranks].sort((a, b) => a.level - b.level);
  const safePoints = Math.max(0, Math.floor(points));

  let byPoints = sorted[0]!;
  for (const rank of sorted) {
    if (safePoints >= rank.minPoints) byPoints = rank;
  }
  const byHistory = sorted.find((rank) => rank.level === highestLevelReached);
  const current = byHistory && byHistory.level > byPoints.level ? byHistory : byPoints;

  const next = sorted.find((rank) => rank.level > current.level) ?? null;
  if (!next) {
    return { current, next: null, pointsToNext: 0, progress: 1 };
  }
  const span = next.minPoints - current.minPoints;
  const done = Math.min(Math.max(safePoints - current.minPoints, 0), Math.max(span, 0));
  return {
    current,
    next,
    pointsToNext: Math.max(next.minPoints - safePoints, 0),
    progress: span > 0 ? done / span : 1,
  };
}
