import type { ErrorCode } from '@kotel/shared';

/**
 * שגיאה שמותר להציג למשתמש. כל שגיאה אחרת מוחזרת כ-500 עם הודעה כללית,
 * והפרטים שלה נשמרים רק בלוג של השרת.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const errors = {
  unauthenticated: () => new AppError(401, 'UNAUTHENTICATED', 'צריך להתחבר כדי להמשיך'),
  sessionExpired: () => new AppError(401, 'SESSION_EXPIRED', 'ההתחברות פגה. צריך להתחבר מחדש'),
  forbidden: () => new AppError(403, 'FORBIDDEN', 'אין לך הרשאה לפעולה הזו'),
  csrfInvalid: () => new AppError(403, 'CSRF_INVALID', 'הבקשה נחסמה מטעמי אבטחה. רעננו את הדף ונסו שוב'),
  notFound: (message = 'הפריט לא נמצא') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message: string, fields?: Record<string, string>) => new AppError(409, 'CONFLICT', message, fields),
  validation: (fields: Record<string, string>, message = 'חלק מהשדות לא תקינים') =>
    new AppError(400, 'VALIDATION_FAILED', message, fields),
  loginFailed: (message = 'ההתחברות נכשלה. נסו שוב') => new AppError(401, 'LOGIN_FAILED', message),
  accountDisabled: () => new AppError(403, 'ACCOUNT_DISABLED', 'החשבון הושבת. פנו לצוות Flow'),
};
