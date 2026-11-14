/**
 * סט האווטארים המובנה. האווטארים מצוירים בצד הלקוח לפי המפתח,
 * כך שאין העלאת תמונות על ידי משתמשים.
 */
export const AVATAR_KEYS = [
  'stone-01',
  'stone-02',
  'stone-03',
  'stone-04',
  'stone-05',
  'stone-06',
  'stone-07',
  'stone-08',
  'stone-09',
  'stone-10',
  'stone-11',
  'stone-12',
] as const;
export type AvatarKey = (typeof AVATAR_KEYS)[number];

export const DEFAULT_AVATAR_KEY: AvatarKey = 'stone-01';

export function isAvatarKey(value: unknown): value is AvatarKey {
  return typeof value === 'string' && (AVATAR_KEYS as readonly string[]).includes(value);
}
