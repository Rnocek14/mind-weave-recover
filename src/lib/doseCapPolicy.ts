/** Standard practice allowance, not a prescribed clinical dose. */
export const DEFAULT_DAILY_CAP_MINUTES = 120;
export const DEFAULT_SESSION_CAP_MINUTES = 30;

export interface DoseCapPreferences {
  daily_cap_minutes?: number | null;
  session_cap_minutes?: number | null;
  enforce_dose_caps?: boolean | null;
}

export interface DoseCap {
  todayMinutes: number;
  dailyCapMinutes: number;
  sessionCapMinutes: number;
  enforceCaps: boolean;
  canStartSession: boolean;
  minutesRemaining: number;
  lastSessionEnded: Date | null;
  /** Advisory rest window only; never prevents starting another session. */
  cooldownRemaining: number;
  warningLevel: 'safe' | 'approaching' | 'warning' | 'limit';
}

export function calculateDoseCap(
  preferences: DoseCapPreferences | null | undefined,
  todayMinutes: number,
  lastSessionEnded: Date | null,
  nowMs = Date.now(),
): DoseCap {
  const sessionCapMinutes = preferences?.session_cap_minutes || DEFAULT_SESSION_CAP_MINUTES;
  const enforceCaps = preferences?.enforce_dose_caps ?? true;
  const storedDaily = preferences?.daily_cap_minutes;
  // The old database default populated the exact 45/30/true tuple.
  // Treat that tuple as the old standard allowance, leaving other saved
  // settings intact. No provenance exists for an explicitly identical tuple.
  const legacyDefault = storedDaily === 45 &&
    sessionCapMinutes === DEFAULT_SESSION_CAP_MINUTES && enforceCaps;
  const dailyCapMinutes = legacyDefault
    ? DEFAULT_DAILY_CAP_MINUTES
    : storedDaily || DEFAULT_DAILY_CAP_MINUTES;
  const minutesRemaining = Math.max(0, dailyCapMinutes - todayMinutes);
  const cooldownRemaining = lastSessionEnded && todayMinutes >= 30
    ? Math.max(0, 2 - (nowMs - lastSessionEnded.getTime()) / 3600000)
    : 0;
  const percentUsed = todayMinutes / dailyCapMinutes;
  const warningLevel = percentUsed >= 1 ? 'limit'
    : percentUsed >= 0.85 ? 'warning'
    : percentUsed >= 0.7 ? 'approaching' : 'safe';

  return {
    todayMinutes,
    dailyCapMinutes,
    sessionCapMinutes,
    enforceCaps,
    canStartSession: !enforceCaps || minutesRemaining > 0,
    minutesRemaining,
    lastSessionEnded,
    cooldownRemaining,
    warningLevel,
  };
}
