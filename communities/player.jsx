import React,{useEffect,useState,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {useMinimalPairsGame} from '../src/hooks/useMinimalPairsGame'
import {getTrialsForLevel} from '../src/data/photoBank'

function say(word,fail){
 const synth=window.speechSynthesis
 if(!synth||!window.SpeechSynthesisUtterance){fail();return}
 synth.cancel()
 const utterance=new SpeechSynthesisUtterance(word)
 utterance.lang='en-US'
 utterance.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))fail()}
 try{synth.speak(utterance)}catch{fail()}
}
function Round({round,word,options,done,answer,next,exit,photo}){
 const [failed,setFailed]=useState(!window.speechSynthesis||!window.SpeechSynthesisUtterance)
 const [busy,setBusy]=useState(false)
 const [hint,setHint]=useState(false)
 const guard=useRef(false)
 const speak=()=>say(photo?'What is this?':word,()=>setFailed(true))
 useEffect(()=>{speak();return ()=>window.speechSynthesis?.cancel()},[])
 async function choose(index){
  if(guard.current||done)return
  guard.current=true
  setBusy(true)
  try{await answer(index,hint)}catch{exit(true)}
 }
 return <section>
  <small>{photo?'Picture naming':'Sound practice'} · {round+1} of 3</small>
  <h1>{photo?'What is this?':'Tap what you hear'}</h1>
  {photo?<img className="photo" src={options[0].imageUrl} alt="Practice picture"/>:
   <div className="choices">{options.map((item,i)=>
    <button key={i} className="choice" disabled={busy||done||failed} onClick={()=>choose(i)}>
     <img src={item.imageUrl} alt=""/>{item.target}
    </button>)}</div>}
  {done?<><p aria-live="polite">{done}</p><button onClick={next}>{round===2?'Continue':'Next picture'}</button></>:
   failed&&!photo?<><p>Sound unavailable. Skip without a score.</p><button onClick={()=>choose(-1)}>Skip</button></>:
   <>{photo&&<><p aria-live="polite">{hint?'Starts with '+word[0].toUpperCase():'Say the name aloud.'}</p>
    <button disabled={busy} onClick={()=>choose(0)}>Show word</button></>}
    <button className="light" disabled={busy} onClick={()=>photo?setHint(true):speak()}>{photo?'First letter':'Hear again'}</button></>}
  <button className="stop" onClick={()=>exit(false)}>Stop</button>
 </section>
}
function Pairs({level,save,finish,exit}){
 const {state,selectAnswer,nextTrial}=useMinimalPairsGame({difficultyLevel:level,totalTrials:3})
 const t=state.currentTrial
 const [skipped,skip]=useState(false)
 if(!t||state.totalTrials!==3)return <button onClick={()=>exit(true)}>Return to staff</button>
 return <Round key={state.trialIndex} round={state.trialIndex} options={[t.trial1,t.trial2]} word={t.targetWord}
  done={skipped?'Skipped':state.showFeedback?(state.isCorrect?'That’s right. ':'The word was ')+t.targetWord:null}
  answer={async i=>{
   const outcome=i<0?'skipped':i===t.targetIndex?'matched':'other'
   await save(state.trialIndex,t.pair.id,outcome)
   if(i<0)skip(true);else selectAnswer(i)
  }} next={()=>{skip(false);if(state.trialIndex===2)finish();else nextTrial()}} exit={exit}/>
}
function Naming({level,save,finish,exit}){
 const [items]=useState(()=>getTrialsForLevel(level,3))
 const [i,set]=useState(0)
 const [shown,reveal]=useState(false)
 const t=items[i]
 if(!t)return <button onClick={()=>exit(true)}>Return to staff</button>
 return <Round key={i} round={i} word={t.target} photo options={[t]} exit={exit}
  answer={async(_,hint)=>{await save(i,t.id,hint?'hint_reveal':'reveal');reveal(true);say(t.target,()=>{})}}
  done={shown?t.target:null} next={()=>{if(i===2)finish();else{set(i+1);reveal(false)}}}/>
}
export function mount(container,props){
 const root=createRoot(container)
 const Game=props.slug==='minimal-pairs'?Pairs:Naming
 root.render(<Game {...props}/>)
 return ()=>root.unmount()
}
