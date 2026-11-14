import { z } from 'zod';
import type { AvatarKey } from './avatars.ts';

/** סטטוסים של בקשה לקובייה, לפי סדר הטיפול. */
export const REQUEST_STATUSES = ['new', 'reviewing', 'approved', 'in_development', 'available', 'rejected'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  new: 'חדשה',
  reviewing: 'בבחינה',
  approved: 'אושרה לפיתוח',
  in_development: 'בפיתוח',
  available: 'זמינה לשימוש',
  rejected: 'נדחתה',
};

/** סטטוסים שבהם הבקשה עדיין פתוחה להצבעות. אחרי שקובייה זמינה או נדחתה אין טעם להצביע. */
export const VOTABLE_STATUSES: readonly RequestStatus[] = ['new', 'reviewing', 'approved', 'in_development'];

/** סטטוסים שבהם המגיש עדיין יכול לערוך. אחרי אישור לפיתוח רק מנהל משנה את הבקשה. */
export const AUTHOR_EDITABLE_STATUSES: readonly RequestStatus[] = ['new', 'reviewing'];

/** המגיש יכול למחוק את הבקשה שלו רק לפני שצוות Flow התחיל לטפל בה. */
export const AUTHOR_DELETABLE_STATUSES: readonly RequestStatus[] = ['new'];

/** כמה בקשות משתמש יכול להגיש ביממה. מונע הצפה וצבירת נקודות מלאכותית. */
export const MAX_REQUESTS_PER_DAY = 5;

const trimmed = (label: string, min: number, max: number) =>
  z
    .string({ error: `צריך למלא את השדה "${label}"` })
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(1, `צריך למלא את השדה "${label}"`)
        .min(min, `"${label}" צריך להכיל לפחות ${min} תווים`)
        .max(max, `"${label}" יכול להכיל עד ${max} תווים`),
    );

const optionalText = (label: string, max: number) =>
  z
    .string()
    .optional()
    .transform((value) => (value ?? '').trim())
    .pipe(z.string().max(max, `"${label}" יכול להכיל עד ${max} תווים`));

export const REQUEST_LIMITS = {
  title: { min: 3, max: 80 },
  description: { min: 10, max: 400 },
  need: { min: 10, max: 1500 },
  optional: { max: 1500 },
} as const;

export const requestInputSchema = z.object({
  title: trimmed('שם הקובייה', REQUEST_LIMITS.title.min, REQUEST_LIMITS.title.max),
  description: trimmed('תיאור קצר', REQUEST_LIMITS.description.min, REQUEST_LIMITS.description.max),
  /** הצורך הוא שדה חובה, כדי שצוות Flow יבין את הערך של הבקשה. */
  need: trimmed('הצורך', REQUEST_LIMITS.need.min, REQUEST_LIMITS.need.max),
  importance: optionalText('למה זה חשוב לך', REQUEST_LIMITS.optional.max),
  benefit: optionalText('איך זה יעזור לאחרים', REQUEST_LIMITS.optional.max),
  extra: optionalText('מידע נוסף', REQUEST_LIMITS.optional.max),
});
export type RequestInput = z.infer<typeof requestInputSchema>;

export const REQUEST_SORTS = ['top', 'new'] as const;
export type RequestSort = (typeof REQUEST_SORTS)[number];

export const requestListQuerySchema = z.object({
  sort: z.enum(REQUEST_SORTS).default('top'),
  status: z.enum(REQUEST_STATUSES).optional(),
  q: z
    .string()
    .max(80)
    .optional()
    .transform((value) => value?.trim() || undefined),
  mine: z
    .enum(['1', 'true'])
    .optional()
    .transform((value) => value !== undefined),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const changeStatusSchema = z
  .object({
    status: z.enum(REQUEST_STATUSES, { error: 'צריך לבחור סטטוס' }),
    note: optionalText('הסבר', 1000),
  })
  .refine((value) => value.status !== 'rejected' || value.note.length >= 5, {
    path: ['note'],
    message: 'כשדוחים בקשה צריך להסביר למה',
  });
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;

export const mergeRequestSchema = z.object({
  targetId: z.coerce.number({ error: 'צריך להזין את מספר הבקשה' }).int().positive('צריך להזין את מספר הבקשה'),
});

/** זהות המגיש. מוחזרת רק למנהלי Flow. משתמשים רגילים לא רואים מי הגיש בקשה. */
export interface RequestAuthorDto {
  id: string;
  realName: string;
  nickname: string | null;
  avatarKey: AvatarKey | null;
}

export interface RequestSummaryDto {
  id: number;
  title: string;
  description: string;
  status: RequestStatus;
  voteCount: number;
  createdAt: string;
  hasVoted: boolean;
  isMine: boolean;
  canVote: boolean;
  /** קיים רק בתשובה למנהל. */
  author?: RequestAuthorDto;
}

export interface RequestListDto {
  items: RequestSummaryDto[];
  total: number;
}

export interface StatusChangeDto {
  from: RequestStatus | null;
  to: RequestStatus;
  note: string | null;
  at: string;
}

export interface RequestRevisionDto {
  at: string;
  editedByAdmin: boolean;
  /** השדות כפי שהיו לפני העריכה. */
  before: Partial<RequestInput>;
}

export interface RequestDetailDto extends RequestSummaryDto {
  need: string;
  importance: string;
  benefit: string;
  extra: string;
  statusNote: string | null;
  updatedAt: string;
  history: StatusChangeDto[];
  canEdit: boolean;
  canDelete: boolean;
  /** אם הבקשה אוחדה לבקשה אחרת, זה המספר שלה. */
  mergedIntoId: number | null;
  /** קיים רק בתשובה למנהל. */
  revisions?: RequestRevisionDto[];
}

export interface SimilarRequestDto {
  id: number;
  title: string;
  status: RequestStatus;
  voteCount: number;
}

export interface VoteResultDto {
  voteCount: number;
  hasVoted: boolean;
  /** כמה נקודות נוספו (חיובי) או ירדו (שלילי) בעקבות הפעולה. */
  pointsDelta: number;
}
