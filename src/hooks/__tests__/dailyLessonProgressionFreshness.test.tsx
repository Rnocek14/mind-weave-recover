import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useDailyLesson } from '@/hooks/useDailyLesson';
import { generateDailyLesson } from '@/lib/dailyLessonEngine';

const fixture = vi.hoisted(() => ({
  levels: new Map<string, number>(),
  requests: [] as string[],
  hold: null as null | Promise<void>,
  assessment: { id: 'assessment-a', completed: true, vision_score: 8, motor_score: 8, attention_score: 8, confidence_score: 0.9 },
  scores: { vision: 8, motor: 8, attention: 8, confidence: 0.9 },
  exercises: ['photo-naming', 'meaning-match', 'minimal-pairs'],
}));
vi.mock('@/contexts/AssessmentContext', () => ({ useAssessmentContext: () => ({ currentAssessment: fixture.assessment, previousAssessment: null }) }));
vi.mock('@/hooks/useExerciseGating', () => ({ useExerciseGating: () => ({ capabilityScores: fixture.scores, accessibleExercises: fixture.exercises }) }));
vi.mock('@/hooks/useDailyReadiness', () => ({ useDailyReadiness: () => ({ todayCheckin: null, isLoading: false }) }));
vi.mock('@/hooks/useAdaptiveDecisionLog', () => ({ useAdaptiveDecisionLog: () => ({ logDecision: async () => {} }) }));
vi.mock('@/lib/exerciseRecency', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/exerciseRecency')>(), fetchRecentExerciseUsage: async () => [] }));
vi.mock('@/lib/dailyLessonEngine', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/dailyLessonEngine')>();
  return { ...real, generateDailyLesson: vi.fn(real.generateDailyLesson) };
});
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let profile = '';
      const api = {
        select: () => api,
        eq: (key: string, value: string) => { if (key === 'profile_id') profile = value; return api; },
        gte: () => api,
        limit: async () => {
          if (table === 'sessions' && profile === 'patient-a' && fixture.hold) await fixture.hold;
          return { data: [], error: null };
        },
        order: () => {
          if (table !== 'clinical_progression_state') return api;
          fixture.requests.push(profile);
          const level = fixture.levels.get(profile) ?? 1;
          return Promise.resolve({ data: [{
            exercise_slug: 'photo-naming', current_level: level, progress_pct: 0,
            support_baseline: 0, stable_level: level, consecutive_success_sessions: 3,
            consecutive_struggle_sessions: 0,
          }], error: null });
        },
      };
      return api;
    },
  },
}));

beforeEach(() => {
  fixture.levels.clear(); fixture.requests.length = 0; fixture.hold = null;
  sessionStorage.clear(); vi.clearAllMocks();
});
afterEach(cleanup);

const latestLevel = () => {
  const calls = vi.mocked(generateDailyLesson).mock.calls;
  return calls[calls.length - 1]?.[14]?.get('photo-naming')?.currentLevel;
};

describe('daily lesson longitudinal freshness', () => {
  it('reads the current level after a remount, even within the previous cache window', async () => {
    sessionStorage.setItem('dailyLessonCache', JSON.stringify({
      profileId: 'patient-a', assessmentId: 'assessment-a', timestamp: Date.now(),
      lesson: { blocks: [], stale: true }, performanceSignals: {},
    }));
    fixture.levels.set('patient-a', 1);
    const first = renderHook(() => useDailyLesson('account-a', 'patient-a', null));
    await waitFor(() => expect(first.result.current.lesson).not.toBeNull());
    expect(fixture.requests).toEqual(['patient-a']);
    expect(latestLevel()).toBe(1);
    expect(first.result.current.lesson).not.toHaveProperty('stale');
    first.unmount();

    fixture.levels.set('patient-a', 4);
    const next = renderHook(() => useDailyLesson('account-a', 'patient-a', null));
    await waitFor(() => expect(next.result.current.lesson).not.toBeNull());
    expect(fixture.requests).toEqual(['patient-a', 'patient-a']);
    expect(latestLevel()).toBe(4);
  });

  it('does not publish an old patient plan when an earlier request resolves late', async () => {
    fixture.levels.set('patient-a', 1);
    fixture.levels.set('patient-b', 5);
    let release!: () => void;
    fixture.hold = new Promise<void>(resolve => { release = resolve; });
    const run = renderHook(({ profile }) => useDailyLesson('account-a', profile, null), {
      initialProps: { profile: 'patient-a' },
    });
    run.rerender({ profile: 'patient-b' });
    await waitFor(() => expect(run.result.current.lesson).not.toBeNull());
    const bLesson = run.result.current.lesson;
    expect(latestLevel()).toBe(5);
    await act(async () => { release(); await fixture.hold; });
    expect(run.result.current.lesson).toBe(bLesson);
    expect(latestLevel()).toBe(5);
  });
});
