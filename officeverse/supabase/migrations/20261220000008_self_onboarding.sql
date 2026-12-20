-- Spacewire Officeverse: employees describe their own job when they join.
--
-- Right after sign-up each person says what their role is and who they report to. They may set
-- their own job title and manager once, while those are still empty; after that only a
-- founder/admin can change them (as before). The manager has to be an active colleague.
-- manager_choices() lists active colleagues for that picker, also to accounts still waiting for
-- approval (who otherwise can't read anyone else's profile): names and titles only.

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.id := old.id;
  new.created_at := old.created_at;

  if new.avatar_path is not null and new.avatar_path not like old.id::text || '/%' then
    raise exception 'Profile picture must be stored in the owner''s folder' using errcode = '22023';
  end if;

  if v_uid is null then
    return new; -- trusted server context
  end if;

  if new.work_email is distinct from old.work_email then
    raise exception 'The work email follows the sign-in email and cannot be edited here' using errcode = '42501';
  end if;

  if public.is_admin() then
    if old.role = 'admin' and old.status = 'active'
       and (new.role <> 'admin' or new.status <> 'active')
       and not exists (
         select 1 from public.profiles p
         where p.role = 'admin' and p.status = 'active' and p.id <> old.id
       ) then
      raise exception 'At least one active founder/admin is required' using errcode = '42501';
    end if;
    if new.status = 'active' and old.status <> 'active' then
      new.approved_at := now();
      new.approved_by := v_uid;
    else
      new.approved_at := old.approved_at;
      new.approved_by := old.approved_by;
    end if;
    return new;
  end if;

  if v_uid <> old.id then
    raise exception 'You can only edit your own profile' using errcode = '42501';
  end if;

  if new.role is distinct from old.role
     or new.status is distinct from old.status
     -- title and manager: the person fills them in once; changing them is a founder's job
     or (new.job_title is distinct from old.job_title and old.job_title is not null)
     or (new.manager_id is distinct from old.manager_id and old.manager_id is not null)
     or new.department_id is distinct from old.department_id
     or new.date_of_joining is distinct from old.date_of_joining
     or new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Only a founder/admin can change this field' using errcode = '42501';
  end if;

  if new.job_title is not null and btrim(new.job_title) = '' then
    new.job_title := null;
  end if;
  if new.manager_id is distinct from old.manager_id and not exists (
    select 1 from public.profiles p where p.id = new.manager_id and p.status = 'active'
  ) then
    raise exception 'Pick a manager from the active team' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- active colleagues a new joiner can pick as their manager
create or replace function public.manager_choices()
returns table (id uuid, full_name text, job_title text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.job_title
  from public.profiles p
  where p.status = 'active'
    and p.id <> (select auth.uid())
    and exists (select 1 from public.profiles me where me.id = (select auth.uid()))
  order by p.full_name;
$$;

revoke execute on function public.manager_choices() from public, anon;
grant execute on function public.manager_choices() to authenticated;
