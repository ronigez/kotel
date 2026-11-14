import { useEffect, useState } from 'react';

const relative = new Intl.RelativeTimeFormat('he', { numeric: 'auto' });
const fullDate = new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium' });
const fullDateTime = new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium', timeStyle: 'short' });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['minute', 60_000],
  ['hour', 3_600_000],
  ['day', 86_400_000],
];

/** "לפני 3 שעות", "אתמול". אחרי שבוע מוצג התאריך עצמו. */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const diff = new Date(iso).getTime() - now.getTime();
  const elapsed = Math.abs(diff);
  if (elapsed < 60_000) return 'עכשיו';
  if (elapsed > 7 * 86_400_000) return fullDate.format(new Date(iso));
  let chosen = UNITS[0]!;
  for (const unit of UNITS) {
    if (elapsed >= unit[1]) chosen = unit;
  }
  return relative.format(Math.round(diff / chosen[1]), chosen[0]);
}

export function formatDateTime(iso: string): string {
  return fullDateTime.format(new Date(iso));
}

/** מחזיר את הערך רק אחרי שהמשתמש הפסיק להקליד, כדי לא לשלוח בקשה על כל תו. */
export function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
