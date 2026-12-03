import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import {useTwoCluesGame} from './useTwoCluesGame';
vi.mock('@/contexts/KidsModeContext',()=>({useKidsMode:()=>({kidsMode:false})}));
vi.mock('@/hooks/useGameSounds',()=>({useGameSounds:()=>({})}));
afterEach(cleanup);
it.each([[1,10,3],[10,1,1],[5,5,2]])('Two Clues engine %i to %i delivers puzzle tier %i',(start,end,tier)=>{
 const {result}=renderHook(()=>useTwoCluesGame({roundCount:4,initialEngineLevel:start}));
 const answered=result.current.currentPuzzle;
 act(()=>result.current.adaptUpcomingPuzzles(end));
 expect(result.current.currentPuzzle).toBe(answered);
 act(()=>result.current.nextRound());
 expect(result.current.currentPuzzle?.difficulty).toBe(tier);
 expect(result.current.currentPuzzle?.id).not.toBe(answered?.id);
});
