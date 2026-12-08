/**
 * Persistent practice difficulty for the three discourse games with actual
 * three-band banks. These are PRACTICE TIERS, not the planned 8-rung clinical
 * ladders. No claim of validated mastery, sequence/cohesion measurement, or
 * cross-game equivalence. Keep the existing clinical design-of-record intact.
 */
import { applySessionToState, trialCredit, type ClinicalProgressionState, type SupportLevel } from './clinicalProgression';
import { retellEvidence } from '@/lib/retellEvidence';
import type { DescribeGuessTrialResult } from '@/hooks/useDescribeGuessGame';
import type { NarrativeTrialResult } from '@/hooks/useNarrativeRetellGame';
import type { ClinicalSignal } from '@/lib/discourseSignalScorerCore';

export const DISCOURSE_PRACTICE_SLUGS = ['describe-guess', 'narrative-retell', 'thought-continuation'] as const;
export type DiscoursePracticeSlug = typeof DISCOURSE_PRACTICE_SLUGS[number];
export const DISCOURSE_PRACTICE_CEILING = 3;
export function isDiscoursePracticeSlug(slug: string): boolean {
  return (DISCOURSE_PRACTICE_SLUGS as readonly string[]).includes(slug.replace(/_/g, '-'));
}
export function practiceTier(level: number | null | undefined): number {
  return typeof level === 'number' && Number.isFinite(level) ? Math.max(1, Math.min(3, Math.round(level))) : 1;
}
export function startingPracticeTier(state: Pick<ClinicalProgressionState, 'currentLevel' | 'supportBaseline'> | null): number {
  const tier = practiceTier(state?.currentLevel);
  // Re-entry support can temporarily lower the content tier; earned level is retained.
  return state && state.supportBaseline >= 2 ? Math.max(1, tier - 1) : tier;
}
export function practiceTierToEngine(tier: number, game: DiscoursePracticeSlug): number {
  const index = practiceTier(tier) - 1;
  // Describe bank and retell engine: 1–3, 4–7, 8–10.
  // Thought prompt engine: 1–2, 3–4, 5.
  return (game === 'thought-continuation' ? [1, 3, 5] : [1, 4, 8])[index];
}

export interface DiscoursePracticeOutcome {
  key: string;
  tier: number;
  successful: boolean;
  support: SupportLevel;
}
function supportForCue(count: number): SupportLevel {
  return count <= 0 ? 'independent' : count === 1 ? 'semantic_cue' : 'carrier_or_full_model';
}
function usableTier(tier: number | undefined): tier is number {
  return typeof tier === 'number' && Number.isInteger(tier) && tier >= 1 && tier <= 3;
}

export function describePracticeOutcome(result: DescribeGuessTrialResult): DiscoursePracticeOutcome | null {
  if (!usableTier(result.difficulty) || !result.transcript.trim() || !result.communicationWin) return null;
  // Naming the target alone and tapping feature chips are not circumlocution.
  // The game already distinguishes spoken features from shown prompts.
  const features = result.spokenFeatureCount ?? 0;
  return {
    key: result.trialId, tier: result.difficulty,
    successful: result.meaningWin && features >= (result.difficulty === 1 ? 1 : 2),
    support: supportForCue(result.promptsShown?.length ?? 0),
  };
}

export function retellPracticeOutcome(result: NarrativeTrialResult, recommendedCue = false): DiscoursePracticeOutcome | null {
  if (!usableTier(result.storyTier) || result.skipped || !result.transcript.trim()) return null;
  if (!Number.isFinite(result.eventCoverage)) return null;
  // Reuse the game's existing strong-retell evidence, not its coarse 30%
  // participation accuracy. Require a hit in each nonempty story section
  // beyond the entry tier. This does NOT measure event order or causality.
  const evidence = retellEvidence(result.eventCoverage, result.skipped,
    result.visualSupport?.maxResolvedSupport ?? 0, result.visualSupport?.stallCount ?? 0);
  const sections = Object.values(result.structureBreakdown ?? {});
  const coversSections = sections.length === 3 && sections.every(s => s.total === 0 || s.hit > 0);
  return {
    key: result.storyId, tier: result.storyTier,
    successful: evidence.correct && (result.storyTier === 1 || coversSections),
    support: supportForCue(Math.max(evidence.cueLevel, recommendedCue ? 1 : 0)),
  };
}

export function thoughtPracticeOutcome(input: {
  promptId: string; tier: number; didSpeak: boolean; complete: boolean;
  narrowingLevel: number; signal?: ClinicalSignal | null;
}): DiscoursePracticeOutcome | null {
  const signal = input.signal;
  // The fallback scorer mostly measures word count. It can keep practice
  // moving, but cannot establish coherent semantic advancement.
  if (!usableTier(input.tier) || !input.didSpeak || signal?.source !== 'llm') return null;
  if (!Number.isFinite(signal.successScore) || !Number.isFinite(signal.onTopicScore) ||
      !Number.isFinite(signal.targetAchievementScore)) return null;
  return {
    key: input.promptId, tier: input.tier,
    successful: input.complete && signal.recommendedAdaptation === 'up' &&
      signal.onTopicScore >= 0.5 && signal.targetAchievementScore >= 0.6 &&
      !['off_topic', 'incomplete', 'no_response', 'surrender', 'unclear'].includes(signal.errorType),
    support: supportForCue(input.narrowingLevel),
  };
}

/**
 * Engineering calibration: reuse the existing progression credit weights,
 * 100-point bar, and Describe & Guess's 75% target success rate. Unlike
 * per-session minimum-attempt gates, short one-story blocks can accumulate
 * evidence over repeated sessions. Promotion requires strong evidence at
 * the earned tier and acceptable support; easier rescue trials cannot
 * promote a harder tier. These are reviewable defaults, not clinical cutoffs.
 */
export function applyDiscoursePracticeSession(
  previous: ClinicalProgressionState, outcomes: readonly DiscoursePracticeOutcome[], sessionId: string,
): ClinicalProgressionState {
  if (previous.lastSessionId === sessionId || outcomes.length === 0) return previous;
  const unique = [...new Map(outcomes.map(outcome => [outcome.key, outcome])).values()]
    .filter(outcome => usableTier(outcome.tier));
  if (!unique.length) return previous;
  const tier = practiceTier(previous.currentLevel);
  const eligible = unique.filter(outcome => outcome.tier >= tier);
  const onTarget = (outcome: DiscoursePracticeOutcome) =>
    outcome.successful && (tier === 1 || (tier === 2
      ? outcome.support === 'independent' || outcome.support === 'semantic_cue'
      : outcome.support === 'independent'));
  const strong = eligible.filter(onTarget);
  const evidenceMet = eligible.length > 0 && strong.length / unique.length >= 0.75;
  // Same credit calibration as the first three existing clinical rungs.
  const weight = [0.4, 0.55, 0.75][tier - 1];
  const delta = eligible.reduce((sum, outcome) =>
    sum + trialCredit({ correct: outcome.successful, support: outcome.support }) *
      (onTarget(outcome) ? 1.25 : 0.4), 0) / weight;
  return applySessionToState({ ...previous, currentLevel: tier, stableLevel: practiceTier(previous.stableLevel), lastSessionId: sessionId }, {
    trials: unique.map(outcome => ({ correct: outcome.successful, support: outcome.support })),
    progressDelta: delta, evidenceMet, maxImplementedLevel: DISCOURSE_PRACTICE_CEILING,
  });
}
