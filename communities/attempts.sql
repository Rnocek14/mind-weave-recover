-- Disposable test database only. These are preview observations, never clinical scores.
begin;
create table ns_communities.preview_attempts(
 handoff_id uuid references ns_communities.handoffs on delete cascade,
 block_index int check(block_index between 0 and 31),
 trial_index int check(trial_index between 0 and 2),
 exercise text not null, item_key text not null check(item_key ~ '^[a-zA-Z0-9_-]{1,80}$'),
 outcome text not null, recorded_at timestamptz not null default clock_timestamp(),
 primary key(handoff_id,block_index,trial_index),
 check((exercise='photo-naming' and outcome in ('reveal','hint_reveal')) or
       (exercise='minimal-pairs' and outcome in ('matched','other','skipped'))));
alter table ns_communities.preview_attempts enable row level security;
revoke all on ns_communities.preview_attempts from public,anon,authenticated;

create function public.community_attempt(token uuid,device uuid,slot int,trial int,game text,item text,result text)
returns boolean language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare inputs jsonb;
begin
 inputs:=public.community_lesson(token,device);
 if not ((inputs->'approved') ? game) then raise exception 'Unavailable'; end if;
 insert into preview_attempts(handoff_id,block_index,trial_index,exercise,item_key,outcome)
 values(token,slot,trial,game,item,result) on conflict do nothing;
 return exists(select 1 from preview_attempts a where a.handoff_id=token and a.block_index=slot
  and a.trial_index=trial and a.exercise=game and a.item_key=item and a.outcome=result);
end $$;
revoke execute on function public.community_attempt(uuid,uuid,int,int,text,text,text) from public,anon;
grant execute on function public.community_attempt(uuid,uuid,int,int,text,text,text) to authenticated;
commit;
