import { describe, expect, it } from 'vitest';
import { startOfIsraelWeek } from './points.ts';
import { changeStatusSchema, requestInputSchema } from './requests.ts';

describe('startOfIsraelWeek', () => {
  it('בחורף השבוע מתחיל ביום ראשון 00:00 שעון ישראל (UTC+2)', () => {
    // יום שישי 13.11.2026 בצהריים. יום ראשון של אותו שבוע הוא 8.11.
    const start = startOfIsraelWeek(new Date('2026-11-13T12:00:00Z'));
    expect(start.toISOString()).toBe('2026-11-07T22:00:00.000Z');
  });

  it('בקיץ ההפרש הוא UTC+3', () => {
    // יום רביעי 15.7.2026. יום ראשון הוא 12.7.
    const start = startOfIsraelWeek(new Date('2026-07-15T09:00:00Z'));
    expect(start.toISOString()).toBe('2026-07-11T21:00:00.000Z');
  });

  it('דקה אחרי חצות של יום ראשון זה כבר השבוע החדש', () => {
    const start = startOfIsraelWeek(new Date('2026-11-14T22:01:00Z'));
    expect(start.toISOString()).toBe('2026-11-14T22:00:00.000Z');
  });

  it('דקה לפני חצות של מוצאי שבת זה עדיין השבוע הקודם', () => {
    const start = startOfIsraelWeek(new Date('2026-11-14T21:59:00Z'));
    expect(start.toISOString()).toBe('2026-11-07T22:00:00.000Z');
  });

  it('בשבוע שבו עוברים לשעון חורף, תחילת השבוע מחושבת לפי שעון קיץ', () => {
    // המעבר לשעון חורף ב-2026 הוא ביום ראשון 25.10 בשעה 02:00. חצות של אותו יום עוד בשעון קיץ.
    const start = startOfIsraelWeek(new Date('2026-10-28T10:00:00Z'));
    expect(start.toISOString()).toBe('2026-10-24T21:00:00.000Z');
  });

  it('בשבוע שבו עוברים לשעון קיץ, תחילת השבוע מחושבת לפי שעון חורף', () => {
    // המעבר לשעון קיץ ב-2026 הוא ביום שישי 27.3. יום ראשון 22.3 עוד בשעון חורף.
    const start = startOfIsraelWeek(new Date('2026-03-28T10:00:00Z'));
    expect(start.toISOString()).toBe('2026-03-21T22:00:00.000Z');
  });
});

describe('requestInputSchema', () => {
  const valid = {
    title: 'קובייה לייצוא ל-Excel',
    description: 'קובייה שמייצאת טבלה לקובץ Excel',
    need: 'היום מעתיקים נתונים ידנית וזה לוקח שעות',
  };

  it('מקבל בקשה תקינה וממלא שדות רשות ריקים', () => {
    const parsed = requestInputSchema.parse(valid);
    expect(parsed.importance).toBe('');
    expect(parsed.extra).toBe('');
  });

  it('דורש את שדה הצורך', () => {
    const result = requestInputSchema.safeParse({ ...valid, need: '  ' });
    expect(result.success).toBe(false);
  });

  it('מנקה רווחים בקצוות', () => {
    expect(requestInputSchema.parse({ ...valid, title: '  קובייה  ' }).title).toBe('קובייה');
  });
});

describe('changeStatusSchema', () => {
  it('דחייה דורשת הסבר', () => {
    expect(changeStatusSchema.safeParse({ status: 'rejected' }).success).toBe(false);
    expect(changeStatusSchema.safeParse({ status: 'rejected', note: 'כבר קיימת קובייה כזו' }).success).toBe(true);
  });

  it('סטטוסים אחרים לא דורשים הסבר', () => {
    expect(changeStatusSchema.safeParse({ status: 'approved' }).success).toBe(true);
  });
});
