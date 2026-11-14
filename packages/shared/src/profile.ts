import { z } from 'zod';
import { AVATAR_KEYS } from './avatars.ts';

export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 20;

/** אותיות בעברית ובאנגלית, ספרות, רווח, מקף וקו תחתון. */
const NICKNAME_PATTERN = /^[א-תa-zA-Z0-9 _-]+$/;

/**
 * הכינוי הוא הזהות היחידה שמשתמשים אחרים רואים.
 * הוולידציה משותפת לשרת ולממשק כדי שהכללים יהיו זהים בשניהם.
 */
export const nicknameSchema = z
  .string({ error: 'צריך לבחור כינוי' })
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(NICKNAME_MIN_LENGTH, `הכינוי צריך להכיל לפחות ${NICKNAME_MIN_LENGTH} תווים`)
      .max(NICKNAME_MAX_LENGTH, `הכינוי יכול להכיל עד ${NICKNAME_MAX_LENGTH} תווים`)
      .regex(NICKNAME_PATTERN, 'אפשר להשתמש באותיות, בספרות, ברווח, במקף ובקו תחתון'),
  );

export const updateProfileSchema = z.object({
  nickname: nicknameSchema,
  avatarKey: z.enum(AVATAR_KEYS, { error: 'צריך לבחור אווטאר מהרשימה' }),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
