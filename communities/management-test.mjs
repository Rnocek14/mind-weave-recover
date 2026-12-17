import {randomUUID as id} from 'node:crypto'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
export async function testManagement({db,login,a,b,c,s,t,p,q,x,roster,start,check}){
 const [lead,worker,first,second,third,person]=Array.from({length:6},()=>id())
 await db.exec('reset role')
 await db.exec(readFileSync(new URL('./management.sql',import.meta.url),'utf8'))
 await db.exec(`update members set revoked_at=null where staff_id='${c}';insert into auth.users values ('${lead}'),('${worker}');
 insert into members values ('${s}','${lead}','lead');
 insert into public.profiles(id,profile_kind) values ('${person}','patient');
 insert into directory values ('${first}','${s}','Staff',null,'${worker}'),('${second}','${s}','Resident','${person}',null),('${third}','${t}','External',null,'${a}');`)
 const call=async(name,...params)=>(await db.query('select * from community_'+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+')',params)).rows
 await login(a)
 assert.deepEqual(await call('directory'),[])
 await assert.rejects(call('manage',second,'enroll'),/Lead required/)
 await login(lead)
 assert.equal((await call('directory')).length,2)
 await assert.rejects(call('manage',third,'support'),/Lead required/)
 await assert.rejects(call('manage',first,'observer'),/Clinician required/)
 await call('manage',first,'support')
 await login(worker)
 const invite=(await call('inbox'))[0].invitation
 await login(a);await assert.rejects(call('accept',invite),/no rows/)
 await login(worker);await call('accept',invite)
 await assert.rejects(call('accept',invite),/no rows/)
 assert((await roster()).every(r=>r.site_id===s&&r.label!=='Resident'))
 await login(lead);await call('manage',second,'enroll')
 await login(worker)
 const eid=(await roster()).find(r=>r.label==='Resident').enrollment_id
 await assert.rejects(call('plan',eid,'both'),/Assignment required/)
 await login(c);await assert.rejects(call('plan',eid,'both'),/Assignment required/)
 await db.exec(`reset role;insert into clinician_assignments values ('${person}','${c}',null)`)
 await login(c)
 assert.equal((await call('plans')).length,1)
 await call('plan',eid,'scenes')
 assert.deepEqual((await call('plans'))[0].approved,['functional-scenes'])
 await call('plan',eid,'both')
 assert.equal((await call('plans'))[0].approved.length,2)
 await login(worker);const token=await start(eid,x)
 await login(c);await call('plan',eid,'pause')
 await login(worker);assert(!await check(token,x))
 await login(lead);await call('manage',first,'revoke')
 await login(worker);assert.deepEqual(await roster(),[])
 await login(lead);await call('manage',second,'end')
 assert.equal((await call('directory')).find(r=>r.entry===second).state,'available')
 await db.exec('reset role')
 assert.equal((await db.query('select id from profiles where id=$1',[person])).rows.length,1)
 console.log('Site management, invitation, assignment, revocation and discharge checks passed')
}
