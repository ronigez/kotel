/**
 * הגבלת קצב לכל משתמש מחובר.
 *
 * ברשת ארגונית משתמשים רבים יוצאים מאותה כתובת IP (NAT או Proxy), ולכן הגבלה
 * לפי כתובת בלבד חוסמת את כולם יחד כשיש פעילות רגילה. ההגבלה כאן היא לפי
 * המשתמש, אחרי שה-Session אומת, כך שמשתמש אחד לא משפיע על אחרים.
 *
 * ההגבלה לפי כתובת IP נשארת כהגנה רחבה מפני הצפה, וכהגבלה הדוקה על נתיבי ההתחברות.
 *
 * המונים נשמרים בזיכרון של התהליך. כשרצים כמה עותקים של האפליקציה, כל עותק
 * סופר בנפרד, וזה מספיק למטרה: לעצור לקוח שיצא משליטה, לא לאכוף מכסה מדויקת.
 */
export class UserRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  constructor(
    private readonly maxPerMinute: number,
    private readonly windowMs = 60_000,
  ) {}

  /** מחזיר false אם המשתמש חרג מהמכסה בחלון הנוכחי. */
  allow(userId: string, now: number = Date.now()): boolean {
    this.sweep(now);
    const window = this.windows.get(userId);
    if (!window || window.resetAt <= now) {
      this.windows.set(userId, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    window.count += 1;
    return window.count <= this.maxPerMinute;
  }

  /** מוחק חלונות שפג תוקפם, כדי שהזיכרון לא יגדל עם מספר המשתמשים לאורך זמן. */
  private sweep(now: number): void {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    for (const [userId, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(userId);
    }
  }
}
