import { z } from 'zod';
import type { PublicUserDto } from './inquiries.ts';

/** קטלוג הקוביות ובעלי הקוביות. השיוך תמיד לפי מזהה הקובייה, לעולם לא לפי שמה. */

const name = z
  .string({ error: 'צריך למלא את שם הקובייה' })
  .transform((value) => value.trim())
  .pipe(z.string().min(2, 'שם הקובייה צריך להכיל לפחות 2 תווים').max(80, 'שם הקובייה יכול להכיל עד 80 תווים'));
const description = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().max(500, 'התיאור יכול להכיל עד 500 תווים'));

export const cubeInputSchema = z.object({ name, description: description.default('') });
export type CubeInput = z.infer<typeof cubeInputSchema>;

export const cubeChangeSchema = z
  .object({ name: name.optional(), description: description.optional(), isActive: z.boolean().optional() })
  .refine((value) => Object.values(value).some((item) => item !== undefined), { message: 'לא נשלח שינוי' });
export type CubeChange = z.infer<typeof cubeChangeSchema>;

export interface CubeDto {
  id: number;
  name: string;
  description: string;
  /** קובייה לא פעילה לא מוצעת בטפסים, אבל ההיסטוריה שלה נשמרת. */
  isActive: boolean;
}

export interface CubeDetailDto extends CubeDto {
  owners: PublicUserDto[];
  isOwner: boolean;
  /** בעל הקובייה או מנהל: רשאי לפרסם עדכונים ולנהל את חשיפת התקלות. */
  canManage: boolean;
}

/** קובייה באזור "הקוביות שלי". */
export interface MyCubeDto extends CubeDto {
  updateCount: number;
  openBugCount: number;
}

export interface AdminCubeOwnerDto {
  id: string;
  realName: string;
  nickname: string | null;
}

export interface AdminCubeDto extends CubeDto {
  owners: AdminCubeOwnerDto[];
}
