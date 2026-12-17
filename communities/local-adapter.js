// Local synthetic Supabase only. No shared app session, persistence or refresh.
(() => {
 if(location.hostname!=='127.0.0.1'||location.protocol!=='http:')return
 const origin='http://127.0.0.1:54321'
 const key=window.communityLocalPublishableKey
 if(!key?.startsWith('sb_publishable_'))throw Error('Missing local publishable key')
 const device=localStorage.communityDevice ||= crypto.randomUUID()
 let bearer,epoch=0
 async function post(path,body,token){
  const headers={'Content-Type':'application/json',apikey:key}
  if(token)headers.Authorization='Bearer '+token
  const res=await fetch(origin+path,{method:'POST',headers,body:JSON.stringify(body),
    credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)})
  if(!res.ok)throw Error('Request unavailable')
  return res.status===204?null:res.json()
 }
 const logout=token=>post('/auth/v1/logout?scope=local',{},token)
 const rpc=(name,data,token=bearer)=>{
  if(!token)throw Error('Locked')
  return post('/rest/v1/rpc/community_'+name,data,token)
 }
 window.communityTestAdapter={
  device,
  async login(email,password){
   const attempt=++epoch
   const response=await post('/auth/v1/token?grant_type=password',{email,password})
   if(attempt!==epoch){await logout(response.access_token);throw Error('Locked')}
   bearer=response.access_token
   return rpc('roster',{})
  },
  start:enrollment=>rpc('start',{enrollment,device}),
  lesson:token=>rpc('lesson',{token,device}),
  prompt:(token,slot,trial,game,item)=>rpc('prompt',{token,device,slot,trial,game,item}),
  answer:(token,slot,trial,choice)=>rpc('answer',{token,device,slot,trial,choice}),
  adjustment:token=>rpc('adjustment',{token,device}),
  stats:()=>rpc('participation',{}),
  review:()=>rpc('review',{}),
  valid:async token=>Boolean(await rpc('lesson',{token,device})),
  async end(token,unused,result){
   epoch++
   const previous=bearer
   bearer=null
   if(!previous)return
   try{if(token)await rpc('check',{token,device,result},previous)}
   finally{await logout(previous)}
  }
 }
})()
