import { describe, expect, it } from 'vitest';
import { nicknameSchema, updateProfileSchema } from './profile.ts';

describe('nicknameSchema', () => {
  it('מקבל כינוי בעברית ובאנגלית', () => {
    expect(nicknameSchema.parse('סותת 7')).toBe('סותת 7');
    expect(nicknameSchema.parse('Flow_fan-1')).toBe('Flow_fan-1');
  });

  it('מנקה רווחים מיותרים', () => {
    expect(nicknameSchema.parse('  בנאי   הכותל ')).toBe('בנאי הכותל');
  });

  it('דוחה כינוי קצר, ארוך או עם תווים אסורים', () => {
    expect(nicknameSchema.safeParse('א').success).toBe(false);
    expect(nicknameSchema.safeParse('א'.repeat(21)).success).toBe(false);
    expect(nicknameSchema.safeParse('<script>').success).toBe(false);
    expect(nicknameSchema.safeParse('שם@דומיין').success).toBe(false);
  });
});

describe('updateProfileSchema', () => {
  it('דוחה אווטאר שלא ברשימה', () => {
    const result = updateProfileSchema.safeParse({ nickname: 'בנאי', avatarKey: 'hacker' });
    expect(result.success).toBe(false);
  });
});
