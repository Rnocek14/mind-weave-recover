-- Staged only. Apply to an isolated test database, after profiles exists.
begin;
create schema ns_communities;
revoke all on schema ns_communities from public, anon, authenticated;
set local search_path = ns_communities, pg_catalog;
create table organizations(id uuid primary key default gen_random_uuid(), name text not null);
create table sites(id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations, name text not null);
create table members(
 site_id uuid references sites, staff_id uuid references auth.users on delete cascade,
 duty text not null check(duty in ('support','lead','observer')),
 revoked_at timestamptz, primary key(site_id,staff_id));
create table enrollments(
 id uuid primary key default gen_random_uuid(), site_id uuid not null references sites,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 display_label text not null check(length(trim(display_label)) between 1 and 60),
 started_at timestamptz not null default now(), ended_at timestamptz);
create unique index one_current_site on enrollments(profile_id) where ended_at is null;
create unique index distinct_labels on enrollments(site_id,lower(trim(display_label))) where ended_at is null;
create table handoffs(
 id uuid primary key default gen_random_uuid(), enrollment_id uuid not null references enrollments on delete cascade,
 staff_id uuid not null references auth.users on delete cascade, device_id uuid not null,
 opened_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '10 minutes',
 closed_at timestamptz, outcome text check(outcome in ('finished','stopped','expired','revoked')));
create unique index one_device on handoffs(device_id) where closed_at is null;
create unique index one_resident on handoffs(enrollment_id) where closed_at is null;
alter table organizations enable row level security;
alter table sites enable row level security;
alter table members enable row level security;
alter table enrollments enable row level security;
alter table handoffs enable row level security;
revoke all on all tables in schema ns_communities from public, anon, authenticated;

create function ns_communities.end_access() returns trigger language plpgsql security definer
set search_path = pg_catalog, ns_communities as $$
begin
 if tg_table_name='members' then
   update handoffs h set closed_at=now(),outcome='revoked' from enrollments e
    where h.enrollment_id=e.id and e.site_id=old.site_id and h.staff_id=old.staff_id and h.closed_at is null;
 else
   update handoffs set closed_at=now(),outcome='revoked' where enrollment_id=old.id and closed_at is null;
 end if;
 return null;
end $$;
create trigger staff_change after update or delete on members for each row execute function end_access();
create trigger enrollment_change after update on enrollments for each row execute function end_access();

create function public.community_roster() returns table(site_id uuid,site_name text,enrollment_id uuid,label text)
language sql stable security definer set search_path = pg_catalog, ns_communities as $$
 select s.id,s.name,e.id,e.display_label from sites s join members m on m.site_id=s.id
 join enrollments e on e.site_id=s.id join public.profiles p on p.id=e.profile_id
 where m.staff_id=auth.uid() and m.revoked_at is null and m.duty in ('lead','support')
 and e.ended_at is null and e.started_at<=now() and p.profile_kind='patient' order by s.name,e.display_label
$$;
create function public.community_start(enrollment uuid, device uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, ns_communities as $$
declare token uuid;
begin
 perform 1 from enrollments e join members m on m.site_id=e.site_id join public.profiles p on p.id=e.profile_id
 where e.id=enrollment and m.staff_id=auth.uid() and m.revoked_at is null and m.duty in ('lead','support')
 and e.started_at<=now() and e.ended_at is null and p.profile_kind='patient' for share of e,m;
 if not found or device is null then raise exception 'Unavailable'; end if;
 update handoffs set closed_at=now(),outcome='expired' where closed_at is null and expires_at<=now()
 and (device_id=device or enrollment_id=enrollment);
 insert into handoffs(enrollment_id,staff_id,device_id) values(enrollment,auth.uid(),device) returning id into token;
 return token;
exception when unique_violation then raise exception 'Already in use';
end $$;
-- A handoff is administrative only. Never write exercise events or clinical scores here.
create function public.community_check(token uuid, device uuid, result text default null) returns boolean
language plpgsql security definer set search_path = pg_catalog, ns_communities as $$
begin
 if result is not null and result not in ('finished','stopped') then return false; end if;
 perform 1 from handoffs h join enrollments e on e.id=h.enrollment_id join members m on m.site_id=e.site_id
 join public.profiles p on p.id=e.profile_id
 where h.id=token and h.device_id=device and h.staff_id=auth.uid() and m.staff_id=h.staff_id
 and m.revoked_at is null and m.duty in ('lead','support') and e.ended_at is null and p.profile_kind='patient'
 and h.closed_at is null and h.expires_at>clock_timestamp() for update of h;
 if not found then return false; end if;
 if result is not null then update handoffs set closed_at=now(),outcome=result where id=token; end if;
 return true;
end $$;
revoke execute on function public.community_roster(), public.community_start(uuid,uuid), public.community_check(uuid,uuid,text) from public,anon;
grant execute on function public.community_roster(), public.community_start(uuid,uuid), public.community_check(uuid,uuid,text) to authenticated;
commit;
