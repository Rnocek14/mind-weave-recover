import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import {useAbstractCompareGame} from './useAbstractCompareGame';
import {useMultiStepPlanningGame} from './useMultiStepPlanningGame';
import {useMeaningMatchGame} from './useMeaningMatchGame';
import {useDetectiveMindGame} from './useDetectiveMindGame';

function useMeaning(tier: number) {
  return useMeaningMatchGame(3,tier * 3);
}
function useDetective(tier: number) {
  const game = useDetectiveMindGame(3,tier * 3);
  return {...game, currentItem:game.currentCase, nextItem:game.nextCase};
}
const cases = [
  {name:'Abstract Compare', useGame:(tier: number) => useAbstractCompareGame(3,tier)},
  {name:'Multi-Step Planning', useGame:(tier: number) => useMultiStepPlanningGame(3,tier)},
  {name:'Meaning Match', useGame:useMeaning},
  {name:'Detective Mind', useGame:useDetective},
];
afterEach(cleanup);
describe.each(cases)('$name', ({useGame}) => {
  it.each([[1,3],[3,1],[2,2]])('preserves feedback and delivers eligible content after tier %i → %i', (start, target) => {
    const {result} = renderHook(() => useGame(start));
    const answered = result.current.currentItem!;
    act(() => result.current.setActiveTier(target as 1|2|3));
    expect(result.current.currentItem).toBe(answered);
    act(() => result.current.nextItem());
    const next = result.current.currentItem!;
    expect(next.id).not.toBe(answered.id);
    expect(Math.abs(next.tier - target)).toBeLessThanOrEqual(1);
  });
});
