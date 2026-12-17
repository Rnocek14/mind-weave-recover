import {aggregatePerformanceSignals,generateDailyLesson} from '../src/lib/dailyLessonEngine.ts'
import {getAccessibleExercises,SEVERE_APHASIA_FRIENDLY_EXERCISES} from '../src/lib/exerciseGating.ts'
import {isPolishedExercise} from '../src/lib/polishedExercises.ts'

import {buildProgressionPlanningSignals} from '../src/lib/progressionPlanningSignals.ts'

export const examples = {
 'photo-naming':['Picture naming','☕','What is this?','You might drink this at breakfast.','Coffee'],
 'two-clues':['Two clues','', 'It has teeth. It tidies your hair. What is it?','It starts with C.','Comb'],
 'describe-guess':['Describe it','🍎','Describe this fruit.','What color is it?','It is red and crunchy.'],
 'category-fluency':['Categories','','Name a fruit.','Think of something yellow.','Banana'],
 'fix-sentence':['Fix the sentence','','She walk to work.','Change the word walk.','She walks to work.'],
 'thought-continuation':['Finish a thought','','When I am thirsty, I…','Think about a drink.','I drink water.'],
 'narrative-retell':['Retell a story','','Sam lost his keys. He found them in his coat. What happened?','Where were the keys?','Sam found his lost keys in his coat.'],
 'detective-mind':['Reasoning','','The sidewalk is wet. People carry umbrellas. Why?','Think of the weather.','It is raining.'],
 'minimal-pairs':['Sound practice','','Listen to these words. Pin. Bin.','Listen to the first sound.','Pin. Bin.']
}
export function plan(input,enrollment){
 const {scores,severe,approved,readiness}=input
 if(input.enrollment!==enrollment||typeof severe!=='boolean'||!Array.isArray(approved)||
   !['motor','vision','attention','confidence'].every(k=>Number.isFinite(scores?.[k])&&scores[k]>=0&&scores[k]<=(k==='confidence'?1:10))||
   !Number.isInteger(readiness?.fatigue_rating)||readiness.fatigue_rating<1||readiness.fatigue_rating>5)
   throw Error('Review required')
 const allowed=getAccessibleExercises(scores).filter(id=>approved.includes(id)&&isPolishedExercise(id)&&Object.hasOwn(examples,id)&&(!severe||SEVERE_APHASIA_FRIENDLY_EXERCISES.includes(id)))
 if(!allowed.length)throw Error('No available exercise')
 const profile=severe?{impairments:{speech:[],motor:[],visual:[],cognitive:[]},extraction_metadata:{severe_aphasia_mode:true}}:null
 if(!Array.isArray(input.progression))throw Error('Missing progression')
 const signals=buildProgressionPlanningSignals(input.progression.filter(row=>allowed.includes(row.exercise_slug))).byExercise
 const lesson=generateDailyLesson(scores,profile,allowed,aggregatePerformanceSignals([],[]),[],'assisted',readiness,null,null,null,null,null,null,null,signals)
 if(!lesson.blocks.length||lesson.blocks.some(b=>!allowed.includes(b.exerciseId)))throw Error('Review required')
 return lesson.blocks.map(({exerciseId,duration,priority,adaptations})=>({exerciseId,duration,priority,adaptations}))
}
export function fixture(enrollment){
 const severe=enrollment===0
 return {enrollment,severe,progression:[{exercise_slug:'two-clues',current_level:2,stable_level:2,progress_pct:25,consecutive_struggle_sessions:2,consecutive_success_sessions:0}],scores:{vision:9,motor:9,attention:[6,9,7,8][enrollment],confidence:.95},
 approved:[['photo-naming','minimal-pairs'],['photo-naming','two-clues','describe-guess','category-fluency'],['category-fluency','thought-continuation','two-clues'],['photo-naming','detective-mind','narrative-retell']][enrollment],
 readiness:{fatigue_rating:[4,2,3,1][enrollment]}}
}
