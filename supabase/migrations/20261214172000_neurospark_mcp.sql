-- Grant only after recording the patient's authorization for this integration.
-- Each grant binds an OAuth identity to one NeuroSpark user and one patient.
create table public.neurospark_mcp_grants (
  issuer text not null,
  subject text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  primary key (issuer, subject, profile_id)
);
alter table public.neurospark_mcp_grants enable row level security;
revoke all on public.neurospark_mcp_grants from public, anon, authenticated;
grant select, insert, update, delete on public.neurospark_mcp_grants to service_role;

create function public.neurospark_mcp_profiles(p_issuer text, p_subject text, p_profile uuid default null)
returns table (profile_id uuid, label text)
language sql stable set search_path = ''
as $$
  select p.id, coalesce(nullif(p.profile_name, ''), nullif(p.display_name, ''), 'Patient')
  from public.neurospark_mcp_grants g
  join public.profiles p on p.id = g.profile_id
  where g.issuer = p_issuer and g.subject = p_subject and g.expires_at > now()
    and p.profile_kind = 'patient' and p.is_active
    and (p_profile is null or p.id = p_profile)
    and (
      p.user_id = g.user_id
      or exists (
        select 1 from public.care_account_members m
        where m.care_account_id = p.care_account_id and m.user_id = g.user_id
          and m.status = 'active' and m.member_role in ('owner', 'caregiver')
      )
      or (
        public.is_assigned_clinician(g.user_id, p.id)
        and exists (select 1 from public.clinician_recording_permissions c where c.profile_id = p.id)
      )
    )
  order by 2, 1;
$$;
revoke all on function public.neurospark_mcp_profiles(text, text, uuid) from public, anon, authenticated;
grant execute on function public.neurospark_mcp_profiles(text, text, uuid) to service_role;

create function public.neurospark_mcp_samples(
  p_issuer text, p_subject text, p_profile uuid, p_from timestamptz, p_to timestamptz,
  p_exercise text, p_attempt_ids uuid[], p_limit integer
)
returns table (
  attempt_id uuid, session_id uuid, recorded_at timestamptz, exercise_slug text, target text,
  cue_level integer, latency_ms integer, is_correct boolean, counts_toward_score boolean,
  validity_label text, analysis_version text, analysis_status text, storage_path text, mime_type text
)
language sql stable set search_path = ''
as $$
  with authorized_sessions as (
    select s.id, s.user_id, s.profile_id
    from public.neurospark_mcp_profiles(p_issuer, p_subject, p_profile) p
    join public.sessions s on s.profile_id = p.profile_id
    where p_profile is not null
  ),
  recorded_attempts as (
    select u.attempt_id, s.id as session_id, s.user_id, u.created_at, u.exercise_slug,
      u.target_word, e.cue_level, u.latency_ms, u.is_correct, u.counts_toward_score,
      coalesce(u.clinician_validity_override, u.validity_label) as validity_label,
      u.analysis_version, u.analysis_status,
      coalesce(nullif(u.audio_storage_path, ''), e.audio_storage_path) as audio_path
    from authorized_sessions s
    join public.utterance_analyses u on u.session_id = s.id and u.user_id = s.user_id
      and (u.profile_id is null or u.profile_id = s.profile_id)
    left join lateral (
      select e.cue_level, e.audio_storage_path
      from public.exercise_events e
      where e.session_id = s.id and e.attempt_id = u.attempt_id and e.exercise_slug = u.exercise_slug
        and (e.profile_id is null or e.profile_id = s.profile_id)
      order by e.created_at desc, e.id desc limit 1
    ) e on true
    where u.attempt_id is not null
    union all
    (
      select distinct on (e.attempt_id)
        e.attempt_id, s.id, s.user_id, e.created_at, e.exercise_slug, null, e.cue_level,
        e.reaction_time_ms, null, null, coalesce(e.clinician_validity_override, e.validity_label),
        null, null, e.audio_storage_path
      from authorized_sessions s
      join public.exercise_events e on e.session_id = s.id
        and (e.profile_id is null or e.profile_id = s.profile_id)
      where e.attempt_id is not null and nullif(e.audio_storage_path, '') is not null
        and not exists (select 1 from public.utterance_analyses u where u.attempt_id = e.attempt_id)
      order by e.attempt_id, e.created_at desc, e.id desc
    )
  )
  select r.attempt_id, r.session_id, r.created_at, r.exercise_slug, r.target_word, r.cue_level,
    r.latency_ms, r.is_correct, r.counts_toward_score, r.validity_label, r.analysis_version,
    r.analysis_status, o.name, o.metadata ->> 'mimetype'
  from recorded_attempts r
  join storage.objects o on o.bucket_id = 'session-recordings' and o.name = r.audio_path
    and o.owner_id = r.user_id::text
    and split_part(o.name, '/', 1) = r.user_id::text and split_part(o.name, '/', 2) = r.session_id::text
  where (p_from is null or r.created_at >= p_from) and (p_to is null or r.created_at < p_to)
    and (p_exercise is null or r.exercise_slug = p_exercise)
    and (p_attempt_ids is null or r.attempt_id = any(p_attempt_ids))
  order by r.created_at desc, r.attempt_id
  limit least(greatest(coalesce(p_limit, 20), 1), 101);
$$;
revoke all on function public.neurospark_mcp_samples(text, text, uuid, timestamptz, timestamptz, text, uuid[], integer)
  from public, anon, authenticated;
grant execute on function public.neurospark_mcp_samples(text, text, uuid, timestamptz, timestamptz, text, uuid[], integer)
  to service_role;
