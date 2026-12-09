import type { AvatarKey } from './avatars.ts';
import type { Rank } from './ranks.ts';
import type { Role } from './roles.ts';

/** קודי שגיאה שהשרת מחזיר. הממשק מחליט לפיהם איך להגיב. */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'SESSION_EXPIRED',
  'FORBIDDEN',
  'CSRF_INVALID',
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'LIMIT_REACHED',
  'LOGIN_FAILED',
  'ACCOUNT_DISABLED',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    /** שגיאות לפי שדה, כשהוולידציה נכשלה. */
    fields?: Record<string, string>;
  };
}

export type AuthMode = 'oidc' | 'dev' | 'setup';

export interface DevPersonaDto {
  id: string;
  displayName: string;
  role: Role;
  description: string;
}

export interface AuthConfigDto {
  mode: AuthMode;
  /** משתמשי הדמה של מצב הפיתוח. ריק תמיד כשההזדהות היא OIDC. */
  devPersonas: DevPersonaDto[];
  /** True when data is stored only in process memory and will be lost on restart. */
  temporaryStorage: boolean;
}

/** המשתמש המחובר, כפי שהוא רואה את עצמו. */
export interface MeDto {
  id: string;
  /** השם הארגוני. מוחזר רק למשתמש עצמו ולמנהלים, לעולם לא למשתמשים אחרים. */
  realName: string;
  nickname: string | null;
  avatarKey: AvatarKey | null;
  role: Role;
  points: number;
  rank: Rank;
  nextRank: Rank | null;
  pointsToNextRank: number;
  rankProgress: number;
  /** true עד שהמשתמש בוחר כינוי ואווטאר. */
  needsOnboarding: boolean;
  /** המשתמש משויך כבעלים של קובייה אחת לפחות. */
  ownsCubes: boolean;
  /** נשלח בכותרת x-csrf-token בכל בקשה שמשנה נתונים. */
  csrfToken: string;
}

export interface LogoutDto {
  /** כתובת ההתנתקות אצל ספק ההזדהות, אם יש כזו. */
  redirectUrl: string | null;
}

export interface AuditEntryDto {
  id: string;
  at: string;
  action: string;
  actorId: string | null;
  actorRealName: string | null;
  actorRole: Role | null;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
}

export interface AuditPageDto {
  items: AuditEntryDto[];
  /** מועבר כפרמטר before כדי לקבל את העמוד הבא. null כשאין עוד. */
  nextCursor: string | null;
}
