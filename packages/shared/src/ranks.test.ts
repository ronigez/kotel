import { describe, expect, it } from 'vitest';
import { DEFAULT_RANKS, computeRankProgress } from './ranks.ts';

describe('computeRankProgress', () => {
  it('מתחיל בדרגה הראשונה עם 0 נקודות', () => {
    const result = computeRankProgress(0, DEFAULT_RANKS);
    expect(result.current.name).toBe('אבן קטנה');
    expect(result.next?.name).toBe('חוצב מתחיל');
    expect(result.pointsToNext).toBe(20);
    expect(result.progress).toBe(0);
  });

  it('עולה דרגה בדיוק בסף', () => {
    expect(computeRankProgress(19, DEFAULT_RANKS).current.level).toBe(1);
    expect(computeRankProgress(20, DEFAULT_RANKS).current.level).toBe(2);
  });

  it('מחשב התקדמות בתוך הדרגה', () => {
    const result = computeRankProgress(35, DEFAULT_RANKS);
    expect(result.current.level).toBe(2);
    expect(result.pointsToNext).toBe(15);
    expect(result.progress).toBeCloseTo(0.5);
  });

  it('בדרגה הגבוהה ביותר אין דרגה הבאה', () => {
    const result = computeRankProgress(5000, DEFAULT_RANKS);
    expect(result.current.level).toBe(12);
    expect(result.next).toBeNull();
    expect(result.progress).toBe(1);
  });

  it('דרגה שהושגה לא יורדת גם כשהספים עולים', () => {
    const raised = DEFAULT_RANKS.map((rank) => ({ ...rank, minPoints: rank.minPoints * 2 }));
    const result = computeRankProgress(60, raised, 3);
    expect(result.current.level).toBe(3);
    expect(result.next?.level).toBe(4);
    expect(result.pointsToNext).toBe(120);
  });

  it('ניקוד שלילי מטופל כאפס', () => {
    expect(computeRankProgress(-10, DEFAULT_RANKS).current.level).toBe(1);
  });
});
