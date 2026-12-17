import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
const db=new PGlite()
const [a,b,c,p,q,r,s,t,e,f,g,x,y]=Array.from({length:13},()=>id())
const run=async sql=>(await db.query(sql)).rows
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
create table profiles(id uuid primary key, profile_kind text, is_active boolean default false);
insert into auth.users values ('${a}'),('${b}'),('${c}');
insert into profiles(id,profile_kind) values ('${p}','patient'),('${q}','patient'),('${r}','patient');`)
await db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'))
await db.exec(`alter table public.profiles add column clinical_profile jsonb default '{"extraction_metadata":{"severe_aphasia_mode":false}}';
create table public.capability_assessments(id uuid default gen_random_uuid(),profile_id uuid,vision_score int,motor_score int,attention_score int,confidence_score real,assessed_at timestamptz default now(),completed boolean default true,needs_retry boolean default false);
create table public.clinical_progression_state(profile_id uuid,exercise_slug text,current_level int,stable_level int,progress_pct real,support_baseline int,consecutive_success_sessions int,consecutive_struggle_sessions int);
insert into public.clinical_progression_state values ('${p}','photo-naming',7,6,15,0,3,0),('${q}','two-clues',2,2,25,1,0,2),('${q}','not-approved',1,1,0,0,0,0);
create table public.daily_readiness(id uuid default gen_random_uuid(),profile_id uuid,checkin_date date default current_date,created_at timestamptz default now(),fatigue_rating int,fatigue_limited_practice boolean default false);`)
await db.exec(readFileSync(new URL('./lesson.sql',import.meta.url),'utf8'))
await db.exec(readFileSync(new URL('./attempts.sql',import.meta.url),'utf8'))
await db.exec(`create table clinician_assignments(profile_id uuid,clinician_id uuid,revoked_at timestamptz);
 create table user_roles(user_id uuid,role text);
 insert into user_roles values ('${c}','clinician');
 insert into clinician_assignments values ('${p}','${c}',null);`)
for(const file of ['review','catalog'])await db.exec(readFileSync(new URL('./'+file+'.sql',import.meta.url),'utf8'))
await db.exec(`set search_path=ns_communities,public;
insert into organizations values ('${a}','Lake'),('${b}','Oak');
insert into sites values ('${s}','${a}','North'),('${t}','${b}','South');
insert into members values ('${s}','${a}','support'),('${t}','${b}','lead'),('${s}','${c}','observer');
insert into enrollments values ('${e}','${s}','${p}','Margaret W.'),('${f}','${s}','${q}','Robert K.'),('${g}','${t}','${r}','Pat S.');
insert into lesson_access values ('${e}',array['minimal-pairs','photo-naming'],'UTC',now()+interval '1 day'),('${f}',array['photo-naming','two-clues','describe-guess','category-fluency'],'UTC',now()+interval '1 day');
insert into capability_assessments(profile_id,vision_score,motor_score,attention_score,confidence_score) values ('${p}',9,9,6,0.95),('${q}',9,9,9,0.95);
insert into daily_readiness(profile_id,fatigue_rating) values ('${p}',4),('${q}',2);
set role anon;`)
await assert.rejects(run('select * from community_roster()'),/permission denied/)
const login=uid=>db.exec(`reset role;set role authenticated;set app.uid='${uid}'`)
const roster=()=>run('select * from community_roster()')
const start=async (en,d)=>(await run(`select community_start('${en}','${d}') id`))[0].id
const check=async (h,d,result=null)=>(await db.query('select community_check($1,$2,$3) ok',[h,d,result])).rows[0].ok
const lesson=async (token,device)=>(await db.query('select community_lesson($1,$2) data',[token,device])).rows[0].data
const save=async (token,slot,trial,game,item,result,device=x)=>(await db.query('select community_attempt($1,$2,$3,$4,$5,$6,$7) ok',[token,device,slot,trial,game,item,result])).rows[0].ok
const prompt=async(token,slot,trial,game,item,device=x)=>(await db.query('select community_prompt($1,$2,$3,$4,$5,$6) n',[token,device,slot,trial,game,item])).rows[0].n
const answer=async(token,slot,trial,choice,device=x)=>(await db.query('select community_answer($1,$2,$3,$4,$5) n',[token,device,slot,trial,choice])).rows[0].n
const adjustment=async token=>(await db.query('select community_adjustment($1,$2) n',[token,x])).rows[0].n
const review=()=>run('select * from community_review()')
const stats=()=>run('select * from community_participation()')
const pair=(token,d=x,i=0)=>prompt(token,0,i,'minimal-pairs','cat_hat',d)
const attempt=(token,device=x,result='matched')=>save(token,0,0,'minimal-pairs','cat_hat',result,device)
await assert.rejects(attempt(x),/permission denied/)
await assert.rejects(lesson(x,y),/permission denied/)
await login(c);assert.equal((await roster()).length,0)
await login(a);assert.deepEqual((await roster()).map(v=>v.label),['Margaret W.','Robert K.'])
await assert.rejects(run('select * from ns_communities.members'),/permission denied/)
await assert.rejects(start(g,x),/Unavailable/)
const h=await start(e,x)
await assert.rejects(start(f,x),/Already in use/)
await assert.rejects(start(e,y),/Already in use/)
const j=await start(f,y)
assert.equal((await lesson(h,x)).enrollment,e)
assert.deepEqual((await lesson(h,x)).progression.map(r=>r.current_level),[7])
assert.deepEqual((await lesson(j,y)).progression.map(r=>r.exercise_slug),['two-clues'])
assert(!JSON.stringify(await lesson(j,y)).includes(q))
assert.equal((await lesson(j,y)).readiness.fatigue_rating,2)
assert.equal((await lesson(h,x)).readiness.fatigue_rating,4)
await assert.rejects(lesson(h,y),/Unavailable/)
assert(await check(h,x));assert(await check(j,y));assert(!await check(h,y))
await assert.rejects(attempt(h),/permission denied/)
const side=await pair(h)
assert.equal(await pair(h),side)
assert.equal(await answer(h,0,0,String(side)),'matched')
assert.equal(await answer(h,0,0,String(side)),'matched')
await assert.rejects(answer(h,0,0,String(1-side)),/Conflicting/)
await assert.rejects(pair(h,y),/Unavailable/)
await assert.rejects(pair(j,y),/Unavailable/)
await assert.rejects(prompt(j,1,0,'photo-naming','invented',y),/foreign key/)
await prompt(j,1,0,'photo-naming','apple_1',y)
await assert.rejects(answer(j,1,0,'matched',y),/Invalid/)
assert.equal(await answer(j,1,0,'reveal',y),'reveal')
assert.deepEqual(await review(),[])
await db.exec('reset role')
const actual=await run('select e.profile_id as resident,a.outcome from ns_communities.preview_attempts a join ns_communities.handoffs h on h.id=a.handoff_id join ns_communities.enrollments e on e.id=h.enrollment_id order by a.outcome')
assert.deepEqual(actual,[{resident:p,outcome:'matched'},{resident:q,outcome:'reveal'}])
await login(b);await assert.rejects(answer(h,0,0,'0'),/Unavailable/);await assert.rejects(lesson(h,x),/Unavailable/);assert(!await check(h,x))
await login(a);assert(await check(h,x,'finished'));assert(!await check(h,x,'finished'));await assert.rejects(lesson(h,x),/Unavailable/);await assert.rejects(answer(h,0,0,'0'),/Unavailable/)
await db.exec(`reset role;update ns_communities.members set revoked_at=now() where staff_id='${a}'`)
await login(a);await assert.rejects(lesson(j,y),/Unavailable/);await assert.rejects(answer(j,1,0,"reveal",y),/Unavailable/);assert(!await check(j,y));assert.equal((await roster()).length,0)
await db.exec(`reset role;update ns_communities.members set revoked_at=null`)
await login(a);assert(!await check(j,y))
for(const n of [0,1]){
 const id=await start(e,x)
 assert.equal(await adjustment(id),0)
 for(const i of [0,1,2])await answer(id,0,i,String(await pair(id,x,i)))
 assert(await check(id,x,'finished'))
}
assert.equal(Number((await stats()).find(row=>row.enrollment===e).finishes),3)
await login(c)
assert.equal((await stats()).length,0)
assert.equal((await review()).length,3)
assert((await review()).every(v=>v.label==='Margaret W.'))
await db.exec('reset role;update clinician_assignments set revoked_at=now()')
await login(c);assert.deepEqual(await review(),[])
await login(a)
const z=await start(e,x)
assert.equal(await adjustment(z),1)
await db.exec(`reset role;update ns_communities.handoffs set expires_at=now() where id='${z}'`)
await login(a);assert(!await check(z,x))
for(let n=0;n<2;n++){
 const token=await start(e,x)
 for(let i=0;i<3;i++)await answer(token,0,i,String(1-await pair(token,x,i)))
 assert(await check(token,x,'finished'))
}
const w=await start(e,x)
assert.equal(await adjustment(w),-1)
await db.exec(`reset role;update ns_communities.enrollments set ended_at=now() where id='${e}'`)
await login(a);assert(!await check(w,x));await assert.rejects(start(e,x),/Unavailable/)
await db.exec('reset role');assert.equal((await run('select * from profiles where is_active')).length,0)
await login(b)
const other=await start(g,x)
await assert.rejects(lesson(other,x),/Review required/)
assert(await check(other,x,"stopped"))
await login(a)
console.log('Communities SQL checks passed')
if(process.env.DOM)await (await import("./dom.cjs")).default({roster,start,check,x,login,a,db,lesson,save,prompt,answer,stats,review,adjustment})
if(process.env.TABLET)await (await import('./tablet.cjs')).default({roster,start,check,x,login,a,db,lesson,save,prompt,answer,stats,review,adjustment})
await (await import("./management-test.mjs")).testManagement({db,login,a,b,c,s,t,p,q,x,roster,start,check})
await db.close()
