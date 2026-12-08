/**
 * Exercise the actual 13 progression hooks, per-game evidence functions,
 * persistence wrappers, and difficulty bridges. Only the network transport
 * is replaced by an isolated in-memory table. No clinical thresholds change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { defaultProgressionState, loadProgressionState, saveProgressionState, type SupportLevel } from '@/lib/progression/clinicalProgression';
import { usePhotoNamingProgression } from '@/hooks/usePhotoNamingProgression';
import { resolveEffectiveInitialDifficulty as resolvePhotoNaming } from '@/lib/progression/photoNamingDifficultyBridge';
import { useFixSentenceProgression } from '@/hooks/useFixSentenceProgression';
import { resolveEffectiveFixSentenceInitialDifficulty as resolveFixSentence } from '@/lib/progression/fixSentenceDifficultyBridge';
import { useMinimalPairsProgression } from '@/hooks/useMinimalPairsProgression';
import { resolveEffectiveMinimalPairsInitialDifficulty as resolveMinimalPairs } from '@/lib/progression/minimalPairsDifficultyBridge';
import { useCategoryFluencyProgression } from '@/hooks/useCategoryFluencyProgression';
import { resolveEffectiveCategoryFluencyInitialDifficulty as resolveCategoryFluency } from '@/lib/progression/categoryFluencyDifficultyBridge';
import { useTwoCluesProgression } from '@/hooks/useTwoCluesProgression';
import { resolveEffectiveTwoCluesInitialDifficulty as resolveTwoClues } from '@/lib/progression/twoCluesDifficultyBridge';
import { useDetectiveMindProgression } from '@/hooks/useDetectiveMindProgression';
import { resolveEffectiveDetectiveMindInitialDifficulty as resolveDetectiveMind } from '@/lib/progression/detectiveMindDifficultyBridge';
import { useMeaningMatchProgression } from '@/hooks/useMeaningMatchProgression';
import { resolveEffectiveMeaningMatchInitialDifficulty as resolveMeaningMatch } from '@/lib/progression/meaningMatchDifficultyBridge';
import { useDualLoadNamingProgression } from '@/hooks/useDualLoadNamingProgression';
import { resolveEffectiveDualLoadNamingInitialDifficulty as resolveDualLoadNaming } from '@/lib/progression/dualLoadNamingDifficultyBridge';
import { useMultiStepPlanningProgression } from '@/hooks/useMultiStepPlanningProgression';
import { resolveEffectiveMultiStepPlanningInitialDifficulty as resolveMultiStepPlanning } from '@/lib/progression/multiStepPlanningDifficultyBridge';
import { usePhonologicalAwarenessProgression } from '@/hooks/usePhonologicalAwarenessProgression';
import { resolveEffectivePhonologicalAwarenessInitialDifficulty as resolvePhonologicalAwareness } from '@/lib/progression/phonologicalAwarenessDifficultyBridge';
import { useSemanticFeaturesProgression } from '@/hooks/useSemanticFeaturesProgression';
import { resolveEffectiveSemanticFeaturesInitialDifficulty as resolveSemanticFeatures } from '@/lib/progression/semanticFeaturesDifficultyBridge';
import { useSentenceConstructionProgression } from '@/hooks/useSentenceConstructionProgression';
import { resolveEffectiveSentenceConstructionInitialDifficulty as resolveSentenceConstruction } from '@/lib/progression/sentenceConstructionDifficultyBridge';
import { useSynonymGeneratorProgression } from '@/hooks/useSynonymGeneratorProgression';
import { resolveEffectiveSynonymGeneratorInitialDifficulty as resolveSynonymGenerator } from '@/lib/progression/synonymGeneratorDifficultyBridge';

const db = vi.hoisted(() => ({ states: new Map<string, Record<string, any>>(), events: [] as Record<string, any>[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const filters: Record<string, any> = {};
      const api = {
        select: () => api,
        eq: (col: string, val: any) => { filters[col] = val; return api; },
        in: async () => ({ data: [], error: null }), // no longitudinal mastery rows yet
        maybeSingle: async () => ({
          data: db.states.get(`${filters.profile_id}::${filters.exercise_slug}`) ?? null,
          error: null,
        }),
        upsert: async (row: Record<string, any>) => {
          expect(table).toBe('clinical_progression_state');
          db.states.set(`${row.profile_id}::${row.exercise_slug}`, { ...row, created_at: new Date().toISOString() });
          return { error: null };
        },
        insert: async (row: Record<string, any>) => {
          expect(table).toBe('progression_events');
          db.events.push({ ...row });
          return { error: null };
        },
      };
      return api;
    },
  },
}));

const cases = [
  { slug: 'photo-naming', hook: usePhotoNamingProgression, resolve: resolvePhotoNaming, support: 'independent' as SupportLevel, count: 10 },
  { slug: 'fix-sentence', hook: useFixSentenceProgression, resolve: resolveFixSentence, support: 'open_response' as SupportLevel, count: 6 },
  { slug: 'minimal-pairs', hook: useMinimalPairsProgression, resolve: resolveMinimalPairs, support: 'first_listen' as SupportLevel, count: 10 },
  { slug: 'category-fluency', hook: useCategoryFluencyProgression, resolve: resolveCategoryFluency, support: 'independent' as SupportLevel, count: 3 },
  { slug: 'two-clues', hook: useTwoCluesProgression, resolve: resolveTwoClues, support: 'independent' as SupportLevel, count: 6 },
  { slug: 'detective-mind', hook: useDetectiveMindProgression, resolve: resolveDetectiveMind, support: 'recognition_only' as SupportLevel, count: 6 },
  { slug: 'meaning-match', hook: useMeaningMatchProgression, resolve: resolveMeaningMatch, support: 'recognition_only' as SupportLevel, count: 6 },
  { slug: 'dual-load-naming', hook: useDualLoadNamingProgression, resolve: resolveDualLoadNaming, support: 'open_response' as SupportLevel, count: 5 },
  { slug: 'multi-step-plan', hook: useMultiStepPlanningProgression, resolve: resolveMultiStepPlanning, support: 'open_response' as SupportLevel, count: 5 },
  { slug: 'phonological-awareness', hook: usePhonologicalAwarenessProgression, resolve: resolvePhonologicalAwareness, support: 'recognition_only' as SupportLevel, count: 6 },
  { slug: 'semantic-features', hook: useSemanticFeaturesProgression, resolve: resolveSemanticFeatures, support: 'independent' as SupportLevel, count: 6 },
  { slug: 'sentence-construction', hook: useSentenceConstructionProgression, resolve: resolveSentenceConstruction, support: 'open_response' as SupportLevel, count: 6 },
  { slug: 'synonym-generator', hook: useSynonymGeneratorProgression, resolve: resolveSynonymGenerator, support: 'open_response' as SupportLevel, count: 5 },
];

beforeEach(() => { db.states.clear(); db.events.length = 0; });
afterEach(cleanup);

describe.each(cases)('$slug persistent progression', ({ slug, hook, resolve, support, count }) => {
  const ids = { userId: 'account-a', profileId: 'patient-a', exerciseSlug: slug };
  it('earns positive progress, then promotes at the existing evidence boundary and starts harder on the next mount', async () => {
    const args = { userId: ids.userId, profileId: ids.profileId };
    const first = renderHook(() => hook(args));
    await waitFor(() => expect(first.result.current.loaded).toBe(true));
    expect(first.result.current.startingLevel).toBe(1);
    const initial = resolve({ sessionAdaptationDifficulty: 1, clinicalLevel: 1, supportBaseline: 0 });
    await act(async () => {
      for (let i = 0; i < count; i++) first.result.current.recordTrialOutcome({ correct: true, support });
      expect((await first.result.current.flushAtSessionEnd({ sessionId: 'practice-1' })).ok).toBe(true);
    });
    const earned = await loadProgressionState(ids);
    expect(earned.progressPct).toBeGreaterThan(0);
    expect(earned.currentLevel).toBe(1);
    expect(earned.supportBaseline).toBe(0);
    expect(earned.consecutiveStruggleSessions).toBe(0);
    first.unmount();

    // Seed a near-boundary state only to avoid hundreds of synthetic trials.
    // Promotion itself is still earned by the real hook and saved normally.
    await saveProgressionState({ ...earned, progressPct: 99 });
    const next = renderHook(() => hook(args));
    await waitFor(() => expect(next.result.current.loaded).toBe(true));
    expect(next.result.current.startingLevel).toBe(1);
    await act(async () => {
      for (let i = 0; i < count; i++) next.result.current.recordTrialOutcome({ correct: true, support });
      expect((await next.result.current.flushAtSessionEnd({ sessionId: 'practice-2' })).ok).toBe(true);
    });
    const promoted = await loadProgressionState(ids);
    expect(promoted.currentLevel).toBe(2);
    expect(promoted.lastSessionId).toBe('practice-2');
    expect(promoted.progressPct).toBe(0);
    expect(promoted.supportBaseline).toBe(0);
    expect(db.events[db.events.length - 1]).toMatchObject({
      profile_id: ids.profileId, exercise_slug: slug, prev_level: 1, next_level: 2, leveled_up: true,
    });
    next.unmount();

    const resumed = renderHook(() => hook(args));
    await waitFor(() => expect(resumed.result.current.loaded).toBe(true));
    expect(resumed.result.current.startingLevel).toBe(2);
    const harder = resolve({ sessionAdaptationDifficulty: 1, clinicalLevel: resumed.result.current.startingLevel, supportBaseline: resumed.result.current.state?.supportBaseline });
    // Two documented ladders consolidate at the same content tier on L2;
    // require their next genuine promotion to increase the difficulty floor.
    if (slug === 'category-fluency' || slug === 'semantic-features') {
      expect(harder.clinicalFloor).toBe(initial.clinicalFloor);
      resumed.unmount();
      await saveProgressionState({ ...promoted, progressPct: 99 });
      const consolidation = renderHook(() => hook(args));
      await waitFor(() => expect(consolidation.result.current.loaded).toBe(true));
      await act(async () => {
        for (let i = 0; i < count; i++) consolidation.result.current.recordTrialOutcome({ correct: true, support });
        expect((await consolidation.result.current.flushAtSessionEnd({ sessionId: 'practice-3' })).ok).toBe(true);
      });
      consolidation.unmount();
      const advanced = renderHook(() => hook(args));
      await waitFor(() => expect(advanced.result.current.loaded).toBe(true));
      expect(advanced.result.current.startingLevel).toBe(3);
      expect(resolve({ sessionAdaptationDifficulty: 1, clinicalLevel: advanced.result.current.startingLevel, supportBaseline: advanced.result.current.state?.supportBaseline }).clinicalFloor).toBeGreaterThan(initial.clinicalFloor);
      advanced.unmount();
    } else {
      expect(harder.clinicalFloor).toBeGreaterThan(initial.clinicalFloor);
      resumed.unmount();
    }

    const other = renderHook(() => hook({ userId: ids.userId, profileId: 'patient-b' }));
    await waitFor(() => expect(other.result.current.loaded).toBe(true));
    expect(other.result.current.startingLevel).toBe(1);
    expect(other.result.current.state?.progressPct).toBe(0);
  });

  it('does not level up from a session of incorrect answers even near 100%', async () => {
    await saveProgressionState({ ...defaultProgressionState(ids), progressPct: 99 });
    const run = renderHook(() => hook({ userId: ids.userId, profileId: ids.profileId }));
    await waitFor(() => expect(run.result.current.loaded).toBe(true));
    await act(async () => {
      for (let i = 0; i < count; i++) run.result.current.recordTrialOutcome({ correct: false, support });
      await run.result.current.flushAtSessionEnd({ sessionId: 'struggle-session' });
    });
    const state = await loadProgressionState(ids);
    expect(state.currentLevel).toBe(1);
    expect(state.supportBaseline).toBe(1);
    expect(state.consecutiveStruggleSessions).toBe(1);
  });
});
