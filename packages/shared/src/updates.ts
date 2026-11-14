import { z } from 'zod';

/** עדכוני "מה חדש ב-Flow?" שמנהלי Flow מפרסמים. */

export const UPDATE_TYPES = ['new_cube', 'cube_upgrade', 'system_change', 'general', 'important'] as const;
export type UpdateType = (typeof UPDATE_TYPES)[number];

export const UPDATE_TYPE_LABELS: Record<UpdateType, string> = {
  new_cube: 'קובייה חדשה',
  cube_upgrade: 'שדרוג לקובייה',
  system_change: 'שינוי במערכת',
  general: 'הודעה כללית',
  important: 'הודעה חשובה',
};

/**
 * אייקונים לעדכון. מנהל בוחר אייקון מהסט המובנה במקום להעלות תמונה,
 * כך שאין במערכת העלאת קבצים בכלל, ואין צורך בסריקת קבצים או באחסון.
 */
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
}

export interface UpdateListDto {
  items: UpdateDto[];
  total: number;
}
