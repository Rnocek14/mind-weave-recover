-- Disposable Communities database only. Keep all observations out of clinical scores.
begin;
create table ns_communities.catalog(exercise text,item_key text,primary key(exercise,item_key));
create table ns_communities.prompts(
 handoff_id uuid references ns_communities.handoffs on delete cascade,
 block_index int check(block_index between 0 and 31),trial_index int check(trial_index between 0 and 2),
 exercise text not null,item_key text not null,side int,foreign key(exercise,item_key) references ns_communities.catalog,
 primary key(handoff_id,block_index,trial_index));
alter table ns_communities.catalog enable row level security;
alter table ns_communities.prompts enable row level security;
revoke all on ns_communities.catalog,ns_communities.prompts from public,anon,authenticated;
revoke execute on function public.community_attempt(uuid,uuid,int,int,text,text,text) from authenticated;

create function public.community_prompt(token uuid,device uuid,slot int,trial int,game text,item text)
returns int language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare inputs jsonb; target int;
begin
 inputs:=public.community_lesson(token,device);
 if not coalesce((inputs->'approved') ? game,false) then raise exception 'Unavailable'; end if;
 if game='minimal-pairs' then
  target:=floor(random()*2)::int;
  if trial=2 and (select count(*) from prompts where handoff_id=token and block_index=slot and side=target)=2 then target:=1-target; end if;
 else target:=-1; end if;
 insert into prompts values(token,slot,trial,game,item,target) on conflict do nothing;
 select side into strict target from prompts where handoff_id=token and block_index=slot and trial_index=trial and exercise=game and item_key=item;
 return target;
end $$;

create function public.community_answer(token uuid,device uuid,slot int,trial int,choice text)
returns text language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare p prompts; result text;
begin
 perform public.community_lesson(token,device);
 select * into strict p from prompts where handoff_id=token and block_index=slot and trial_index=trial;
 if p.exercise='minimal-pairs' and choice in ('0','1','skip') then
  result:=case when choice='skip' then 'skipped' when choice=p.side::text then 'matched' else 'other' end;
 elsif p.exercise='photo-naming' and choice in ('hint_reveal','reveal') then result:=choice;
 else raise exception 'Invalid response'; end if;
 if not public.community_attempt(token,device,slot,trial,p.exercise,p.item_key,result) then raise exception 'Conflicting retry'; end if;
 return result;
end $$;

-- Only completed, validated sets affect future preview difficulty. Skips are excluded.
create view ns_communities.pair_sets as
 select h.enrollment_id,h.id,h.closed_at,count(*) filter(where a.outcome='matched') hits
 from ns_communities.handoffs h join ns_communities.preview_attempts a on a.handoff_id=h.id
 join ns_communities.prompts p using(handoff_id,block_index,trial_index,exercise,item_key)
 where h.outcome='finished' and a.exercise='minimal-pairs' and a.outcome in ('matched','other')
 group by h.enrollment_id,h.id,h.closed_at having count(*)=3;
revoke all on ns_communities.pair_sets from public,anon,authenticated;
create function public.community_adjustment(token uuid,device uuid)
returns int language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
begin
 perform public.community_lesson(token,device);
 return (select case when count(*)=2 and min(hits)=3 then 1 when count(*)=2 and max(hits)<=1 then -1 else 0 end
 from (select hits from pair_sets where enrollment_id=(select enrollment_id from handoffs where id=token)
 order by closed_at desc,id desc limit 2) recent);
end $$;

create function public.community_participation() returns table(enrollment uuid,practice_days bigint,finishes bigint,interruptions bigint)
language sql security definer set search_path=pg_catalog,ns_communities as $$
 select e.id,count(distinct (a.recorded_at at time zone l.zone)::date),
 count(distinct h.id) filter(where h.outcome='finished' and a.recorded_at is not null),
 count(distinct h.id) filter(where h.outcome in ('expired','stopped','revoked') or (h.closed_at is null and h.expires_at<=now()))
 from members m join enrollments e on e.site_id=m.site_id join lesson_access l on l.enrollment_id=e.id
 left join handoffs h on h.enrollment_id=e.id and h.opened_at>=now()-interval '7 days'
 left join preview_attempts a on a.handoff_id=h.id and a.outcome<>'skipped'
 where m.staff_id=auth.uid() and m.revoked_at is null and m.duty in ('support','lead')
 and e.ended_at is null and e.started_at<=now() group by e.id
$$;
create function public.community_review() returns table(label text,site text,closed timestamptz,exercise text,outcome text,events bigint)
language sql security definer set search_path=pg_catalog,ns_communities as $$
 select e.display_label,s.name,h.closed_at,a.exercise,a.outcome,count(*)
 from members m join enrollments e on e.site_id=m.site_id join sites s on s.id=e.site_id
 join public.clinician_assignments ca on ca.profile_id=e.profile_id and ca.clinician_id=m.staff_id
 join handoffs h on h.enrollment_id=e.id join preview_attempts a on a.handoff_id=h.id
 where ca.revoked_at is null and m.staff_id=auth.uid() and m.revoked_at is null and m.duty='observer'
 and e.ended_at is null and h.outcome='finished' and h.closed_at>=now()-interval '30 days'
 and exists(select 1 from public.user_roles r where r.user_id=m.staff_id and r.role='clinician')
 group by e.id,e.display_label,s.name,h.id,h.closed_at,a.exercise,a.outcome order by h.closed_at desc
$$;
revoke execute on function public.community_prompt(uuid,uuid,int,int,text,text),public.community_answer(uuid,uuid,int,int,text),public.community_adjustment(uuid,uuid),public.community_participation(),public.community_review() from public,anon;
grant execute on function public.community_prompt(uuid,uuid,int,int,text,text),public.community_answer(uuid,uuid,int,int,text),public.community_adjustment(uuid,uuid),public.community_participation(),public.community_review() to authenticated;
commit;
