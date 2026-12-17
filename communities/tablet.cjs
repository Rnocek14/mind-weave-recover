const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
module.exports=async function tablet({roster,start,check,x,login,a,db,lesson,stats,review,adjustment}){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined})
 try{
 const page=await browser.newPage({viewport:{width:820,height:1080}})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.clock.install()
 const url=pathToFileURL(path.join(__dirname,'Communities-Preview.html')).href
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 const enter=async (code='2468')=>{
  await page.locator('[type=email]').count().then(async n=>{if(n)await page.locator('[type=email]').fill('fake@example.invalid')})
  await page.locator('[type=password]').fill(code);await click('Open roster')
 }
 const see=async text=>page.getByText(text,{exact:true}).first().waitFor()
 const locked=async()=>{await see('Staff sign-in');assert(!/Margaret|Robert|Harbor/.test(await page.locator('body').innerText()))}
 await page.goto(url)
 await enter('0000');await see('Could not sign in. Try again.')
 await enter();await see('Margaret W.')
 await page.getByText('Margaret W.').click();await click('Choose someone else')
 await page.getByText('Robert K.').click();await click('Confirm and hand over')
 assert(!/Margaret|Robert|Harbor/.test(await page.locator('body').innerText()))
 await click('Start practice');await click('Give me a hint');await click('Show answer');await see('Comb')
 for(let k=1;k<4;k++){
  if(await page.locator('.photo').count()){
   for(let i=0;i<3;i++){await click('Show word');await click(i===2?'Continue':'Next picture')}
  }else await click('Next activity')
 }
 if(await page.getByText('Finish',{exact:true}).count())await click('Finish')
 await locked()
 await enter();await page.clock.fastForward(91000);await locked()
 await page.setViewportSize({width:390,height:844})
 await enter();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.getByText('Robert K.').click();await click('Confirm and hand over');await click('Stop');await locked()
 await enter();await page.reload();await locked()
 await login(a)
 await page.exposeFunction('roster',roster)
 await page.exposeFunction('start',start);await page.exposeFunction('lesson',lesson)
 await page.exposeFunction('check',check)
 for(const [n,f] of Object.entries({stats,review,adjustment}))await page.exposeFunction(n,f)
 await page.addInitScript(device=>{window.communityTestAdapter={device,stats:()=>window.stats(),review:()=>window.review(),adjustment:t=>window.adjustment(t),lesson:(...args)=>window.lesson(...args),login:()=>window.roster(),start:(...args)=>window.start(...args),valid:(...args)=>window.check(...args),end:async(t,d,r)=>t&&window.check(t,d,r)}},x)
 await page.reload();await enter('synthetic');await see('Robert K.')
 assert(!/Pat S|Margaret/.test(await page.locator('body').innerText()))
 await page.getByText('Robert K.').click();await click('Confirm and hand over');await click('Start practice')
 await db.exec("reset role;update ns_communities.members set revoked_at=now()");await login(a)
 await page.clock.fastForward(11000);await locked()
 assert.deepEqual(errors,[])
 console.log('Tablet checks passed')
 }finally{await browser.close()}
}
