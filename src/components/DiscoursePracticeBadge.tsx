import type { ClinicalProgressionState } from '@/lib/progression/clinicalProgression';
import { practiceTier } from '@/lib/progression/discoursePracticeProgression';

/** Long-term practice difficulty, distinct from the live adaptation badge. */
export function DiscoursePracticeBadge({ state }: { state: ClinicalProgressionState | null }) {
  if (!state) return null;
  const tier = practiceTier(state.currentLevel);
  return <p className="text-xs text-center text-muted-foreground py-1" aria-label={`Saved practice level ${tier} of 3`}>
    Practice level {tier} of 3 · {tier === 3 && state.progressPct >= 100 ? 'Advanced practice' : `${Math.round(state.progressPct)}% progress`}
  </p>;
}
