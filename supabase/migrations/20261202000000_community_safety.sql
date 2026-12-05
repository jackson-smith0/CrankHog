-- CrankHog community safety: reports, blocks, the moderator's take-down, and a
-- record of riders agreeing to the Community terms (App Store guideline 1.2,
-- user-generated content).
--
-- Report. A rider reports a friend's ride, a comment, or a rider (their name
-- and photo). The report is kept here, and the content is held back at once:
-- from the reporter and from everyone else except its owner, until the
-- moderator decides. Dismissing the report puts it back. The moderator gets an
-- email with what was reported and the SQL that acts on it. Runbook:
-- docs/CLOUD.md, "Moderation".
--
-- Block. Ends any friendship or request between the two, takes the blocked
-- rider's comments and kudos off the blocker's rides, hides each rider's
-- things from the other (on a friend they share too), and stops the blocked
-- rider finding or adding the blocker. Only the blocker can undo it.
--
-- Ban. The moderator can take a rider out of Community: their friendships,
-- comments and kudos go, nobody sees their rides, and nobody can add them.
-- Their own data and cloud sync are untouched.
--
-- The report email needs 'notify.resend_key' in Vault, like the new-rider
-- email, and goes to 'notify.reports_to' if it's set, otherwise to
-- crankhogapp@gmail.com, the address published for reports. 'notify.from' and
-- 'notify.url' apply as before. A failed email never blocks a report.

-- Tables ------------------------------------------------------------------------------

create table public.blocks (
  blocker    uuid        not null references auth.users (id) on delete cascade,
  blocked    uuid        not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create index blocks_blocked on public.blocks (blocked);

create table public.community_bans (
  user_id   uuid        primary key references auth.users (id) on delete cascade,
  reason    text,
  banned_at timestamptz not null default now()
);

create table public.reports (
  id          uuid        primary key default gen_random_uuid(),
  -- kept when the reporter deletes their account, so the moderator still has the report
  reporter    uuid        default auth.uid() references auth.users (id) on delete set null,
  kind        text        not null check (kind in ('ride', 'comment', 'rider')),
  -- activities.id, comments.id, or the reported rider's user id
  target_id   uuid        not null,
  reason      text        not null check (reason in ('offensive', 'harassment', 'sexual', 'spam', 'other')),
  note        text        check (note is null or char_length(note) <= 500),
  -- filled in by the database, never taken from the app: whose it is, and a copy of what was reported
  rider       uuid,
  content     text,
  status      text        not null default 'open' check (status in ('open', 'removed', 'dismissed')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);

create unique index reports_once on public.reports (reporter, kind, target_id);
create index reports_target on public.reports (kind, target_id) where status <> 'dismissed';
create index reports_open on public.reports (created_at) where status = 'open';

-- which version of the Community terms each rider agreed to, and when
create table public.community_terms (
  user_id   uuid        primary key references auth.users (id) on delete cascade,
  version   text        not null check (char_length(version) between 1 and 20),
  agreed_at timestamptz not null default now()
);

alter table public.blocks enable row level security;
alter table public.community_bans enable row level security;
alter table public.reports enable row level security;
alter table public.community_terms enable row level security;

-- Blocks change only through block_rider() and unblock_rider(); nobody reads bans or terms directly.
create policy blocks_read on public.blocks for select to authenticated
  using (blocker = (select auth.uid()));
-- a rider files their own reports and sees only those
create policy reports_file on public.reports for insert to authenticated
  with check (reporter = (select auth.uid()));
create policy reports_read on public.reports for select to authenticated
  using (reporter = (select auth.uid()));

-- Who is kept apart, and what's held back ---------------------------------------------

/**
 * True when either rider blocked the other, or either was taken out of
 * Community. It answers only about pairs that include the rider asking, so
 * nobody can look up who blocked whom among other riders.
 */
create function public.kept_apart(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) in (a, b) and (
    exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a))
    or exists (select 1 from public.community_bans where user_id in (a, b))
  )
$$;

/** True for a rider the moderator took out of Community. */
create function public.is_banned(u uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_bans where user_id = u)
$$;

/** True while a report holds a ride, comment or rider back: waiting for the moderator, or taken down. */
create function public.held_back(p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reports r where r.kind = p_kind and r.target_id = p_id and r.status in ('open', 'removed'))
$$;

-- Friends are no longer friends once kept apart; this reaches profiles,
-- activities, challenge entries and the shared charts in Storage.
create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a = b or (
    exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a))
    )
    and not public.kept_apart(a, b)
  )
$$;

-- Policies that change ----------------------------------------------------------------

drop policy activities_read on public.activities;
create policy activities_read on public.activities for select to authenticated
  using (
    user_id = (select auth.uid())
    or (public.are_friends((select auth.uid()), user_id)
        and exists (select 1 from public.profiles p where p.user_id = activities.user_id and p.share_rides)
        and not public.held_back('ride', id))
  );

-- on rides you can see, and never from someone kept apart from you
drop policy kudos_read on public.kudos;
create policy kudos_read on public.kudos for select to authenticated
  using (
    exists (select 1 from public.activities a where a.id = kudos.activity_id)
    and (user_id = (select auth.uid()) or not public.kept_apart((select auth.uid()), user_id))
  );

drop policy kudos_give on public.kudos;
create policy kudos_give on public.kudos for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not public.is_banned((select auth.uid()))
    and exists (select 1 from public.activities a where a.id = kudos.activity_id)
  );

-- a reported comment stays with its author only, until the moderator decides
drop policy comments_read on public.comments;
create policy comments_read on public.comments for select to authenticated
  using (
    exists (select 1 from public.activities a where a.id = comments.activity_id)
    and (
      user_id = (select auth.uid())
      or (not public.kept_apart((select auth.uid()), user_id) and not public.held_back('comment', id))
    )
  );

drop policy comments_write on public.comments;
create policy comments_write on public.comments for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and not public.is_banned((select auth.uid()))
    and exists (select 1 from public.activities a where a.id = comments.activity_id)
  );

-- Friend functions that change ----------------------------------------------------------

/**
 * Sends a friend request to an email address or a friend code. As before, plus
 * 'blocked' (you blocked them: unblock first) and 'banned' (you were taken out
 * of Community). Someone who blocked you, or who was taken out, is 'not_found'.
 */
create or replace function public.add_friend(p_who text)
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
  if public.is_banned(me) then
    return 'banned';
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
  if exists (select 1 from public.blocks where blocker = me and blocked = them) then
    return 'blocked';
  end if;
  if public.kept_apart(me, them) then
    return 'not_found';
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
create or replace function public.answer_friend(p_from uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_accept and not public.kept_apart(p_from, me) then
    update public.friendships set status = 'accepted', accepted_at = now()
      where requester = p_from and addressee = me and status = 'pending';
  else
    delete from public.friendships where requester = p_from and addressee = me and status = 'pending';
  end if;
end $$;

/** Your friends and requests either way, with their profiles. A rider held back by a report shows as "Rider", with no photo. */
create or replace function public.my_friends()
returns table (user_id uuid, display_name text, photo text, ftp_w integer, weight_kg real, status text, direction text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.user_id,
         case when public.held_back('rider', p.user_id) then 'Rider' else p.display_name end,
         case when public.held_back('rider', p.user_id) then null else p.photo end,
         case when f.status = 'accepted' then p.ftp_w end,
         case when f.status = 'accepted' then p.weight_kg end,
         f.status,
         case when f.status = 'accepted' then 'friend' when f.requester = (select auth.uid()) then 'outgoing' else 'incoming' end,
         coalesce(f.accepted_at, f.created_at)
  from public.friendships f
  join public.profiles p on p.user_id = case when f.requester = (select auth.uid()) then f.addressee else f.requester end
  where (select auth.uid()) in (f.requester, f.addressee)
    and not public.kept_apart(f.requester, f.addressee)
  order by f.status desc, p.display_name
$$;

-- Blocks ------------------------------------------------------------------------------

/** Blocks a rider: see the top of this file. Blocking someone already blocked does nothing more. */
create function public.block_rider(p_other uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_other is null or p_other = me or not exists (select 1 from auth.users where id = p_other) then
    return;
  end if;
  insert into public.blocks (blocker, blocked) values (me, p_other) on conflict do nothing;
  delete from public.friendships
    where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
  delete from public.comments c using public.activities a
    where a.id = c.activity_id and a.user_id = me and c.user_id = p_other;
  delete from public.kudos k using public.activities a
    where a.id = k.activity_id and a.user_id = me and k.user_id = p_other;
end $$;

/** Unblocks a rider. You're not friends again until one of you asks and the other accepts. */
create function public.unblock_rider(p_other uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.blocks where blocker = me and blocked = p_other;
end $$;

/** The riders you blocked, newest first: Settings → Community. */
create function public.my_blocks()
returns table (user_id uuid, display_name text, photo text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.blocked,
         case when public.held_back('rider', b.blocked) then 'Rider' else coalesce(p.display_name, 'Rider') end,
         case when public.held_back('rider', b.blocked) then null else p.photo end,
         b.created_at
  from public.blocks b
  left join public.profiles p on p.user_id = b.blocked
  where b.blocker = (select auth.uid())
  order by b.created_at desc
$$;

-- Reports ----------------------------------------------------------------------------

-- Checks the reporter can see what they report, and fills in whose it is and a
-- copy of it. Reporting the same thing twice quietly does nothing.
create function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  owner uuid;
  body text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  new.reporter := me;
  new.status := 'open';
  new.created_at := now();
  new.resolved_at := null;
  if exists (select 1 from public.reports where reporter = me and kind = new.kind and target_id = new.target_id) then
    return null;
  end if;
  if (select count(*) from public.reports where reporter = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'That''s a lot of reports for one day. Email crankhogapp@gmail.com instead.';
  end if;

  if new.kind = 'ride' then
    select a.user_id, 'Ride: ' || a.name || coalesce(E'\nNotes: ' || (a.detail ->> 'notes'), '')
      into owner, body
      from public.activities a
      where a.id = new.target_id and public.are_friends(me, a.user_id);
  elsif new.kind = 'comment' then
    select c.user_id, c.body
      into owner, body
      from public.comments c
      join public.activities a on a.id = c.activity_id
      where c.id = new.target_id and public.are_friends(me, a.user_id);
  else
    -- a friend, a request either way, someone you blocked, or someone whose comment you can see
    select p.user_id, 'Name: ' || p.display_name || case when p.photo is not null then E'\nPhoto: yes' else E'\nPhoto: none' end
      into owner, body
      from public.profiles p
      where p.user_id = new.target_id
        and (
          exists (select 1 from public.friendships f where (f.requester = me and f.addressee = p.user_id) or (f.requester = p.user_id and f.addressee = me))
          or exists (select 1 from public.blocks b where b.blocker = me and b.blocked = p.user_id)
          or exists (select 1 from public.comments c join public.activities a on a.id = c.activity_id
                     where c.user_id = p.user_id and public.are_friends(me, a.user_id))
        );
  end if;
  if owner is null or owner = me then
    raise exception 'That isn''t there to report any more.';
  end if;
  new.rider := owner;
  new.content := left(body, 2000);
  return new;
end $$;

create trigger crankhog_report_check
  before insert on public.reports
  for each row execute function public.reports_before_insert();

-- The moderator's email, with the SQL that acts on the report.
create function public.notify_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  api_key text;
  to_addr text;
  from_addr text;
  api_url text;
  reporter_email text;
  rider_email text;
  rider_name text;
  what text;
  why text;
begin
  begin
    select decrypted_secret into api_key from vault.decrypted_secrets where name = 'notify.resend_key';
    if api_key is null then
      return new;
    end if;
    select coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'notify.reports_to'), 'crankhogapp@gmail.com')
      into to_addr;
    select coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'notify.from'), 'CrankHog <riders@crankhog.app>')
      into from_addr;
    select coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'notify.url'), 'https://api.resend.com/emails')
      into api_url;
    select email into reporter_email from auth.users where id = new.reporter;
    select email into rider_email from auth.users where id = new.rider;
    select regexp_replace(display_name, '[[:cntrl:]]+', ' ', 'g') into rider_name from public.profiles where user_id = new.rider;
    what := case new.kind when 'ride' then 'a ride' when 'comment' then 'a comment' else 'a name or photo' end;
    why := case new.reason
      when 'offensive' then 'Hateful or offensive'
      when 'harassment' then 'Bullying or harassment'
      when 'sexual' then 'Sexual content'
      when 'spam' then 'Spam or a fake account'
      else 'Something else' end;
    perform net.http_post(
      url := api_url,
      body := jsonb_build_object(
        'from', from_addr,
        'to', jsonb_build_array(to_addr),
        'subject', 'CrankHog report: ' || what || ' by ' || coalesce(rider_name, 'a rider'),
        'text',
          coalesce(reporter_email, 'A rider') || ' reported ' || what || ' by ' || coalesce(rider_name, 'a rider')
          || ' (' || coalesce(rider_email, 'no email') || ').' || E'\n\n'
          || 'Reason: ' || why || E'\n'
          || coalesce('Their note: ' || new.note || E'\n', '')
          || E'\nWhat was reported:\n' || coalesce(new.content, '(gone)') || E'\n\n'
          || 'It''s hidden from everyone but its owner until you decide. The terms promise action within 24 hours.' || E'\n\n'
          || 'In the Supabase SQL editor (https://supabase.com/dashboard/project/_/sql/new):' || E'\n\n'
          || 'Take it down:' || E'\n  select public.moderate(''' || new.id || ''', ''remove'');' || E'\n'
          || 'Put it back (nothing wrong with it):' || E'\n  select public.moderate(''' || new.id || ''', ''dismiss'');' || E'\n'
          || 'Take the rider out of Community:' || E'\n  select public.moderate(''' || new.id || ''', ''ban'');' || E'\n\n'
          || 'Report ' || new.id || ', ' || to_char(new.created_at at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC.'
      ),
      headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json')
    );
  exception when others then
    raise warning 'crankhog: report email not sent: %', sqlerrm;
  end;
  return new;
end $$;

create trigger crankhog_report_email
  after insert on public.reports
  for each row execute function public.notify_report();

-- The moderator -----------------------------------------------------------------------
-- Run from the SQL editor (as postgres); no rider can call these.

/** Takes a rider out of Community, or puts them back (p_on false). */
create function public.ban_rider(p_user uuid, p_reason text default null, p_on boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not p_on then
    delete from public.community_bans where user_id = p_user;
    return;
  end if;
  insert into public.community_bans (user_id, reason) values (p_user, p_reason)
    on conflict (user_id) do update set reason = excluded.reason;
  delete from public.friendships where p_user in (requester, addressee);
  delete from public.comments where user_id = p_user;
  delete from public.kudos where user_id = p_user;
end $$;

/**
 * Acts on a report, and every other report of the same thing:
 *   'remove'  takes it down: a comment is deleted; a ride stays in its rider's
 *             own feed and stays hidden from everyone else, even if it's sent
 *             again; a rider's name and photo go back to "Rider" and none.
 *   'dismiss' puts it back where friends see it.
 *   'ban'     takes it down and takes its rider out of Community.
 */
create function public.moderate(p_report uuid, p_action text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.reports;
begin
  select * into r from public.reports where id = p_report;
  if not found then
    return 'No report with that id.';
  end if;
  if p_action not in ('remove', 'dismiss', 'ban') then
    raise exception 'The action is remove, dismiss or ban.';
  end if;
  if p_action = 'dismiss' then
    update public.reports set status = 'dismissed', resolved_at = now()
      where kind = r.kind and target_id = r.target_id and status <> 'dismissed';
    return 'Dismissed: it shows again.';
  end if;
  if r.kind = 'comment' then
    delete from public.comments where id = r.target_id;
  elsif r.kind = 'rider' then
    update public.profiles set display_name = 'Rider', photo = null where user_id = r.rider;
  end if;
  update public.reports set status = 'removed', resolved_at = now()
    where kind = r.kind and target_id = r.target_id and status <> 'removed';
  if p_action = 'ban' and r.rider is not null then
    perform public.ban_rider(r.rider, 'report ' || r.id);
    return 'Taken down, and the rider is out of Community.';
  end if;
  return 'Taken down.';
end $$;

-- Terms -------------------------------------------------------------------------------

/** Records that this rider agreed to a version of the Community terms. */
create function public.agree_to_community_terms(p_version text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.community_terms (user_id, version) values (me, left(p_version, 20))
    on conflict (user_id) do update set version = excluded.version, agreed_at = now();
end $$;

-- Who may call what -------------------------------------------------------------------

revoke all on public.blocks, public.community_bans, public.reports, public.community_terms from public, anon, authenticated;
grant select on public.blocks to authenticated;
grant select, insert on public.reports to authenticated;

revoke execute on function public.reports_before_insert() from public, anon, authenticated;
revoke execute on function public.notify_report() from public, anon, authenticated;
revoke execute on function public.ban_rider(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.moderate(uuid, text) from public, anon, authenticated;

-- used inside the policies above, so the signed-in rider runs them
revoke execute on function public.kept_apart(uuid, uuid) from public, anon;
revoke execute on function public.is_banned(uuid) from public, anon;
revoke execute on function public.held_back(text, uuid) from public, anon;
revoke execute on function public.block_rider(uuid) from public, anon;
revoke execute on function public.unblock_rider(uuid) from public, anon;
revoke execute on function public.my_blocks() from public, anon;
revoke execute on function public.agree_to_community_terms(text) from public, anon;

grant execute on function public.kept_apart(uuid, uuid) to authenticated;
grant execute on function public.is_banned(uuid) to authenticated;
grant execute on function public.held_back(text, uuid) to authenticated;
grant execute on function public.block_rider(uuid) to authenticated;
grant execute on function public.unblock_rider(uuid) to authenticated;
grant execute on function public.my_blocks() to authenticated;
grant execute on function public.agree_to_community_terms(text) to authenticated;
