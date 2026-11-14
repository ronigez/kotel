import type { DevPersonaDto } from '@kotel/shared';

/**
 * החוזה בין המערכת לבין ספק ההזדהות.
 *
 * הלוגיקה העסקית מכירה רק את הממשק הזה. כדי להחליף ספק הזדהות (למשל מ-OIDC
 * ל-SAML) כותבים מימוש נוסף, בלי לשנות שום דבר אחר במערכת.
 */

/** מה שהמערכת יודעת על משתמש אחרי הזדהות מוצלחת. */
export interface AuthenticatedIdentity {
  /** מזהה קבוע וייחודי של המשתמש אצל הספק. */
  subject: string;
  displayName: string;
  email: string | null;
  /** הקבוצות או התפקידים הארגוניים. לפיהם נקבע מי מנהל Flow. */
  groups: string[];
  /** נדרש כדי להתנתק גם אצל הספק. */
  idToken: string | null;
}

/** ערכים שנשמרים בשרת בין תחילת ההתחברות לבין החזרה מהספק. */
export interface LoginTransient {
  state: string;
  nonce: string | null;
  codeVerifier: string | null;
}

export interface StartLoginResult {
  redirectUrl: string;
  transient: LoginTransient;
}

export interface AuthProvider {
  readonly kind: 'oidc' | 'dev';
  startLogin(params: { redirectUri: string }): Promise<StartLoginResult>;
  /** מאמת את החזרה מהספק. זורק שגיאה אם משהו לא תואם. */
  completeLogin(params: { callbackUrl: URL; transient: LoginTransient }): Promise<AuthenticatedIdentity>;
  /** כתובת ההתנתקות אצל הספק, או null אם אין כזו. */
  buildLogoutUrl(params: { idToken: string | null; postLogoutRedirectUri: string }): Promise<string | null>;
  /** משתמשי דמה לבחירה. קיים רק במצב פיתוח. */
  listPersonas?(): DevPersonaDto[];
}
