const {JSDOM}=require('jsdom')
const assert=require('node:assert/strict')
const html=require('node:fs').readFileSync(__dirname+'/Communities-Preview.html','utf8')
module.exports=async function({roster,start,check,x,login,a,db,lesson,save,prompt,answer,stats,review,adjustment}){
 const {window:w}=new JSDOM(html,{runScripts:'outside-only'})
 const d=w.document
 const wait=()=>new Promise(r=>setTimeout(r,45))
 const click=async name=>{
  const btn=[...d.querySelectorAll('button')].find(b=>b.textContent.includes(name))
  assert(btn,name+d.querySelector("main").textContent);btn.click();await wait()
 }
 const enter=async code=>{
  if(d.querySelector('[type=email]'))d.querySelector('[type=email]').value='staff@example.invalid'
  d.querySelector('[type=password]').value=code
  await click('Open roster')
 }
 const locked=()=>{assert.match(d.body.querySelector('main').textContent,/Staff sign-in/);assert.doesNotMatch(d.body.textContent.split('const view=')[0],/Robert|Margaret/)}
 let spoken='',starts=0,stops=0
 w.SpeechRecognition=class{
  start(){starts++;this.onstart();const result=[{transcript:'Synthetic response',confidence:.7}];result.isFinal=true;this.onresult({results:[result]})}
  stop(){stops++}
 }
 w.SpeechSynthesisUtterance=class{constructor(text){this.text=text}}
 w.speechSynthesis={speak:u=>{spoken=u.text},cancel:()=>{}}
 const photos=async()=>{
  for(let i=0;i<3;i++){
   assert.match(d.querySelector('img.photo').src,/^data:image/)
   if(!i){
    const before=starts
    await click('Try voice input')
    assert.equal(starts,before)
    await click('Listen once')
    assert.match(d.querySelector('main').textContent,/synthetic response/)
    await click('First letter')
   }
   const oldStops=stops
   await click('Show word')
   if(i===0)assert(stops>oldStops)
   assert(!d.querySelector('main').textContent.includes('synthetic response'))
   await click(i===2?'Continue':'Next picture')
  }
 }
 const js=d.querySelector('script').textContent
 try{
 w.eval(js)
 await enter('bad');locked()
 await enter('2468');await click('Review finished');assert.match(d.querySelector('main').textContent,/Revealed after hint/);await click('Back');await click('Margaret');await click('Choose someone else')
 await click('Robert');await click('Confirm and hand over')
 assert(!d.querySelector('main').textContent.includes('Robert'))
 await click('Start practice');await click('hint');await click('Show answer');assert.match(d.querySelector('main').textContent,/Comb/)
 for(let block=1;block<4;block++){
  if(d.querySelector('.photo'))await photos()
  else await click('Next activity')
 }
 if(!d.querySelector('form'))await click('Finish')
 locked()
 await enter('2468');await click('Review finished');assert.match(d.querySelector('main').textContent,/Robert K./);await click('Back');await click('Margaret');await click('Confirm');await click('Start practice')
 for(let i=0;i<3;i++){
  const buttons=[...d.querySelectorAll('.choice')]
  assert.equal(buttons.length,2)
  assert(buttons.every(b=>b.querySelector('img').src.startsWith('data:image/')))
  const index=buttons.findIndex(b=>b.textContent.toLowerCase()===spoken.toLowerCase())
  assert(index>=0);buttons[i===1?1-index:index].click();await wait()
  assert.match(d.querySelector('p').textContent,i===1?/word was/:/right/)
  await click(i===2?'Continue':'Next picture')
 }
 await photos();locked()
 const audio=w.speechSynthesis
 w.speechSynthesis=undefined
 await enter('2468');await click('Margaret');await click('Confirm');await click('Start practice')
 await click('Skip');assert.match(d.querySelector('main').textContent,/Skipped/)
 await click('Stop');locked()
 w.speechSynthesis=audio
 await enter('2468');w.dispatchEvent(new w.Event('pagehide'));locked()
 await enter('2468')
 await click('Joseph');await click('Confirm');await click('Start practice')
 assert.match(d.querySelector('main').textContent,/The Lamp/)
 await click('Show me')
 assert.match(d.querySelector('[role=status]').textContent,/brighter/i)
 d.querySelector('[aria-label="Next scene"]').click();await wait()
 assert.match(d.querySelector('main').textContent,/The Ball/)
 await click('Finish practice');locked()
 await enter('2468')
 await click('Manage sites');await click('Meadow Ridge')
 assert.match(d.querySelector('main').textContent,/Louise C/)
 assert(!d.querySelector('main').textContent.includes('Margaret'))
 await click('Enroll resident');await click('Cancel')
 await click('Enroll resident');await click('Confirm change')
 assert.match(d.querySelector('main').textContent,/Awaiting a plan/)
 const cardClick=async(label,action)=>{
  const card=[...d.querySelectorAll('article')].find(el=>el.querySelector('strong').textContent===label&&[...el.querySelectorAll('button')].some(b=>b.textContent===action))
  assert(card,action)
  ;[...card.querySelectorAll('button')].find(b=>b.textContent===action).click()
  await wait();await click('Confirm change')
 }
 await cardClick('Dana E.','Invite support')
 await cardClick('Dana E.','Cancel invitation')
 await cardClick('Louise C.','Pictures')
 await click('Back to roster');await click('Louise');await click('Confirm and hand over')
 assert.match(d.querySelector('main').textContent,/Picture naming/)
 assert(!d.querySelector('main').textContent.includes('Sound practice'))
 await click('Stop');locked()
 await enter('2468');await click('Manage sites');await click('Meadow Ridge')
 await cardClick('Louise C.','End enrollment');await click('Back to roster')
 assert(!d.querySelector('main').textContent.includes('Louise'))
 await click('Lock tablet');locked()
 await login(a)
 let poll,timeout;const realTimeout=w.setTimeout.bind(w)
 w.setInterval=fn=>{poll=fn}
 w.setTimeout=(fn,ms)=>{if(ms===90000)timeout=fn;else return realTimeout(fn,ms)}
 w.communityTestAdapter={device:x,login:roster,start,lesson,prompt,answer,stats,review,adjustment,valid:check,end:async(h,d,r)=>h&&check(h,d,r)}
 w.eval(js)
 await enter('fake');assert(!d.querySelector('main').textContent.includes('Margaret'))
 timeout();locked()
 await enter('fake');await click('Robert');await click('Confirm');await click('Start practice')
 for(let k=0;k<4&&!d.querySelector('.photo');k++)await click('Next activity')
 await click('First letter');await click('Show word');await click('Stop');locked()
 await db.exec('reset role')
 assert.equal((await db.query("select count(*)::int n from ns_communities.preview_attempts where outcome='hint_reveal'")).rows[0].n,1)
 await login(a)
 await enter('fake');await click('Robert');await click('Confirm');await click('Start practice')
 await db.exec('reset role;update ns_communities.members set revoked_at=now()');await login(a)
 await poll();locked()
 console.log('Demo, lock, SQL-backed start, stop, restart and revocation passed')
 }finally{w.close()}
}
