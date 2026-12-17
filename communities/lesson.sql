-- Apply only after schema.sql on the disposable development database.
begin;
create table ns_communities.lesson_access(
 enrollment_id uuid primary key references ns_communities.enrollments on delete cascade,
 approved text[] not null check(cardinality(approved)>0),
 zone text not null, valid_until timestamptz not null);
alter table ns_communities.lesson_access enable row level security;
revoke all on ns_communities.lesson_access from public,anon,authenticated;

-- Do not return profile IDs, clinical notes, transcripts or historical records.
create function public.community_lesson(token uuid, device uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare data jsonb;
begin
 if not public.community_check(token,device,null) then raise exception 'Unavailable'; end if;
 select jsonb_build_object(
 'enrollment',e.id,'approved',l.approved,
 'severe',p.clinical_profile #> '{extraction_metadata,severe_aphasia_mode}',
 'progression',coalesce((select jsonb_agg(jsonb_build_object(
  'exercise_slug',u.exercise_slug,'current_level',u.current_level,'stable_level',u.stable_level,
  'progress_pct',u.progress_pct,'support_baseline',u.support_baseline,
  'consecutive_success_sessions',u.consecutive_success_sessions,'consecutive_struggle_sessions',u.consecutive_struggle_sessions))
  from public.clinical_progression_state u where u.profile_id=e.profile_id and u.exercise_slug=any(l.approved)),'[]'::jsonb),
 'scores',jsonb_build_object('motor',c.motor_score,'attention',c.attention_score,'vision',c.vision_score,'confidence',c.confidence_score),
 'readiness',jsonb_build_object('fatigue_rating',d.fatigue_rating,'fatigue_limited_practice',d.fatigue_limited_practice))
 into data from handoffs h join enrollments e on e.id=h.enrollment_id
 join lesson_access l on l.enrollment_id=e.id join public.profiles p on p.id=e.profile_id
 join lateral (select * from public.capability_assessments a where a.profile_id=e.profile_id
 order by a.assessed_at desc,a.id desc limit 1) c on c.completed and c.needs_retry is not true
 join lateral (select * from public.daily_readiness r where r.profile_id=e.profile_id
 and r.checkin_date=(now() at time zone l.zone)::date order by r.created_at desc,r.id desc limit 1) d on true
 where h.id=token and l.valid_until>clock_timestamp();
 if data is null then raise exception 'Review required'; end if;
 return data;
end $$;
revoke execute on function public.community_lesson(uuid,uuid) from public,anon;
grant execute on function public.community_lesson(uuid,uuid) to authenticated;
create function ns_communities.invalidate_lesson() returns trigger language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
begin
 update handoffs set closed_at=now(),outcome='revoked' where enrollment_id=old.enrollment_id and closed_at is null;
 return null;
end $$;
create trigger lesson_change after update or delete on ns_communities.lesson_access for each row
 execute function ns_communities.invalidate_lesson();
commit;
