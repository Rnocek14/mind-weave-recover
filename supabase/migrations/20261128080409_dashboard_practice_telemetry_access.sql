-- The practice route reads patient-specific inputs and writes both activity and clinical events.
alter table public.photos enable row level security;
alter table public.user_adaptation_profiles enable row level security;
alter table public.app_events enable row level security;
alter table public.adaptation_events enable row level security;

grant select on public.photos, public.user_adaptation_profiles to authenticated;
grant insert, select on public.app_events, public.adaptation_events to authenticated;

-- Either identity can be absent in older callers. Every supplied identity must belong to the writer.
alter policy "Users can insert own adaptation events" on public.adaptation_events
to authenticated with check (
  user_id = (select auth.uid())
  and (profile_id is null or exists (
    select 1 from public.profiles p
    where p.id = adaptation_events.profile_id and p.user_id = (select auth.uid())
  ))
  and (session_id is null or exists (
    select 1 from public.sessions s
    where s.id = adaptation_events.session_id and s.user_id = (select auth.uid())
      and (adaptation_events.profile_id is null or s.profile_id is null or s.profile_id = adaptation_events.profile_id)
  ))
);

-- Assigned clinicians can review decisions attributable to the selected patient's session or profile.
create policy "Assigned clinician reads patient adaptation events" on public.adaptation_events
for select to authenticated using (
  (session_id is null and exists (
    select 1 from public.profiles p
    where p.id = adaptation_events.profile_id and p.user_id = adaptation_events.user_id
      and public.is_assigned_clinician((select auth.uid()), p.id)
  ))
  or exists (
    select 1 from public.sessions s
    where s.id = adaptation_events.session_id and s.user_id = adaptation_events.user_id
      and (adaptation_events.profile_id is null or adaptation_events.profile_id = s.profile_id)
      and public.is_assigned_clinician((select auth.uid()), s.profile_id)
  )
);
