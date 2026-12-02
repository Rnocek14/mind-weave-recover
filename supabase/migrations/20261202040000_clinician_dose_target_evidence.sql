grant select (id, profile_id, domain_slug, target_frequency, target_value, prescribed_by, effective_from, effective_until)
  on public.dose_targets to authenticated;
create policy "Assigned clinician reads dashboard dose targets"
  on public.dose_targets for select to authenticated
  using (public.is_assigned_clinician((select auth.uid()), profile_id));
