const {JSDOM}=require('jsdom')
const assert=require('node:assert/strict')
const html=require('node:fs').readFileSync(__dirname+'/Communities-Preview.html','utf8')
module.exports=async function({roster,start,check,x,login,a,db,lesson}){
 const {window:w}=new JSDOM(html,{runScripts:'outside-only'})
 const d=w.document
 const wait=()=>new Promise(r=>setTimeout(r,30))
 const click=async name=>{
  const btn=[...d.querySelectorAll('button')].find(b=>b.textContent.includes(name))
  assert(btn,name);btn.click();await wait()
 }
 const enter=async code=>{
  if(d.querySelector('[type=email]'))d.querySelector('[type=email]').value='staff@example.invalid'
  d.querySelector('[type=password]').value=code
  await click('Open roster')
 }
 const locked=()=>{assert.match(d.body.querySelector('main').textContent,/Staff sign-in/);assert.doesNotMatch(d.body.textContent.split('const view=')[0],/Robert|Margaret/)}
 const js=d.querySelector('script').textContent
 try{
 w.eval(js)
 await enter('bad');locked()
 await enter('2468');await click('Margaret');await click('Choose someone else')
 await click('Robert');await click('Confirm and hand over')
 assert(!d.querySelector('main').textContent.includes('Robert'))
 await click('Start practice');await click('hint');await click('Show answer');assert.match(d.querySelector('main').textContent,/Comb/)
 await click('Next');await click('Next');await click('Next');await click('Finish');locked()
 await enter('2468');w.dispatchEvent(new w.Event('pagehide'));locked()
 await login(a)
 let poll,timeout
 w.setInterval=fn=>{poll=fn}
 w.setTimeout=(fn,ms)=>{if(ms===90000)timeout=fn}
 w.communityTestAdapter={device:x,login:roster,start,lesson,valid:check,end:async(h,d,r)=>h&&check(h,d,r)}
 w.eval(js)
 await enter('fake');assert(!d.querySelector('main').textContent.includes('Margaret'))
 timeout();locked()
 await enter('fake');await click('Robert');await click('Confirm');await click('Start practice')
 await click('Stop');locked()
 await enter('fake');await click('Robert');await click('Confirm');await click('Start practice')
 await db.exec('reset role;update ns_communities.members set revoked_at=now()');await login(a)
 await poll();locked()
 console.log('Demo, lock, SQL-backed start, stop, restart and revocation passed')
 }finally{w.close()}
}
