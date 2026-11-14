/** תפקידי המערכת. ההרשאות נאכפות בשרת לפי הערכים האלה. */
export const ROLES = ['user', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export function isAdmin(role: Role): boolean {
  return role === 'admin';
}
