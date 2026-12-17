import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
const file=path=>fileURLToPath(new URL(path,import.meta.url))
const result=await build({stdin:{contents:`
 export * from './planner.js'
 export {generateDailyLesson,aggregatePerformanceSignals} from '../src/lib/dailyLessonEngine.ts'
 export {getAccessibleExercises,filterForSeverity} from '../src/lib/exerciseGating.ts'
 export {buildProgressionPlanningSignals} from '../src/lib/progressionPlanningSignals.ts'
`,resolveDir:file('.')},bundle:true,write:false,format:'esm',drop:['console'],define:{'process.env.NODE_ENV':'"production"'},alias:{'@':file('../src'),'@/integrations/supabase/client':file('./no-client.js')}})
const core=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const {generateDailyLesson,aggregatePerformanceSignals,plan,fixture}=core
for(let i=0;i<4;i++){
 const input=fixture(i)
 const profile=input.severe?{impairments:{speech:[],motor:[],visual:[],cognitive:[]},extraction_metadata:{severe_aphasia_mode:true}}:null
 const accessible=core.getAccessibleExercises(input.scores).filter(id=>input.approved.includes(id))
 const baseline=()=>generateDailyLesson(input.scores,profile,accessible,aggregatePerformanceSignals([],[]),[],'assisted',input.readiness,null,null,null,null,null,null,null,core.buildProgressionPlanningSignals(input.progression.filter(r=>accessible.includes(r.exercise_slug))).byExercise).blocks
 const before=baseline()
 const actual=plan(input,i)
 assert.deepEqual(actual,before.map(({exerciseId,duration,priority,adaptations})=>({exerciseId,duration,priority,adaptations})))
 assert.deepEqual(baseline(),before)
 assert(actual.every(b=>input.approved.includes(b.exerciseId)))
 assert.throws(()=>plan(input,i+1))
 for(const bad of [{scores:{}},{readiness:null},{approved:[]},{severe:null},{progression:null}]){
  assert.throws(()=>plan({...input,...bad},i))
 }
}
const regular=fixture(1)
const names=x=>plan(x,1).map(b=>b.exerciseId)
assert.notDeepEqual(names(regular),names({...regular,progression:[]}))
assert.throws(()=>plan({...regular,severe:true,approved:['two-clues']},1))
assert(plan({...regular,severe:true},1).every(b=>b.exerciseId==='photo-naming'))
console.log('Planner parity, isolation, severity and longitudinal selection passed')
