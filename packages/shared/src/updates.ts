import { z } from 'zod';
import type { PublicUserDto } from './inquiries.ts';

/** עדכוני "מה חדש?": של צוות Flow, ושל בעלי קוביות על הקוביות שלהם. */

/** סוגי העדכונים שבעל קובייה יכול לפרסם. */
export const CUBE_UPDATE_TYPES = ['capability', 'behavior_change', 'fix', 'output_change', 'source_change', 'user_info'] as const;
export type CubeUpdateType = (typeof CUBE_UPDATE_TYPES)[number];

export const UPDATE_TYPES = ['new_cube', 'cube_upgrade', 'system_change', 'general', 'important', ...CUBE_UPDATE_TYPES] as const;
export type UpdateType = (typeof UPDATE_TYPES)[number];

export const UPDATE_TYPE_LABELS: Record<UpdateType, string> = {
  new_cube: 'קובייה חדשה',
  cube_upgrade: 'שדרוג לקובייה',
  system_change: 'שינוי במערכת',
  general: 'הודעה כללית',
  important: 'הודעה חשובה',
  capability: 'יכולת חדשה',
  behavior_change: 'שינוי באופן הפעולה',
  fix: 'תיקון או שיפור',
  output_change: 'שינוי במבנה הפלט',
  source_change: 'שינוי במקור המידע',
  user_info: 'מידע חשוב למשתמשים',
};

/** האייקון של עדכון קובייה נקבע לפי הסוג, כדי שפרסום יהיה מהיר. */
export const CUBE_UPDATE_ICONS: Record<CubeUpdateType, UpdateIcon> = {
  capability: 'sparkles',
  behavior_change: 'rocket',
  fix: 'wrench',
  output_change: 'cube',
  source_change: 'shield',
  user_info: 'megaphone',
};

/** אייקונים לעדכון, מתוך סט מובנה. */
export const UPDATE_ICONS = ['cube', 'rocket', 'wrench', 'megaphone', 'star', 'shield', 'sparkles', 'gift'] as const;
export type UpdateIcon = (typeof UPDATE_ICONS)[number];

export const UPDATE_ICON_LABELS: Record<UpdateIcon, string> = {
  cube: 'קובייה',
  rocket: 'טיל',
  wrench: 'מפתח ברגים',
  megaphone: 'מגפון',
  star: 'כוכב',
  shield: 'מגן',
  sparkles: 'נצנוץ',
  gift: 'מתנה',
};

const text = (label: string, min: number, max: number) =>
  z
    .string({ error: `צריך למלא את השדה "${label}"` })
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(min, `צריך למלא את השדה "${label}"`)
        .max(max, `"${label}" יכול להכיל עד ${max} תווים`),
    );

export const updateInputSchema = z.object({
  type: z.enum(UPDATE_TYPES, { error: 'צריך לבחור סוג עדכון' }),
  title: text('כותרת', 3, 120),
  body: text('תוכן', 5, 5000),
  cubeName: z
    .string()
    .optional()
    .transform((value) => (value ?? '').trim())
    .pipe(z.string().max(80)),
  iconKey: z.enum(UPDATE_ICONS).default('cube'),
  isPinned: z.boolean().default(false),
  isPublished: z.boolean().default(true),
});
export type UpdateInput = z.infer<typeof updateInputSchema>;

/** תמונה אחת לעדכון קובייה, נשמרת בבסיס הנתונים. SVG לא מותר, כי הוא יכול להכיל קוד. */
export const UPDATE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const UPDATE_IMAGE_MAX_BYTES = 700 * 1024;

export const cubeUpdateInputSchema = z.object({
  cubeId: z.number({ error: 'צריך לבחור קובייה' }).int().positive('צריך לבחור קובייה'),
  type: z.enum(CUBE_UPDATE_TYPES, { error: 'צריך לבחור סוג עדכון' }),
  title: text('כותרת', 3, 120),
  body: text('תוכן', 5, 5000),
  linkUrl: z
    .string()
    .default('')
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .max(500, 'הקישור יכול להכיל עד 500 תווים')
        // רק http ו-https, כדי שקישור לא יוכל להריץ קוד.
        .refine((value) => value === '' || /^https?:\/\/[^\s/]+/i.test(value), 'קישור צריך להתחיל ב-http:// או ב-https://'),
    ),
  isImportant: z.boolean().default(false),
  isPublished: z.boolean().default(true),
  /** לא נשלח: התמונה הקיימת נשארת. null: התמונה מוסרת. */
  image: z
    .object({
      mime: z.enum(UPDATE_IMAGE_TYPES, { error: 'אפשר לצרף תמונת PNG, JPEG או WebP' }),
      data: z.base64('קובץ התמונה לא תקין').max(Math.ceil(UPDATE_IMAGE_MAX_BYTES / 3) * 4, 'התמונה יכולה להיות עד 700KB'),
    })
    .nullable()
    .optional(),
});
export type CubeUpdateInput = z.infer<typeof cubeUpdateInputSchema>;

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();

export const updateListQuerySchema = z.object({
  type: z.enum(UPDATE_TYPES).optional(),
  q: z
    .string()
    .max(80)
    .optional()
    .transform((value) => value?.trim() || undefined),
  from: dateOnly,
  to: dateOnly,
  cubeId: z.coerce.number().int().positive().optional(),
  /** רק העדכונים שהצופה כתב, כולל טיוטות. */
  mine: z
    .enum(['1', 'true'])
    .optional()
    .transform((value) => value !== undefined),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** רק למנהלים: כולל עדכונים שלא פורסמו. */
  includeDrafts: z
    .enum(['1', 'true'])
    .optional()
    .transform((value) => value !== undefined),
});

export interface UpdateDto {
  id: number;
  type: UpdateType;
  title: string;
  body: string;
  cubeName: string;
  iconKey: UpdateIcon;
  isPinned: boolean;
  isPublished: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** הקובייה מהקטלוג, בעדכון של בעל קובייה. */
  cubeId: number | null;
  isImportant: boolean;
  /** פורסם מאז הביקור הקודם של הצופה בעמוד "מה חדש?". */
  isNew: boolean;
  author: PublicUserDto | null;
  linkUrl: string;
  imageUrl: string | null;
  /** עדכון קובייה שהצופה רשאי לערוך ולהסיר. */
  canEdit: boolean;
}

export interface UpdateListDto {
  items: UpdateDto[];
  total: number;
}
