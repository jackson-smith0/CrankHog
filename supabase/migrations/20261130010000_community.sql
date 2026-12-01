-- CrankHog community: friends, a feed of rides with kudos and comments, and
-- monthly challenges.
--
-- Friends see each other's profile, ride summaries (never the recordings
-- themselves, nor heart rate), kudos, comments and challenge entries. Someone
-- who isn't a friend sees nothing but a pending request's name and photo,
-- through my_friends(); the profiles table itself is friends-only, so FTP and
-- weight stay hidden until a request is accepted. Deleting an account
-- (delete_my_cloud_data) takes all of it with the auth user.

-- Friend codes: 8 characters, no 0/O or 1/I/L to misread ------------------------

create function public.new_friend_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text := '';
begin
  for i in 1..8 loop
    code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return code;
end $$;

-- Profiles ------------------------------------------------------------------------

create table public.profiles (
  user_id      uuid        primary key references auth.users (id) on delete cascade,
  display_name text        not null default 'Rider' check (char_length(display_name) between 1 and 40),
  -- a small JPEG data URL (the app makes 160 px squares)
  photo        text        check (photo is null or octet_length(photo) <= 60000),
  ftp_w        integer     check (ftp_w is null or ftp_w between 30 and 800),
  weight_kg    real        check (weight_kg is null or weight_kg between 25 and 250),
  friend_code  text        not null unique default public.new_friend_code() check (friend_code ~ '^[A-Z0-9]{8}$'),
  share_rides  boolean     not null default true,
  updated_at   timestamptz not null default now()
);

-- Friendships: one row per pair, pending until the other rider accepts --------------

create table public.friendships (
  requester   uuid        not null references public.profiles (user_id) on delete cascade,
  addressee   uuid        not null references public.profiles (user_id) on delete cascade,
  status      text        not null default 'pending' check (status in ('pending', 'accepted')),
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);

create unique index friendships_one_per_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee on public.friendships (addressee);

/** True for the same rider, or two riders whose friendship was accepted. */
create function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a = b or exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a))
  )
$$;

-- Activities: a summary of each shared ride -----------------------------------------

create table public.activities (
  id          uuid        not null default gen_random_uuid() unique,
  user_id     uuid        not null default auth.uid() references public.profiles (user_id) on delete cascade,
  ride_id     text        not null check (char_length(ride_id) between 1 and 80),
  started_at  timestamptz not null,
  name        text        not null check (char_length(name) between 1 and 120),
  kind        text        not null check (char_length(kind) between 1 and 20),
  moving_s    integer     not null check (moving_s >= 0),
  distance_m  real        not null default 0 check (distance_m >= 0),
  climb_m     real        check (climb_m is null or climb_m >= 0),
  kj          real        not null default 0 check (kj >= 0),
  tss         real,
  avg_power   real,
  np          real,
  ftp_w       real,
  weight_kg   real,
  -- average watts across the ride, in up to 120 slices, for the little chart
  power_trace smallint[]  check (power_trace is null or cardinality(power_trace) <= 120),
  updated_at  timestamptz not null default now(),
  primary key (user_id, ride_id)
);

create index activities_by_time on public.activities (started_at desc);

create table public.kudos (
  activity_id uuid        not null references public.activities (id) on delete cascade,
  user_id     uuid        not null default auth.uid() references public.profiles (user_id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (activity_id, user_id)
);

create table public.comments (
  id          uuid        primary key default gen_random_uuid(),
  activity_id uuid        not null references public.activities (id) on delete cascade,
  user_id     uuid        not null default auth.uid() references public.profiles (user_id) on delete cascade,
  body        text        not null check (char_length(body) between 1 and 500),
  created_at  timestamptz not null default now()
);

create index comments_by_activity on public.comments (activity_id, created_at);

-- Monthly challenges are defined in the app (src/core/community/challenges.ts);
-- the cloud only keeps who joined which. Ids look like '2026-12:distance'.

create table public.challenge_entries (
  challenge_id text        not null check (challenge_id ~ '^[0-9]{4}-[0-9]{2}:[a-z0-9-]{1,40}$'),
  user_id      uuid        not null default auth.uid() references public.profiles (user_id) on delete cascade,
  joined_at    timestamptz not null default now(),
  primary key (challenge_id, user_id)
);

-- Row-level security ----------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.activities enable row level security;
alter table public.kudos enable row level security;
alter table public.comments enable row level security;
alter table public.challenge_entries enable row level security;

-- yourself and accepted friends only; a pending request's name and photo come through my_friends()
create policy profiles_read on public.profiles for select to authenticated
  using (public.are_friends((select auth.uid()), user_id));
create policy profiles_insert on public.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- friendships change only through the functions below
create policy friendships_read on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester, addressee));

create policy activities_read on public.activities for select to authenticated
  using (
    user_id = (select auth.uid())
    or (public.are_friends((select auth.uid()), user_id)
        and exists (select 1 from public.profiles p where p.user_id = activities.user_id and p.share_rides))
  );
create policy activities_write on public.activities for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- kudos and comments: on rides you can see (the activities policy applies inside)
create policy kudos_read on public.kudos for select to authenticated
  using (exists (select 1 from public.activities a where a.id = kudos.activity_id));
create policy kudos_give on public.kudos for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.activities a where a.id = kudos.activity_id));
create policy kudos_take_back on public.kudos for delete to authenticated
  using (user_id = (select auth.uid()));

create policy comments_read on public.comments for select to authenticated
  using (exists (select 1 from public.activities a where a.id = comments.activity_id));
create policy comments_write on public.comments for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.activities a where a.id = comments.activity_id));
-- your own comment, or any comment on your own ride
create policy comments_delete on public.comments for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.activities a where a.id = comments.activity_id and a.user_id = (select auth.uid()))
  );

create policy entries_read on public.challenge_entries for select to authenticated
  using (public.are_friends((select auth.uid()), user_id));
create policy entries_join on public.challenge_entries for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy entries_leave on public.challenge_entries for delete to authenticated
  using (user_id = (select auth.uid()));

-- Friend functions ------------------------------------------------------------------

/**
 * Sends a friend request to an email address or a friend code. Returns
 * 'requested', 'accepted' (they had already asked you), 'pending' (you already
 * asked), 'already' (friends), 'self', 'not_found' or 'no_profile' (sign in
 * from the app once first).
 */
create function public.add_friend(p_who text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  who text := trim(coalesce(p_who, ''));
  them uuid;
  existing public.friendships;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where user_id = me) then
    return 'no_profile';
  end if;
  if position('@' in who) > 0 then
    select u.id into them from auth.users u
      where lower(u.email) = lower(who) and u.email_confirmed_at is not null
        and exists (select 1 from public.profiles p where p.user_id = u.id);
  else
    select p.user_id into them from public.profiles p where p.friend_code = upper(replace(who, '-', ''));
  end if;
  if them is null then
    return 'not_found';
  end if;
  if them = me then
    return 'self';
  end if;
  select * into existing from public.friendships f
    where (f.requester = me and f.addressee = them) or (f.requester = them and f.addressee = me);
  if found then
    if existing.status = 'accepted' then
      return 'already';
    end if;
    if existing.requester = them then
      update public.friendships set status = 'accepted', accepted_at = now()
        where requester = them and addressee = me;
      return 'accepted';
    end if;
    return 'pending';
  end if;
  insert into public.friendships (requester, addressee) values (me, them);
  return 'requested';
end $$;

/** Accepts or declines a request someone sent you. */
create function public.answer_friend(p_from uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted', accepted_at = now()
      where requester = p_from and addressee = me and status = 'pending';
  else
    delete from public.friendships where requester = p_from and addressee = me and status = 'pending';
  end if;
end $$;

/** Ends a friendship, or cancels a request you sent. */
create function public.remove_friend(p_other uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.friendships
    where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
end $$;

/** Your friends and requests either way, with their profiles: what the Friends tab shows. */
create function public.my_friends()
returns table (user_id uuid, display_name text, photo text, ftp_w integer, weight_kg real, status text, direction text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.display_name, p.photo,
         case when f.status = 'accepted' then p.ftp_w end,
         case when f.status = 'accepted' then p.weight_kg end,
         f.status,
         case when f.status = 'accepted' then 'friend' when f.requester = (select auth.uid()) then 'outgoing' else 'incoming' end,
         coalesce(f.accepted_at, f.created_at)
  from public.friendships f
  join public.profiles p on p.user_id = case when f.requester = (select auth.uid()) then f.addressee else f.requester end
  where (select auth.uid()) in (f.requester, f.addressee)
  order by f.status desc, p.display_name
$$;

-- Who may call what -----------------------------------------------------------------

revoke all on public.profiles, public.friendships, public.activities, public.kudos, public.comments, public.challenge_entries from public, anon;
grant select, insert, update on public.profiles to authenticated;
grant select on public.friendships to authenticated;
grant select, insert, update, delete on public.activities to authenticated;
grant select, insert, delete on public.kudos to authenticated;
grant select, insert, delete on public.comments to authenticated;
grant select, insert, delete on public.challenge_entries to authenticated;

-- a new profile's default friend code runs as the signed-in rider
revoke execute on function public.new_friend_code() from public, anon;
revoke execute on function public.are_friends(uuid, uuid) from public, anon;
revoke execute on function public.add_friend(text) from public, anon;
revoke execute on function public.answer_friend(uuid, boolean) from public, anon;
revoke execute on function public.remove_friend(uuid) from public, anon;
revoke execute on function public.my_friends() from public, anon;

grant execute on function public.new_friend_code() to authenticated;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.answer_friend(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.my_friends() to authenticated;
