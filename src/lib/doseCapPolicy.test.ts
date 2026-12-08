import { describe, expect, it } from 'vitest';
import { calculateDoseCap } from '@/lib/doseCapPolicy';

const now = Date.parse('2026-12-08T18:00:00Z');
const recentSession = new Date(now - 5 * 60000);
const oldDefault = { daily_cap_minutes: 45, session_cap_minutes: 30, enforce_dose_caps: true };

describe('daily practice allowance', () => {
  it('uses 120 minutes for missing settings and legacy default profiles', () => {
    expect(calculateDoseCap(null, 0, null, now)).toMatchObject({
      dailyCapMinutes: 120, sessionCapMinutes: 30, canStartSession: true, minutesRemaining: 120,
    });
    expect(calculateDoseCap(oldDefault, 45, recentSession, now)).toMatchObject({
      dailyCapMinutes: 120, sessionCapMinutes: 30, canStartSession: true, minutesRemaining: 75,
    });
  });

  it('keeps the old cooldown as advice without blocking additional sessions', () => {
    const result = calculateDoseCap(oldDefault, 30, recentSession, now);
    expect(result.cooldownRemaining).toBeGreaterThan(0);
    expect(result.canStartSession).toBe(true);
    expect(calculateDoseCap(oldDefault, 30, new Date(now - 3 * 3600000), now).cooldownRemaining).toBe(0);
  });

  it('allows a start with fewer than ten minutes left but stops new starts at the cap', () => {
    expect(calculateDoseCap(oldDefault, 119, recentSession, now)).toMatchObject({
      canStartSession: true, minutesRemaining: 1, warningLevel: 'warning',
    });
    expect(calculateDoseCap(oldDefault, 120, recentSession, now)).toMatchObject({
      canStartSession: false, minutesRemaining: 0, warningLevel: 'limit',
    });
    expect(calculateDoseCap(oldDefault, 125, recentSession, now).canStartSession).toBe(false);
  });

  it('preserves explicitly different daily or session settings', () => {
    const custom = { daily_cap_minutes: 20, session_cap_minutes: 10, enforce_dose_caps: true };
    expect(calculateDoseCap(custom, 20, recentSession, now)).toMatchObject({
      dailyCapMinutes: 20, sessionCapMinutes: 10, canStartSession: false,
    });
    expect(calculateDoseCap({ ...oldDefault, session_cap_minutes: 15 }, 45, recentSession, now)).toMatchObject({
      dailyCapMinutes: 45, sessionCapMinutes: 15, canStartSession: false,
    });
    expect(calculateDoseCap({ ...oldDefault, daily_cap_minutes: 90 }, 89, recentSession, now)).toMatchObject({
      dailyCapMinutes: 90, canStartSession: true,
    });
  });

  it('does not block profiles with enforcement switched off', () => {
    expect(calculateDoseCap({ ...oldDefault, enforce_dose_caps: false }, 180, recentSession, now)).toMatchObject({
      enforceCaps: false, canStartSession: true, warningLevel: 'limit',
    });
  });

  it('keeps warning thresholds relative to the new allowance', () => {
    expect(calculateDoseCap(oldDefault, 83, null, now).warningLevel).toBe('safe');
    expect(calculateDoseCap(oldDefault, 84, null, now).warningLevel).toBe('approaching');
    expect(calculateDoseCap(oldDefault, 102, null, now).warningLevel).toBe('warning');
  });
});
