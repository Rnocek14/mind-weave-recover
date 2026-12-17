import {MAYA_VOICE_ID} from '../src/lib/constants/voice.ts'
let player,resource,request
export function stopGlobalTTS(){
 request?.abort()
 request=null
 player?.pause()
 player=null
 if(resource)URL.revokeObjectURL(resource)
 resource=null
 window.speechSynthesis?.cancel()
}
export async function speak(text,onFailure=()=>{}){
 stopGlobalTTS()
 const transport=window.communityTestAdapter?.synthesize
 if(transport){
  const controller=new AbortController()
  request=controller
  try{
   const blob=await transport({text,voiceId:MAYA_VOICE_ID,mode:'natural'},controller.signal)
   if(controller.signal.aborted)return
   if(!blob.type.startsWith('audio/'))throw Error('Audio unavailable')
   resource=URL.createObjectURL(blob)
   player=new Audio(resource)
   player.onended=()=>{if(request===controller)stopGlobalTTS()}
   await player.play()
   return
  }catch{
   if(controller.signal.aborted)return
   stopGlobalTTS()
  }
 }
 try{
  const utterance=new SpeechSynthesisUtterance(text)
  utterance.lang='en-US'
  utterance.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))onFailure()}
  window.speechSynthesis.speak(utterance)
 }catch{onFailure()}
}
export function useTextToSpeech(){return {speak}}
