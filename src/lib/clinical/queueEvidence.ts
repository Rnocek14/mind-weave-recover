import { normalizeExerciseSlug } from "@/lib/exerciseSlugNormalizer";
import { MIN_COMPARE_ATTEMPTS } from "./clinicianReviewPolicy";

type Target = {domain_slug: string; target_frequency: string; target_value: number; prescribed_by: string | null};
type Log = {domain_slug: string; dose_value: number};
type Domain = {slug: string; display_name: string; dose_unit: string};

export function dailyDoseEvidence(targets: Target[], logs: Log[], domains: Domain[], day: string): string[] {
  const reasons: string[] = [];
  for (const domain of domains) {
    if (domain.dose_unit !== "minutes") continue;
    const active = targets.filter(t => t.domain_slug === domain.slug);
    if (active.length !== 1) continue;
    const [target] = active;
    const records = logs.filter(l => l.domain_slug === domain.slug);
    if (!target.prescribed_by || target.target_frequency !== "daily" || target.target_value <= 0 ||
        !records.length || records.some(l => !Number.isFinite(l.dose_value) || l.dose_value < 0)) continue;
    const recorded = records.reduce((sum, l) => sum + l.dose_value, 0);
    if (recorded < target.target_value) reasons.push(`${domain.display_name} · ${day}: ${recorded} of ${target.target_value} prescribed minutes recorded`);
  }
  return reasons;
}

// Only explicitly coded support is evidence. Choice, replay, and absent metadata
// cannot establish either an independent response or a delivered naming cue.
export function cueObservation(slug: string | null, parameters: unknown) {
  if (!slug || !parameters || typeof parameters !== "object") return null;
  const t = parameters as Record<string, unknown>;
  const game = normalizeExerciseSlug(slug);
  if (t.unified_trial_v1 !== true || t.trial_mode !== "production" || typeof t.interaction_mode !== "string" ||
      t.interaction_mode === "caregiver_assisted" || t.manual_confirmed === true || t.confirmation_mode === "manual" ||
      (game === "photo_naming" && t.trial_mode_source !== "response_input") ||
      typeof t.game_level !== "number" || !Number.isInteger(t.game_level) || t.game_level < 1 || t.game_level > 10) return null;
  const cued = t.support_used === "phonemic_cue" || t.support_used === "semantic_cue";
  if (!cued && t.support_used !== "independent") return null;
  return { key: JSON.stringify([game,t.game_level,t.interaction_mode]), game, level: t.game_level, mode: t.interaction_mode, cued };
}

type CueObservation = NonNullable<ReturnType<typeof cueObservation>>;
export type CueExample = {sessionId: string; attemptId: string; at: number};
export type CueHistory = {trial: CueObservation; recent: boolean; example?: CueExample};
export function cueEvidence(observations: CueHistory[], examples?: Record<string, CueExample>): string[] {
  const groups = new Map<string, {trial: CueObservation; counts: number[]; cued: number[]; example?: CueExample}>();
  for (const {trial,recent,example} of observations) {
    const g = groups.get(trial.key) ?? {trial, counts:[0,0], cued:[0,0]};
    const period = Number(recent);
    g.counts[period]++;
    if (trial.cued) g.cued[period]++;
    if (recent && trial.cued && example && (!g.example || example.at > g.example.at)) g.example = example;
    groups.set(trial.key,g);
  }
  const reasons = [];
  for (const {trial,counts,cued,example} of groups.values()) {
    if (Math.min(...counts) < MIN_COMPARE_ATTEMPTS || cued[1]/counts[1] <= cued[0]/counts[0]) continue;
    const reason = `${trial.game.replace(/_/g, " ")} · D${trial.level}, ${trial.mode.replace(/_/g, " ")}: cues on ${cued[1]}/${counts[1]} scored production attempts this week vs ${cued[0]}/${counts[0]} in the preceding 7 days`;
    reasons.push(reason);
    if (examples && example) examples[reason] = example;
  }
  return reasons;
}
