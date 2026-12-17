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
await db.exec(`set search_path=ns_communities,public;
insert into organizations values ('${a}','Lake'),('${b}','Oak');
insert into sites values ('${s}','${a}','North'),('${t}','${b}','South');
insert into members values ('${s}','${a}','support'),('${t}','${b}','lead'),('${s}','${c}','observer');
insert into enrollments values ('${e}','${s}','${p}','Margaret W.'),('${f}','${s}','${q}','Robert K.'),('${g}','${t}','${r}','Pat S.');
set role anon;`)
await assert.rejects(run('select * from community_roster()'),/permission denied/)
const login=uid=>db.exec(`reset role;set role authenticated;set app.uid='${uid}'`)
const roster=()=>run('select * from community_roster()')
const start=async (en,d)=>(await run(`select community_start('${en}','${d}') id`))[0].id
const check=async (h,d,result=null)=>(await db.query('select community_check($1,$2,$3) ok',[h,d,result])).rows[0].ok
await login(c);assert.equal((await roster()).length,0)
await login(a);assert.deepEqual((await roster()).map(v=>v.label),['Margaret W.','Robert K.'])
await assert.rejects(run('select * from ns_communities.members'),/permission denied/)
await assert.rejects(start(g,x),/Unavailable/)
const h=await start(e,x)
await assert.rejects(start(f,x),/Already in use/)
await assert.rejects(start(e,y),/Already in use/)
const j=await start(f,y)
assert(await check(h,x));assert(await check(j,y));assert(!await check(h,y))
await login(b);assert(!await check(h,x))
await login(a);assert(await check(h,x,'finished'));assert(!await check(h,x,'finished'))
await db.exec(`reset role;update ns_communities.members set revoked_at=now() where staff_id='${a}'`)
await login(a);assert(!await check(j,y));assert.equal((await roster()).length,0)
await db.exec(`reset role;update ns_communities.members set revoked_at=null`)
await login(a);assert(!await check(j,y))
const z=await start(e,x)
await db.exec(`reset role;update ns_communities.handoffs set expires_at=now() where id='${z}'`)
await login(a);assert(!await check(z,x))
const w=await start(e,x)
await db.exec(`reset role;update ns_communities.enrollments set ended_at=now() where id='${e}'`)
await login(a);assert(!await check(w,x));await assert.rejects(start(e,x),/Unavailable/)
await db.exec('reset role');assert.equal((await run('select * from profiles where is_active')).length,0)
console.log('Communities SQL checks passed')
if(process.env.DOM)await (await import("./dom.cjs")).default({roster,start,check,x,login,a,db})
if(process.env.TABLET)await (await import('./tablet.cjs')).default({roster,start,check,x,login,a,db})
await db.close()
