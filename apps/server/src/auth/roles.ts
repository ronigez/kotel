import type { Role } from '@kotel/shared';

/** Keycloak מחזיר קבוצות כנתיב מלא, למשל ‎/flow-admins. מסירים את הלוכסן כדי להשוות לפי שם. */
export function normalizeGroup(group: string): string {
  return group.trim().replace(/^\/+/, '').toLowerCase();
}

/**
 * קובע את התפקיד במערכת לפי הקבוצות הארגוניות.
 * התפקיד מחושב מחדש בכל התחברות, כך שהסרה מקבוצת המנהלים ב-Keycloak
 * מבטלת את הרשאת הניהול בהתחברות הבאה.
 */
export function resolveRole(groups: readonly string[], adminGroups: readonly string[]): Role {
  const admins = new Set(adminGroups.map(normalizeGroup));
  return groups.some((group) => admins.has(normalizeGroup(group))) ? 'admin' : 'user';
}

/** שולף ערך מתוך הטוקן לפי נתיב עם נקודות, למשל realm_access.roles. */
export function readClaimPath(claims: Record<string, unknown>, path: string): string[] {
  let current: unknown = claims;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object') return [];
    current = (current as Record<string, unknown>)[key];
  }
  if (typeof current === 'string') return [current];
  if (Array.isArray(current)) return current.filter((item): item is string => typeof item === 'string');
  return [];
}
