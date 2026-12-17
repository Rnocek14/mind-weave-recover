const {JSDOM}=require('jsdom')
const assert=require('node:assert/strict')
const html=require('node:fs').readFileSync(__dirname+'/Communities-Preview.html','utf8')
module.exports=async function({roster,start,check,x,login,a,db,lesson,save}){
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
 let spoken=''
 w.SpeechSynthesisUtterance=class{constructor(text){this.text=text}}
 w.speechSynthesis={speak:u=>{spoken=u.text},cancel:()=>{}}
 const photos=async()=>{
  for(let i=0;i<3;i++){
   assert.match(d.querySelector('img.photo').src,/^data:image/)
   if(!i)await click('First letter')
   await click('Show word');await click(i===2?'Continue':'Next picture')
  }
 }
 const js=d.querySelector('script').textContent
 try{
 w.eval(js)
 await enter('bad');locked()
 await enter('2468');await click('Margaret');await click('Choose someone else')
 await click('Robert');await click('Confirm and hand over')
 assert(!d.querySelector('main').textContent.includes('Robert'))
 await click('Start practice');await click('hint');await click('Show answer');assert.match(d.querySelector('main').textContent,/Comb/)
 for(let block=1;block<4;block++){
  if(d.querySelector('.photo'))await photos()
  else await click('Next activity')
 }
 if(!d.querySelector('form'))await click('Finish')
 locked()
 await enter('2468');await click('Margaret');await click('Confirm');await click('Start practice')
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
 await login(a)
 let poll,timeout;const realTimeout=w.setTimeout.bind(w)
 w.setInterval=fn=>{poll=fn}
 w.setTimeout=(fn,ms)=>{if(ms===90000)timeout=fn;else return realTimeout(fn,ms)}
 w.communityTestAdapter={device:x,login:roster,start,lesson,save,valid:check,end:async(h,d,r)=>h&&check(h,d,r)}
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
