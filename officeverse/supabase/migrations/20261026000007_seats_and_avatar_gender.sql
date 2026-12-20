-- Spacewire Officeverse: employees pick their own seat on the office map, and whether their
-- 3D avatar is a man or a woman. Seat ids are the chair ids of office-layout.json as the app
-- names them (e.g. "ve-1-02"); the app checks they exist before saving.

create type public.avatar_gender as enum ('male', 'female');

alter table public.profiles add column avatar_gender public.avatar_gender;

-- one person per seat and one seat per person
create table public.seat_assignments (
  seat_id text primary key check (seat_id ~ '^[a-z0-9-]{1,40}$'),
  employee_id uuid not null unique references public.profiles (id) on delete cascade,
  chosen_at timestamptz not null default now()
);

alter table public.seat_assignments enable row level security;
grant select, insert, update, delete on public.seat_assignments to authenticated;

-- everyone approved sees the map; people take, move and leave only their own seat
create policy "seats: members read"
  on public.seat_assignments for select to authenticated
  using (public.is_active_member());

create policy "seats: take your own"
  on public.seat_assignments for insert to authenticated
  with check ((employee_id = (select auth.uid()) and public.is_active_member()) or public.is_admin());

create policy "seats: move your own"
  on public.seat_assignments for update to authenticated
  using (employee_id = (select auth.uid()) or public.is_admin())
  with check ((employee_id = (select auth.uid()) and public.is_active_member()) or public.is_admin());

create policy "seats: leave your own"
  on public.seat_assignments for delete to authenticated
  using (employee_id = (select auth.uid()) or public.is_admin());

create or replace function public.guard_seat_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.employee_id <> old.employee_id and (select auth.uid()) is not null and not public.is_admin() then
    raise exception 'A seat cannot be handed to someone else' using errcode = '42501';
  end if;
  new.chosen_at := now();
  return new;
end;
$$;

create trigger seat_assignments_guard
  before insert or update on public.seat_assignments
  for each row execute function public.guard_seat_assignment();

-- sign-up form: "avatar_gender" in the user metadata ("male" / "female") lands on the profile
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(new.email));
  v_gender text := new.raw_user_meta_data ->> 'avatar_gender';
begin
  if v_email is null or v_email = '' then
    raise exception 'An email address is required' using errcode = '22023';
  end if;
  if not public.signup_email_allowed(v_email) then
    raise exception 'Sign-up is limited to company email addresses' using errcode = '22023';
  end if;

  insert into public.profiles (id, work_email, full_name, avatar_gender)
  values (
    new.id,
    v_email,
    left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120),
    case when v_gender in ('male', 'female') then v_gender::public.avatar_gender end
  );

  insert into public.profile_private (profile_id) values (new.id);

  -- only a confirmed email address may claim an invitation
  if new.email_confirmed_at is not null then
    perform public.apply_invitation(new.id, v_email);
  end if;
  return new;
end;
$$;

-- trigger functions stay off the API (migration 003 revokes execute by default)
revoke execute on function public.guard_seat_assignment() from public, anon, authenticated;
