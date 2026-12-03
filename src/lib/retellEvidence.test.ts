import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { retellEvidence } from './retellEvidence';
import { EngagementMonitor } from './engagementMonitor';
import { useNarrativeRetellGame } from '@/hooks/useNarrativeRetellGame';

it('preserves equal coverage and different cue dependency without inventing response latency', () => {
  for (const level of [0, 3]) {
    const monitor = new EngagementMonitor();
    const evidence = retellEvidence(0.75, false, level, 0);
    expect(evidence).toMatchObject({correct:true, gradedScore:0.75, cueLevel:level});
    expect(evidence).not.toHaveProperty('reactionTimeMs');
    for (let i = 0; i < 6; i++) monitor.addTrial({...evidence,timestamp:i});
    expect(monitor.assessState().signals).toMatchObject({cueDependency:level / 3, rtTrend:0, latencySpike:false});
  }
  expect(retellEvidence(0, true, 0, 1)).toMatchObject({correct:false, timedOut:true, cueLevel:1});
});
it.each([[1,2],[3,2],[2,2]])('delivers the next story after a tier decision %i to %i', (start, target) => {
  const { result } = renderHook(() => useNarrativeRetellGame(3,start));
  const first = result.current.currentStory!;
  act(() => result.current.setActiveTier(target));
  expect(result.current.currentStory!.id).toBe(first.id);
  act(() => result.current.nextStory());
  expect(result.current.currentStory!.tier).toBe(target);
});
