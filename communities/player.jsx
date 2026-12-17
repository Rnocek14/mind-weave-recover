import {useSpeechRecognition} from '../src/hooks/useSpeechRecognition'
import {getVoiceGuidance} from '../src/lib/voiceGuidanceMap'
import React,{useEffect,useState,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {useMinimalPairsGame} from '../src/hooks/useMinimalPairsGame'
import {getTrialsForLevel} from '../src/data/photoBank'

import {FunctionalScenePlayer} from '../src/components/FunctionalScenePlayer'
import {speak as say,stopGlobalTTS} from './speech-stop'
function Scenes({finish,exit}){
 return <section className="scene"><small>Practice only · Voice is optional. Your browser may process speech externally.</small>
  <FunctionalScenePlayer/>
  <button onClick={finish}>Finish practice</button>
  <button className="stop" onClick={()=>exit(false)}>Stop</button>
 </section>
}
function VoiceTry(){
 const [heard,setHeard]=useState('')
 const [allowed,setAllowed]=useState(false)
 const listener=useSpeechRecognition({onResult:setHeard,enabled:allowed,autoStart:false})
 if(!listener.isSupported)return <small>Microphone unavailable. You can still practice aloud.</small>
 if(!allowed)return <button className="light" onClick={()=>setAllowed(true)}>Try voice input</button>
 return <div><small>Use fictional examples only. Your browser may send audio to its speech provider. NeuroSpark does not save these words.</small>
 <button className="light" onClick={()=>{
  if(listener.isListening)listener.stopListening()
  else {stopGlobalTTS();setHeard('');listener.startListening()}
 }}>{listener.isListening?'Stop listening':'Listen once'}</button>
 <div aria-live="polite">{heard?'Heard “'+heard+'”':listener.error?'No reliable response. Continue without voice.':''}</div></div>
}
function Round({round,word,options,done,answer,next,exit,photo}){
 const [failed,setFailed]=useState(!window.speechSynthesis||!window.SpeechSynthesisUtterance)
 const [busy,setBusy]=useState(false)
 const [hint,setHint]=useState(false)
 const guard=useRef(false)
 const guide=getVoiceGuidance(photo?'photo-naming':'minimal-pairs')
 const speak=()=>say(photo?guide.voiceTask:word,()=>setFailed(true))
 useEffect(()=>{speak();return ()=>stopGlobalTTS()},[])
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
    <button disabled={busy} onClick={()=>choose(0)}>Show word</button>
    {!busy&&<VoiceTry/>}</>}
    <button className="light" disabled={busy} onClick={()=>photo?setHint(true):speak()}>{photo?'First letter':'Hear again'}</button></>}
  {!done&&<button className="light" onClick={()=>say(guide.voiceReminder,()=>setFailed(true))}>Hear instructions</button>}
  <button className="stop" onClick={()=>exit(false)}>Stop</button>
 </section>
}
function Pairs({level,save,issue,finish,exit}){
 const {state,selectAnswer,nextTrial}=useMinimalPairsGame({difficultyLevel:level,totalTrials:3})
 const t=state.currentTrial
 const [skipped,skip]=useState(false)
 const [issued,setIssued]=useState(null)
 useEffect(()=>{
  let active=true
  if(t)issue(state.trialIndex,t.pair.id,t.targetIndex).then(side=>{
   if(active)setIssued({index:state.trialIndex,side})
  }).catch(()=>{if(active)exit(true)})
  return ()=>{active=false}
 },[state.trialIndex])
 if(t&&issued?.index!==state.trialIndex)return <button onClick={()=>exit(false)}>Stop</button>
 if(!t||state.totalTrials!==3)return <button onClick={()=>exit(true)}>Return to staff</button>
 const target=issued.side===0?t.pair.word1:t.pair.word2
 return <Round key={state.trialIndex} round={state.trialIndex} options={[t.trial1,t.trial2]} word={target}
  done={skipped?'Skipped':state.showFeedback?(state.isCorrect?'That’s right. ':'The word was ')+target:null}
  answer={async i=>{
   const expected=i<0?'skipped':i===issued.side?'matched':'other'
   await save(state.trialIndex,i<0?'skip':String(i),expected)
   if(i<0)skip(true);else selectAnswer(i===issued.side?t.targetIndex:1-t.targetIndex)
  }} next={()=>{skip(false);if(state.trialIndex===2)finish();else nextTrial()}} exit={exit}/>
}
function Naming({level,save,issue,finish,exit}){
 const [items]=useState(()=>getTrialsForLevel(level,3))
 const [i,set]=useState(0)
 const [shown,reveal]=useState(false)
 const t=items[i]
 if(!t)return <button onClick={()=>exit(true)}>Return to staff</button>
 return <Round key={i} round={i} word={t.target} photo options={[t]} exit={exit}
  answer={async(_,hint)=>{const action=hint?'hint_reveal':'reveal';await issue(i,t.id,-1);await save(i,action,action);reveal(true);say(t.target,()=>{})}}
  done={shown?t.target:null} next={()=>{if(i===2)finish();else{set(i+1);reveal(false)}}}/>
}
export function mount(container,props){
 const root=createRoot(container)
 const Game=props.slug==='functional-scenes'?Scenes:props.slug==='minimal-pairs'?Pairs:Naming
 root.render(<Game {...props}/>)
 return ()=>{stopGlobalTTS();root.unmount()}
}
