import { z } from 'zod';
import type { AvatarKey } from './avatars.ts';

/* ------------------------------ פניות ------------------------------ */

export const INQUIRY_TYPES = ['question', 'suggestion', 'bug'] as const;
export type InquiryType = (typeof INQUIRY_TYPES)[number];

export const INQUIRY_TYPE_LABELS: Record<InquiryType, string> = {
  question: 'שאלה על קובייה',
  suggestion: 'הצעה לשיפור',
  bug: 'דיווח על תקלה',
};

export const INQUIRY_VISIBILITIES = ['public', 'private'] as const;
export type InquiryVisibility = (typeof INQUIRY_VISIBILITIES)[number];

/** ברירת המחדל מהאפיון: שאלות והצעות ציבוריות, דיווחי תקלות פרטיים. */
export const DEFAULT_VISIBILITY: Record<InquiryType, InquiryVisibility> = {
  question: 'public',
  suggestion: 'public',
  bug: 'private',
};

export const INQUIRY_STATUSES = ['open', 'answered', 'closed'] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = {
  open: 'פתוחה',
  answered: 'נענתה',
  closed: 'סגורה',
};

export const BUG_STATUSES = ['new', 'in_progress', 'awaiting_verification', 'resolved', 'closed'] as const;
export type BugStatus = (typeof BUG_STATUSES)[number];

export const BUG_STATUS_LABELS: Record<BugStatus, string> = {
  new: 'חדשה',
  in_progress: 'בטיפול',
  awaiting_verification: 'נפתרה – ממתינה לאימות',
  resolved: 'נפתרה',
  closed: 'נסגרה',
};

/** הסטטוסים שבעל קובייה רשאי לקבוע. "נפתרה" נקבעת באימות הפתרון, ו"נסגרה" על ידי מנהל. */
export const OWNER_BUG_STATUSES = ['new', 'in_progress', 'awaiting_verification'] as const satisfies readonly BugStatus[];

export const BUG_REGISTRY_FILTERS = ['open', 'all', 'public', 'private', 'resolved'] as const;
export type BugRegistryFilter = (typeof BUG_REGISTRY_FILTERS)[number];
export const bugRegistryQuerySchema = z.object({
  filter: z.enum(BUG_REGISTRY_FILTERS).default('open'),
  q: z.string().max(100).optional().transform((value) => value?.trim() || undefined),
  status: z.enum(BUG_STATUSES).optional(),
  visibility: z.enum(INQUIRY_VISIBILITIES).optional(),
  authorId: z.uuid().optional(),
  cubeId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type BugRegistryQuery = z.infer<typeof bugRegistryQuerySchema>;

/** כמה תגובות בשבוע הופכות פנייה ל"דיון חם". */
export const HOT_DISCUSSION_THRESHOLD = 5;
export const MAX_INQUIRIES_PER_DAY = 10;

const text = (label: string, min: number, max: number) =>
  z
    .string({ error: `צריך למלא את השדה "${label}"` })
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        // שדה ריק מקבל הודעה פשוטה. הודעה על אורך מינימלי מוצגת רק כשכבר נכתב משהו.
        .min(1, `צריך למלא את השדה "${label}"`)
        .min(min, `"${label}" צריך להכיל לפחות ${min} תווים`)
        .max(max, `"${label}" יכול להכיל עד ${max} תווים`),
    );

export const inquiryInputSchema = z.object({
  type: z.enum(INQUIRY_TYPES, { error: 'צריך לבחור סוג פנייה' }),
  title: text('כותרת', 4, 100),
  body: text('פירוט', 10, 3000),
  cubeName: z
    .string()
    .optional()
    .transform((value) => (value ?? '').trim())
    .pipe(z.string().max(80, 'שם הקובייה יכול להכיל עד 80 תווים')),
  /** קובייה מהקטלוג. כשהיא נבחרה, שם הקובייה נקבע בשרת. */
  cubeId: z.number().int().positive().nullable().optional(),
  /** דיווח על תקלה בלבד: בעל הקובייה או מנהל יכולים לחשוף אותו כבר בפתיחה. */
  visibility: z.enum(INQUIRY_VISIBILITIES).optional(),
});
export type InquiryInput = z.infer<typeof inquiryInputSchema>;

export const inquiryListQuerySchema = z.object({
  type: z.enum(INQUIRY_TYPES).optional(),
  status: z.enum(INQUIRY_STATUSES).optional(),
  q: z
    .string()
    .max(80)
    .optional()
    .transform((value) => value?.trim() || undefined),
  mine: z
    .enum(['1', 'true'])
    .optional()
    .transform((value) => value !== undefined),
  /** awaiting: שאלות והצעות שעוד אין להן תשובה רשמית ולא נסגרו. answered: יש להן תשובה רשמית. */
  answer: z.enum(['awaiting', 'answered']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const inquiryAdminUpdateSchema = z.object({
  visibility: z.enum(INQUIRY_VISIBILITIES).optional(),
  status: z.enum(INQUIRY_STATUSES).optional(),
  bugStatus: z.enum(BUG_STATUSES).optional(),
  bugVerified: z.boolean().optional(),
  /** התגובה שמסומנת כתשובה הרשמית של צוות Flow. null מבטל את הסימון. */
  officialAnswerId: z.number().int().positive().nullable().optional(),
  /** שיוך הפנייה לקובייה מהקטלוג. */
  cubeId: z.number().int().positive().nullable().optional(),
});
export type InquiryAdminUpdate = z.infer<typeof inquiryAdminUpdateSchema>;

/** פעולות שבעל קובייה רשאי לבצע על תקלה בקובייה שלו. */
export const bugOwnerUpdateSchema = z.object({
  visibility: z.enum(INQUIRY_VISIBILITIES).optional(),
  bugStatus: z.enum(OWNER_BUG_STATUSES).optional(),
});
export type BugOwnerUpdate = z.infer<typeof bugOwnerUpdateSchema>;

export const bugTagSchema = z.object({ userId: z.uuid() });

/** הזהות הציבורית של משתמש: כינוי, אווטאר ודרגה. לעולם לא השם האמיתי. */
export interface PublicUserDto {
  id: string;
  nickname: string;
  avatarKey: AvatarKey | null;
  rankName: string;
  /** חבר בצוות Flow. מוצג כתג ליד הכינוי. */
  isTeam: boolean;
}

export interface InquirySummaryDto {
  id: number;
  type: InquiryType;
  visibility: InquiryVisibility;
  status: InquiryStatus;
  /** קיים רק עבור דיווחי תקלות; נפרד מסטטוס הדיון בפנייה. */
  bugStatus?: BugStatus;
  title: string;
  cubeId: number | null;
  cubeName: string;
  bugVerified: boolean;
  commentCount: number;
  /** תגובות בשבעת הימים האחרונים. לפיו נקבע "דיון חם". */
  weeklyComments: number;
  isHot: boolean;
  isMine: boolean;
  /** יש לפנייה תשובה רשמית של צוות Flow. */
  hasOfficialAnswer: boolean;
  createdAt: string;
  lastActivityAt: string;
  /** פותח הפנייה. בדיווח על תקלה הוא מוסתר ממשתמשים רגילים, גם אחרי חשיפה לציבור. */
  author: PublicUserDto | null;
  /** השם האמיתי. קיים רק בתשובה למנהל. */
  authorRealName?: string;
}

export interface BugRegistryItemDto {
  id: number;
  title: string;
  excerpt: string;
  /** השם האמיתי למנהלים בלבד; משתמשים רגילים רואים דיווחים כאנונימיים. */
  authorName: string | null;
  openedAt: string;
  updatedAt: string;
  status: BugStatus;
  visibility: InquiryVisibility;
  cubeId: number | null;
  cubeName: string;
  /** הצופה רשאי לשנות את חשיפת התקלה: בעל הקובייה או מנהל. */
  canManage: boolean;
}

export interface BugRegistryAuthorDto {
  id: string;
  name: string;
}

export interface BugRegistrySummaryDto {
  total: number;
  open: number;
  inProgress: number;
  public: number;
}

export interface BugRegistryDto {
  total: number;
  items: BugRegistryItemDto[];
  summary: BugRegistrySummaryDto;
  /** מוחזר רק למנהל כדי למלא את מסנן המשתמשים. */
  authors: BugRegistryAuthorDto[];
}

export interface InquiryDetailDto extends InquirySummaryDto {
  body: string;
  canComment: boolean;
  canDelete: boolean;
  /** תקלה: בעל הקובייה או מנהל, רשאים לשנות חשיפה וסטטוס. */
  canManageBug: boolean;
  /** תקלה שנפתרה ועוד לא אומתה: פותח התקלה, בעל הקובייה או מנהל רשאים לאמת. */
  canVerifyResolution: boolean;
  resolutionVerifiedAt: string | null;
  resolutionVerifiedBy: 'opener' | 'cube_owner' | 'admin' | null;
}

/* ------------------------------ תגובות ------------------------------ */

export const COMMENT_TARGETS = ['request', 'inquiry'] as const;
export type CommentTarget = (typeof COMMENT_TARGETS)[number];

export const commentInputSchema = z.object({
  body: text('תגובה', 2, 2000),
  /** מנהל בלבד, בפנייה: לפרסם את התגובה כתשובה הרשמית של צוות Flow. */
  official: z.boolean().optional(),
});

export const commentTargetParamsSchema = z.object({
  targetType: z.enum(COMMENT_TARGETS),
  targetId: z.coerce.number().int().positive(),
});

export const REACTION_KINDS = ['like', 'helpful'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

/** כמה פעמים בשבוע אותו משתמש יכול לזכות את אותו כותב בנקודות על "מועילה". מונע סימונים הדדיים. */
export const HELPFUL_AWARDS_PER_PAIR_PER_WEEK = 3;

export interface CommentDto {
  id: number;
  body: string;
  createdAt: string;
  author: PublicUserDto;
  likeCount: number;
  helpfulCount: number;
  likedByMe: boolean;
  helpfulByMe: boolean;
  isMine: boolean;
  editedByAdmin: boolean;
  /** תגובה שמנהל הסתיר. משתמשים רגילים רואים רק שהיא הוסתרה, בלי התוכן. */
  isHidden: boolean;
  canDelete: boolean;
  /** התשובה הרשמית של צוות Flow לפנייה. מוצגת ראשונה ומודגשת. */
  isOfficialAnswer: boolean;
}

export interface CommentCreatedDto {
  comment: CommentDto;
  pointsAwarded: number;
}

/* --------------------------- דיווח על תוכן --------------------------- */

export const REPORT_TARGETS = ['request', 'inquiry', 'comment'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const reportInputSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.coerce.number().int().positive(),
  reason: z
    .string()
    .optional()
    .transform((value) => (value ?? '').trim())
    .pipe(z.string().max(300, 'אפשר לכתוב עד 300 תווים')),
});

export const REPORT_STATUSES = ['open', 'dismissed', 'removed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const resolveReportSchema = z.object({ action: z.enum(['dismiss', 'remove']) });

export interface ReportDto {
  id: string;
  targetType: ReportTarget;
  targetId: number;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  reporterRealName: string;
  /** תקציר התוכן שדווח, כדי שמנהל יחליט בלי לחפש אותו. */
  excerpt: string;
  contentAuthorRealName: string | null;
  /** קישור לעמוד שבו התוכן מופיע. */
  link: string | null;
  /** כמה משתמשים דיווחו על אותו תוכן. */
  reportCount: number;
}
