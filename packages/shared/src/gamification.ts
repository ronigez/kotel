import { z } from 'zod';
import type { AvatarKey } from './avatars.ts';
import type { Rank } from './ranks.ts';
import type { PointAction } from './points.ts';
import type { Role } from './roles.ts';

/* ------------------------- אתגרים שבועיים ------------------------- */

/**
 * מה האתגר סופר. ההתקדמות מחושבת מהפעילות של המשתמש בשבוע הנוכחי,
 * ולכן אי אפשר "לסמן" אתגר בלי לבצע אותו באמת.
 */
export const CHALLENGE_METRICS = [
  'votes_cast',
  'requests_submitted',
  'suggestions_submitted',
  'threads_joined',
  'helpful_received',
  'bugs_verified',
] as const;
export type ChallengeMetric = (typeof CHALLENGE_METRICS)[number];

export const CHALLENGE_METRIC_LABELS: Record<ChallengeMetric, string> = {
  votes_cast: 'הצבעות על בקשות',
  requests_submitted: 'בקשות לקוביות שהוגשו',
  suggestions_submitted: 'הצעות לשיפור שהוגשו',
  threads_joined: 'דיונים שהשתתפת בהם',
  helpful_received: 'תגובות שלך שסומנו כמועילות',
  bugs_verified: 'דיווחי תקלות שאומתו',
};

export const challengeInputSchema = z.object({
  title: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(3, 'צריך לתת שם לאתגר').max(80)),
  description: z
    .string()
    .optional()
    .transform((value) => (value ?? '').trim())
    .pipe(z.string().max(300)),
  metric: z.enum(CHALLENGE_METRICS, { error: 'צריך לבחור מה האתגר סופר' }),
  target: z.coerce.number().int().min(1, 'היעד צריך להיות 1 לפחות').max(100),
  isActive: z.boolean().default(true),
});
export type ChallengeInput = z.infer<typeof challengeInputSchema>;

export interface ChallengeDto {
  id: number;
  title: string;
  description: string;
  metric: ChallengeMetric;
  target: number;
  isActive: boolean;
  /** ההתקדמות של המשתמש המחובר השבוע. */
  progress: number;
  completed: boolean;
  bonusPoints: number;
}

/* ------------------------------ הישגים ------------------------------ */

export const ACHIEVEMENT_KEYS = [
  'first_request',
  'idea_king',
  'top_commenter',
  'community_helper',
  'cube_king',
  'weekly_cannon',
] as const;
export type AchievementKey = (typeof ACHIEVEMENT_KEYS)[number];

/** ברירת המחדל לשמות ולתיאורים. מנהל יכול לשנות אותם. התנאי לכל הישג קבוע בקוד. */
export const DEFAULT_ACHIEVEMENTS: Record<AchievementKey, { name: string; description: string }> = {
  first_request: { name: 'האבן הראשונה', description: 'הגשת את הבקשה הראשונה שלך לקובייה' },
  idea_king: { name: 'מלך הרעיונות', description: 'הגשת 5 בקשות לקוביות' },
  top_commenter: { name: 'המגיב המצטיין', description: 'כתבת 20 תגובות בדיונים' },
  community_helper: { name: 'אלוף העזרה לקהילה', description: '5 תגובות שלך סומנו כמועילות' },
  cube_king: { name: 'מלך הקוביות', description: 'קובייה שביקשת הפכה לזמינה לשימוש' },
  weekly_cannon: { name: 'תותח השבוע', description: 'סיימת שבוע במקום הראשון בטבלת המובילים' },
};

export interface AchievementDto {
  key: AchievementKey;
  name: string;
  description: string;
  /** מתי המשתמש קיבל את ההישג. null אם עוד לא. */
  awardedAt: string | null;
}

export const achievementInputSchema = z.object({
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(2).max(40)),
  description: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(2).max(200)),
});

/* --------------------------- פרופיל ציבורי --------------------------- */

export interface PublicProfileDto {
  id: string;
  nickname: string;
  avatarKey: AvatarKey | null;
  rank: Rank;
  points: number;
  isTeam: boolean;
  achievements: AchievementDto[];
  memberSince: string;
}

/* ------------------------------ ניהול ------------------------------ */

export const pointRulesInputSchema = z.object({
  rules: z
    .array(z.object({ action: z.string().min(1), points: z.coerce.number().int().min(0).max(1000) }))
    .min(1),
});

export interface PointRuleDto {
  action: PointAction;
  label: string;
  points: number;
}

export const ranksInputSchema = z
  .object({
    ranks: z
      .array(
        z.object({
          level: z.coerce.number().int().min(1).max(50),
          name: z
            .string()
            .transform((value) => value.trim())
            .pipe(z.string().min(2, 'צריך לתת שם לדרגה').max(40)),
          minPoints: z.coerce.number().int().min(0).max(1_000_000),
        }),
      )
      .min(2),
  })
  .superRefine((value, context) => {
    const sorted = [...value.ranks].sort((a, b) => a.level - b.level);
    if (sorted[0]!.minPoints !== 0) {
      context.addIssue({ code: 'custom', path: ['ranks'], message: 'הדרגה הראשונה חייבת להתחיל מ-0 נקודות' });
    }
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index]!.minPoints <= sorted[index - 1]!.minPoints) {
        context.addIssue({
          code: 'custom',
          path: ['ranks'],
          message: `הסף של דרגה ${sorted[index]!.level} צריך להיות גבוה מהסף של הדרגה שלפניה`,
        });
        break;
      }
    }
  });

/** האזורים בעמוד הבית שמנהל יכול להציג או להסתיר. */
export const HOME_SECTIONS = ['updates', 'topRequests', 'hotDiscussions', 'leaderboard', 'challenges', 'recentActivity'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

export const HOME_SECTION_LABELS: Record<HomeSection, string> = {
  updates: 'מה חדש ב-Flow?',
  topRequests: 'הבקשות המבוקשות',
  hotDiscussions: 'הדיונים החמים',
  leaderboard: 'מובילי השבוע',
  challenges: 'אתגרי השבוע',
  recentActivity: 'פעילות אחרונה',
};

export type HomeSettingsDto = Record<HomeSection, boolean>;

export const DEFAULT_HOME_SETTINGS: HomeSettingsDto = {
  updates: true,
  topRequests: true,
  hotDiscussions: true,
  leaderboard: true,
  challenges: true,
  recentActivity: true,
};

export const homeSettingsSchema = z.object(
  Object.fromEntries(HOME_SECTIONS.map((section) => [section, z.boolean()])) as Record<HomeSection, z.ZodBoolean>,
);

export interface AdminUserDto {
  id: string;
  realName: string;
  email: string | null;
  nickname: string | null;
  avatarKey: AvatarKey | null;
  role: Role;
  isActive: boolean;
  excludedFromLeaderboard: boolean;
  points: number;
  rankName: string;
  requestCount: number;
  commentCount: number;
  createdAt: string;
  lastLoginAt: string | null;
}

export const adminUserUpdateSchema = z.object({
  isActive: z.boolean().optional(),
  excludedFromLeaderboard: z.boolean().optional(),
  /** מינוי או הסרת מנהל מתוך האפליקציה. */
  role: z.enum(['user', 'admin']).optional(),
  /** מאפס את הכינוי. המשתמש יתבקש לבחור כינוי חדש בכניסה הבאה. */
  resetNickname: z.literal(true).optional(),
});

export const pointsAdjustmentSchema = z.object({
  delta: z.coerce
    .number()
    .int()
    .min(-10_000)
    .max(10_000)
    .refine((value) => value !== 0, 'צריך להזין מספר נקודות שונה מאפס'),
  reason: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(5, 'צריך לכתוב סיבה לתיקון הניקוד').max(300)),
});

export interface StatsDto {
  users: { total: number; activeThisWeek: number; onboarded: number };
  requests: { total: number; byStatus: Record<string, number>; votes: number };
  inquiries: { total: number; open: number; byType: Record<string, number> };
  comments: { total: number; thisWeek: number };
  reports: { open: number };
  topRequests: { id: number; title: string; voteCount: number; status: string }[];
  /** פעילות יומית בשבועיים האחרונים: בקשות, פניות ותגובות. */
  daily: { date: string; requests: number; inquiries: number; comments: number }[];
}

/** פריט ב"פעילות אחרונה" בעמוד הבית. בלי זהות של אף משתמש. */
export interface ActivityItemDto {
  kind: 'request' | 'inquiry' | 'bug' | 'update' | 'comment';
  id: number;
  title: string;
  link: string;
  at: string;
  label?: string;
}
