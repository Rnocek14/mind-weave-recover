/** Real progression hooks and evidence rules, with isolated in-memory persistence. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useDiscoursePracticeProgression } from '@/hooks/useDiscoursePracticeProgression';
import { defaultProgressionState, loadProgressionState, saveProgressionState } from '@/lib/progression/clinicalProgression';
import { DISCOURSE_PRACTICE_SLUGS, applyDiscoursePracticeSession, describePracticeOutcome, retellPracticeOutcome, thoughtPracticeOutcome, practiceTierToEngine, startingPracticeTier, type DiscoursePracticeSlug, type DiscoursePracticeOutcome } from '@/lib/progression/discoursePracticeProgression';
import type { DescribeGuessTrialResult } from '@/hooks/useDescribeGuessGame';
import type { NarrativeTrialResult } from '@/hooks/useNarrativeRetellGame';
import type { ClinicalSignal } from '@/lib/discourseSignalScorerCore';
import { getDescribeGuessTrials } from '@/data/describeGuessBank';

const db = vi.hoisted(() => ({
  states: new Map<string, Record<string, any>>(),
  events: [] as Record<string, any>[],
  readFails: false,
  writeFails: false,
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const filters: Record<string, any> = {};
      const api = {
        select: () => api,
        eq: (col: string, val: any) => { filters[col] = val; return api; },
        maybeSingle: async () => ({
          data: db.readFails ? null : db.states.get(`${filters.profile_id}::${filters.exercise_slug}`) ?? null,
          error: db.readFails ? { message: 'offline' } : null,
        }),
        upsert: async (row: Record<string, any>) => {
          expect(table).toBe('clinical_progression_state');
          if (db.writeFails) return { error: { message: 'write failed' } };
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
beforeEach(() => {
  db.states.clear(); db.events.length = 0; db.readFails = false; db.writeFails = false;
});
afterEach(cleanup);

const signal = {
  source: 'llm', recommendedAdaptation: 'up', onTopicScore: .9,
  targetAchievementScore: .9, successScore: .9, errorType: 'fluent_correct',
} as ClinicalSignal;
const describing = (tier: number, key = 'd') => ({
  trialId: key, difficulty: tier, transcript: 'It cuts paper and has two handles',
  meaningWin: true, communicationWin: true, spokenFeatureCount: 2, promptsShown: [],
} as unknown as DescribeGuessTrialResult);
const retelling = (tier: number, key = 'n') => ({
  storyId: key, storyTier: tier, transcript: 'She left home, found the dog, and brought it back.',
  skipped: false, eventCoverage: .8,
  structureBreakdown: { beginning: { hit: 1, total: 1 }, middle: { hit: 1, total: 1 }, end: { hit: 1, total: 1 } },
} as unknown as NarrativeTrialResult);
function strong(slug: DiscoursePracticeSlug, tier: number, key: string): DiscoursePracticeOutcome {
  const evidence = slug === 'describe-guess' ? describePracticeOutcome(describing(tier, key))
    : slug === 'narrative-retell' ? retellPracticeOutcome(retelling(tier, key))
    : thoughtPracticeOutcome({ promptId: key, tier, didSpeak: true, complete: true, narrowingLevel: 0, signal });
  expect(evidence?.successful).toBe(true);
  if (!evidence) throw new Error('Missing strong evidence');
  return evidence;
}

describe.each(DISCOURSE_PRACTICE_SLUGS)('%s persistent practice progression', slug => {
  const ids = { userId: 'account-a', profileId: 'patient-a', exerciseSlug: slug };
  it('earns progress, promotes twice through real outcome rules, and resumes at the harder tier', async () => {
    const initial = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId: 'initial' }));
    await waitFor(() => expect(initial.result.current.loaded).toBe(true));
    expect(initial.result.current.startingTier).toBe(1);
    await act(async () => {
      initial.result.current.track(strong(slug, 1, 'first'), true);
      expect((await initial.result.current.flush()).ok).toBe(true);
    });
    let state = await loadProgressionState(ids);
    expect(state.progressPct).toBeGreaterThan(0);
    initial.unmount();
    for (const level of [1, 2]) {
      // Seed only the boundary; the production hook must earn the promotion.
      await saveProgressionState({ ...state, progressPct: 99 });
      const sessionId = 'promote-' + level;
      const run = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId }));
      await waitFor(() => expect(run.result.current.loaded).toBe(true));
      expect(run.result.current.startingTier).toBe(level);
      let release!: (ok: boolean) => void;
      const pending = new Promise<boolean>(resolve => { release = resolve; });
      await act(async () => {
        run.result.current.track(strong(slug, level, 'real-answer'), pending);
        const completion = run.result.current.flush();
        await Promise.resolve();
        expect((await loadProgressionState(ids)).currentLevel).toBe(level);
        release(true);
        expect(await completion).toMatchObject({ ok: true, leveledUp: true });
        expect(await run.result.current.flush()).toBe(await completion);
      });
      state = await loadProgressionState(ids);
      expect(state).toMatchObject({ currentLevel: level + 1, progressPct: 0, lastSessionId: sessionId });
      expect(db.events[db.events.length - 1]).toMatchObject({ profile_id: ids.profileId, exercise_slug: slug, prev_level: level, next_level: level + 1, leveled_up: true });
      run.unmount();
    }
    const next = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId: 'next' }));
    await waitFor(() => expect(next.result.current.loaded).toBe(true));
    expect(next.result.current.startingTier).toBe(3);
    expect(practiceTierToEngine(3, slug)).toBeGreaterThan(practiceTierToEngine(2, slug));
    next.unmount();
    const other = renderHook(() => useDiscoursePracticeProgression({ ...ids, profileId: 'patient-b', sessionId: 'other' }));
    await waitFor(() => expect(other.result.current.loaded).toBe(true));
    expect(other.result.current.startingTier).toBe(1);
    expect(other.result.current.state?.progressPct).toBe(0);
  });
  it('does not reward a failed raw event write, duplicate answers, or the same completed session', async () => {
    const run = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId: 'once' }));
    await waitFor(() => expect(run.result.current.loaded).toBe(true));
    const event = strong(slug, 1, 'one');
    await act(async () => {
      run.result.current.track(event, false);
      run.result.current.track(event, true);
      run.result.current.track(event, true);
      run.result.current.track(strong(slug, 1, 'lost'), false);
      await run.result.current.flush();
    });
    const saved = await loadProgressionState(ids);
    const expected = applyDiscoursePracticeSession(defaultProgressionState(ids), [event], 'once');
    expect(saved.progressPct).toBe(expected.progressPct);
    run.unmount();
    const retry = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId: 'once' }));
    await waitFor(() => expect(retry.result.current.loaded).toBe(true));
    await act(async () => {
      retry.result.current.track(event, true);
      expect(await retry.result.current.flush()).toMatchObject({ skipped: true });
    });
    expect((await loadProgressionState(ids)).progressPct).toBe(saved.progressPct);
  });
});

it('never replaces a saved advanced tier after an unreadable progression row', async () => {
  const ids = { userId: 'account-a', profileId: 'patient-a', exerciseSlug: 'describe-guess' as const };
  await saveProgressionState({ ...defaultProgressionState(ids), currentLevel: 3, stableLevel: 3, progressPct: 70 });
  db.readFails = true;
  const run = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId: 'offline-read' }));
  await waitFor(() => expect(run.result.current.loaded).toBe(true));
  expect(run.result.current.state).toBeNull();
  await act(async () => {
    run.result.current.track(strong(ids.exerciseSlug, 1, 'answer'), true);
    expect(await run.result.current.flush()).toMatchObject({ skipped: true });
  });
  db.readFails = false;
  expect(await loadProgressionState(ids)).toMatchObject({ currentLevel: 3, progressPct: 70 });
});
it('reports a failed progression write without showing an unearned level', async () => {
  const ids = { userId: 'account-a', profileId: 'patient-a', exerciseSlug: 'narrative-retell' as const };
  await saveProgressionState({ ...defaultProgressionState(ids), progressPct: 99 });
  const run = renderHook(() => useDiscoursePracticeProgression({ ...ids, sessionId: 'failed-save' }));
  await waitFor(() => expect(run.result.current.loaded).toBe(true));
  db.writeFails = true;
  await act(async () => {
    run.result.current.track(strong(ids.exerciseSlug, 1, 'answer'), true);
    expect(await run.result.current.flush()).toMatchObject({ ok: false });
  });
  expect(run.result.current.tier).toBe(1);
  expect(await loadProgressionState(ids)).toMatchObject({ currentLevel: 1, progressPct: 99 });
});
it('requires meaningful description, story coverage, and semantic thought evidence rather than completion alone', () => {
  expect(describePracticeOutcome({ ...describing(2), spokenFeatureCount: 0 })?.successful).toBe(false);
  expect(describePracticeOutcome({ ...describing(2), meaningWin: false })?.successful).toBe(false);
  expect(retellPracticeOutcome({ ...retelling(2), eventCoverage: .3 })?.successful).toBe(false);
  expect(retellPracticeOutcome({ ...retelling(2), skipped: true })).toBeNull();
  const incomplete = { ...retelling(2), structureBreakdown: { beginning: { hit: 1, total: 1 }, middle: { hit: 1, total: 1 }, end: { hit: 0, total: 1 } } } as NarrativeTrialResult;
  expect(retellPracticeOutcome(incomplete)?.successful).toBe(false);
  const input = { promptId: 'p', tier: 2, didSpeak: true, complete: true, narrowingLevel: 0, signal };
  expect(thoughtPracticeOutcome({ ...input, signal: { ...signal, source: 'fallback' } })).toBeNull();
  expect(thoughtPracticeOutcome({ ...input, complete: false })?.successful).toBe(false);
  expect(thoughtPracticeOutcome({ ...input, signal: { ...signal, errorType: 'off_topic' } })?.successful).toBe(false);
});
it('does not promote using easier rescue items, heavy cues, or mixed evidence; caps at three and preserves earned difficulty', () => {
  const ids = { userId: 'u', profileId: 'p', exerciseSlug: 'describe-guess' as const };
  const state = { ...defaultProgressionState(ids), currentLevel: 2, stableLevel: 2, progressPct: 99 };
  const hard = strong(ids.exerciseSlug, 2, 'hard');
  const easy = strong(ids.exerciseSlug, 1, 'easy');
  const cued = { ...hard, support: 'carrier_or_full_model' as const };
  for (const evidence of [[easy], [cued], [hard, easy]]) {
    expect(applyDiscoursePracticeSession(state, evidence, 'mixed').currentLevel).toBe(2);
  }
  const advanced = { ...state, currentLevel: 3, stableLevel: 3, progressPct: 99 };
  expect(applyDiscoursePracticeSession(advanced, [strong(ids.exerciseSlug, 3, 'advanced')], 'ceiling').currentLevel).toBe(3);
  const difficult = { ...hard, successful: false };
  const once = applyDiscoursePracticeSession(state, [difficult], 'struggle-1');
  const twice = applyDiscoursePracticeSession(once, [difficult], 'struggle-2');
  expect(twice.currentLevel).toBe(2);
  expect(startingPracticeTier(twice)).toBe(1);
});
it('selects real Describe & Guess bank items from each earned tier, not tier one after double conversion', () => {
  for (const tier of [1, 2, 3]) {
    const difficulty = practiceTierToEngine(tier, 'describe-guess');
    const items = getDescribeGuessTrials({ difficulty, count: 5 });
    expect(items).toHaveLength(5);
    expect(items.every(item => item.difficulty === tier)).toBe(true);
  }
});
