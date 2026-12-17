-- Local synthetic installs only. A trusted operator provisions each site, the first
-- lead and a site-specific directory of eligible profiles and named staff accounts.
begin;
create table ns_communities.directory(
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references ns_communities.sites,
 label text not null check(length(trim(label)) between 1 and 60),
 profile_id uuid references public.profiles(id) on delete cascade,
 staff_id uuid references auth.users on delete cascade,
 check(num_nonnulls(profile_id,staff_id)=1),unique(site_id,profile_id),unique(site_id,staff_id));
create table ns_communities.invites(
 id uuid primary key default gen_random_uuid(),
 candidate uuid not null references ns_communities.directory on delete cascade,
 issuer uuid not null references auth.users on delete cascade,
 duty text not null check(duty in ('support','observer')),
 expires_at timestamptz not null default now()+interval '7 days',
 status text not null default 'pending' check(status in ('pending','accepted','cancelled')));
create unique index one_invite on ns_communities.invites(candidate) where status='pending';
alter table ns_communities.directory enable row level security;
alter table ns_communities.invites enable row level security;
revoke all on ns_communities.directory,ns_communities.invites from public,anon,authenticated;

create function public.community_directory()
returns table(site_id uuid,site_name text,entry uuid,label text,kind text,state text)
language sql security definer set search_path=pg_catalog,ns_communities as $$
 select s.id,s.name,d.id,d.label,
 case when d.profile_id is not null then 'resident' else 'staff' end,
 case when d.profile_id is not null then case when e.id is not null then 'enrolled' else 'available' end
 when existing.staff_id is not null then existing.duty
 when i.id is not null then 'invited' else 'available' end
 from directory d join sites s on d.site_id=s.id
 join members m on m.site_id=s.id and m.staff_id=auth.uid() and m.duty='lead' and m.revoked_at is null
 left join members existing on existing.site_id=s.id and existing.staff_id=d.staff_id and existing.revoked_at is null
 left join enrollments e on e.site_id=s.id and e.profile_id=d.profile_id and e.ended_at is null
 left join invites i on i.candidate=d.id and i.status='pending' and i.expires_at>now()
 order by s.name,d.label
$$;

create function public.community_manage(entry uuid,action text) returns boolean
language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare d directory; eid uuid;
begin
 select * into strict d from directory where id=entry for update;
 perform 1 from members where site_id=d.site_id and staff_id=auth.uid() and duty='lead' and revoked_at is null for share;
 if not found then raise exception 'Lead required'; end if;
 if d.profile_id is not null then
  if action='enroll' then
   if not exists(select 1 from public.profiles where id=d.profile_id and profile_kind='patient') then raise exception 'Unavailable'; end if;
   insert into enrollments(site_id,profile_id,display_label) values(d.site_id,d.profile_id,d.label) returning id into eid;
   -- No automatic clinical permissions. Practice stays blocked until an assigned SLP enables it.
   return true;
  elsif action='end' then
   update enrollments set ended_at=now() where site_id=d.site_id and profile_id=d.profile_id and ended_at is null;
   return found;
  end if;
 elsif d.staff_id<>auth.uid() then
  if action='revoke' then
   update members set revoked_at=now() where site_id=d.site_id and staff_id=d.staff_id and duty<>'lead' and revoked_at is null;
   return found;
  elsif action='cancel' then
   update invites set status='cancelled' where candidate=d.id and status='pending';
   return found;
  elsif action in ('support','observer') then
   if exists(select 1 from members where site_id=d.site_id and staff_id=d.staff_id and revoked_at is null) then raise exception 'Already active'; end if;
   if action='observer' and not exists(select 1 from public.user_roles where user_id=d.staff_id and role='clinician') then raise exception 'Clinician required'; end if;
   update invites set status='cancelled' where candidate=d.id and status='pending' and expires_at<=now();
   insert into invites(candidate,issuer,duty) values(d.id,auth.uid(),action);
   return true;
  end if;
 end if;
 raise exception 'Invalid change';
end $$;

create function public.community_inbox() returns table(invitation uuid,site_name text,duty text)
language sql security definer set search_path=pg_catalog,ns_communities as $$
 select i.id,s.name,i.duty from invites i join directory d on d.id=i.candidate join sites s on s.id=d.site_id
 join members m on m.site_id=d.site_id and m.staff_id=i.issuer and m.duty='lead' and m.revoked_at is null
 where d.staff_id=auth.uid() and i.status='pending' and i.expires_at>now()
$$;
create function public.community_accept(invitation uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare row_data record;
begin
 select d.site_id,d.staff_id,i.duty into strict row_data from directory d join invites i on i.candidate=d.id
 join members m on m.site_id=d.site_id and m.staff_id=i.issuer and m.duty='lead' and m.revoked_at is null
 where i.id=invitation and d.staff_id=auth.uid() and i.status='pending' and i.expires_at>now()
 for update of d,i for share of m;
 if row_data.duty='observer' and not exists(select 1 from public.user_roles where user_id=auth.uid() and role='clinician') then raise exception 'Clinician required'; end if;
 insert into members as prior(site_id,staff_id,duty) values(row_data.site_id,auth.uid(),row_data.duty)
 on conflict(site_id,staff_id) do update set duty=excluded.duty,revoked_at=null where prior.revoked_at is not null and prior.duty<>'lead';
 if not found then raise exception 'Unavailable'; end if;
 update invites set status='accepted' where id=invitation;
 return true;
end $$;

create function public.community_plans() returns table(enrollment uuid,site_id uuid,site_name text,label text,approved text[],until_at timestamptz)
language sql security definer set search_path=pg_catalog,ns_communities as $$
 select e.id,s.id,s.name,e.display_label,l.approved,l.valid_until from enrollments e join sites s on e.site_id=s.id
 join members m on m.site_id=e.site_id and m.staff_id=auth.uid() and m.duty='observer' and m.revoked_at is null
 join public.clinician_assignments c on c.profile_id=e.profile_id and c.clinician_id=m.staff_id and c.revoked_at is null
 join public.user_roles u on u.user_id=m.staff_id and u.role='clinician'
 left join lesson_access l on l.enrollment_id=e.id
 where e.ended_at is null and e.started_at<=now()
$$;
create function public.community_plan(enrollment uuid,mode text) returns boolean
language plpgsql security definer set search_path=pg_catalog,ns_communities as $$
declare games text[];
begin
 perform 1 from enrollments e join members m on m.site_id=e.site_id
 join public.clinician_assignments c on c.profile_id=e.profile_id and c.clinician_id=m.staff_id
 join public.user_roles u on u.user_id=m.staff_id and u.role='clinician'
 where e.id=enrollment and e.ended_at is null and e.started_at<=now() and m.staff_id=auth.uid()
 and m.duty='observer' and m.revoked_at is null and c.revoked_at is null for share of e,m,c,u;
 if not found then raise exception 'Assignment required'; end if;
 if mode='pause' then delete from lesson_access where enrollment_id=enrollment; return true; end if;
 games:=case mode when 'scenes' then array['functional-scenes'] when 'pictures' then array['photo-naming'] when 'sounds' then array['minimal-pairs']
 when 'both' then array['photo-naming','minimal-pairs'] end;
 if games is null then raise exception 'Unknown plan';end if;
 insert into lesson_access(enrollment_id,approved,zone,valid_until) values(enrollment,games,'America/Chicago',now()+interval '30 days')
 on conflict(enrollment_id) do update set approved=excluded.approved,valid_until=excluded.valid_until;
 return true;
end $$;
revoke execute on function public.community_directory(),public.community_manage(uuid,text),public.community_inbox(),public.community_accept(uuid),public.community_plans(),public.community_plan(uuid,text) from public,anon;
grant execute on function public.community_directory(),public.community_manage(uuid,text),public.community_inbox(),public.community_accept(uuid),public.community_plans(),public.community_plan(uuid,text) to authenticated;
commit;
