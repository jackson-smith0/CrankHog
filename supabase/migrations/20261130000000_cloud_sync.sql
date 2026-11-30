-- CrankHog cloud sync.
--
-- One table of records holds everything a rider keeps. A private Storage bucket holds the big
-- things (ride streams, FIT files, pictures). Vault holds keys and tokens. And the project
-- owner gets an email for every new rider.
--
-- Run once after this migration, in the hosted project's SQL editor (never in this repo,
-- which is public):
--
--   select vault.create_secret('<Resend API key>', 'notify.resend_key');
--   select vault.create_secret('<your email address>', 'notify.to');
--
-- Optional overrides: 'notify.from' (default 'CrankHog <riders@crankhog.app>', a sender on the
-- domain verified in Resend) and 'notify.url' (default https://api.resend.com/emails).
-- Until notify.resend_key and notify.to exist, sign-ups work and no email goes out.

create extension if not exists pg_net with schema extensions;

-- Records -----------------------------------------------------------------------------------

create table public.records (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  -- Who pulls it: 'data' (the app's database and settings), 'secrets' (keys and tokens,
  -- values in Vault) or 'files' (documents).
  scope      text        not null check (scope in ('data', 'secrets', 'files')),
  kind       text        not null check (char_length(kind) between 1 and 100),
  key        text        not null check (char_length(key) between 1 and 1000),
  data       jsonb,
  -- Set when the content lives in Storage instead, under '<user_id>/'.
  blob_path  text        check (blob_path is null or char_length(blob_path) <= 1100),
  deleted    boolean     not null default false,
  hash       text        check (hash is null or char_length(hash) <= 64),
  changed_at timestamptz not null,
  device_id  text        not null check (char_length(device_id) between 1 and 64),
  -- Set by the trigger: the rider's own counter, in commit order.
  rev        bigint      not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, key),
  constraint records_data_size check (data is null or octet_length(data::text) <= 1048576)
);

create index records_pull on public.records (user_id, scope, rev);

-- One counter per rider. Taking it locks the rider's row until the transaction commits, so a
-- rider's writes get their revs in commit order, and a pull of `rev > cursor` never skips one.
create table public.record_revs (
  user_id uuid   primary key references auth.users (id) on delete cascade,
  rev     bigint not null default 0
);

alter table public.record_revs enable row level security;
revoke all on public.record_revs from public, anon, authenticated;

create function public.records_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Last writer wins: an older change never overwrites a newer one.
  if tg_op = 'UPDATE' and new.changed_at < old.changed_at then
    return null;
  end if;
  insert into public.record_revs as r (user_id, rev) values (new.user_id, 1)
    on conflict (user_id) do update set rev = r.rev + 1
    returning r.rev into new.rev;
  new.updated_at := now();
  return new;
end $$;

create trigger records_before_write
  before insert or update on public.records
  for each row execute function public.records_before_write();

alter table public.records enable row level security;

create policy records_own on public.records
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.records from public, anon;
grant select, insert, update, delete on public.records to authenticated;

-- Storage -----------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('crankhog', 'crankhog', false, 52428800)
on conflict (id) do nothing;

create policy crankhog_own_read on storage.objects
  for select to authenticated
  using (bucket_id = 'crankhog' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy crankhog_own_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'crankhog' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy crankhog_own_update on storage.objects
  for update to authenticated
  using (bucket_id = 'crankhog' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'crankhog' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy crankhog_own_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'crankhog' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Secrets in Vault --------------------------------------------------------------------------
-- Each secret is a Vault entry named '<user_id>/<name>'. Its record in public.records carries
-- no value and no hash, only when it changed, so other devices know to fetch it.

create function public.put_my_secret(p_name text, p_value text, p_changed_at timestamptz, p_device_id text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  vname text;
  sid uuid;
  newest timestamptz;
  r bigint;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_name is null or p_name !~ '^[a-z0-9][a-z0-9._-]{0,99}$' then
    raise exception 'bad secret name' using errcode = '22023';
  end if;
  if p_value is null or octet_length(p_value) > 65536 then
    raise exception 'bad secret value' using errcode = '22023';
  end if;
  select changed_at into newest from public.records where user_id = uid and kind = 'secret' and key = p_name;
  if newest is not null and newest > p_changed_at then
    return null; -- a newer change is already in; keep it
  end if;
  vname := uid::text || '/' || p_name;
  select id into sid from vault.secrets where name = vname;
  if sid is null then
    perform vault.create_secret(p_value, vname);
  else
    perform vault.update_secret(sid, p_value);
  end if;
  insert into public.records (user_id, scope, kind, key, changed_at, device_id)
  values (uid, 'secrets', 'secret', p_name, p_changed_at, p_device_id)
  on conflict (user_id, kind, key) do update
    set deleted = false, data = null, hash = null, changed_at = excluded.changed_at, device_id = excluded.device_id
  returning rev into r;
  return r;
end $$;

create function public.get_my_secrets(p_names text[])
returns table (name text, value text)
language sql stable security definer set search_path = '' as $$
  select substr(s.name, 38), s.decrypted_secret
  from vault.decrypted_secrets s
  where (select auth.uid()) is not null
    and s.name in (select (select auth.uid())::text || '/' || n from unnest(p_names) as n);
$$;

create function public.delete_my_secret(p_name text, p_changed_at timestamptz, p_device_id text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  newest timestamptz;
  r bigint;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_name is null or p_name !~ '^[a-z0-9][a-z0-9._-]{0,99}$' then
    raise exception 'bad secret name' using errcode = '22023';
  end if;
  select changed_at into newest from public.records where user_id = uid and kind = 'secret' and key = p_name;
  if newest is not null and newest > p_changed_at then
    return null;
  end if;
  delete from vault.secrets where name = uid::text || '/' || p_name;
  insert into public.records (user_id, scope, kind, key, deleted, changed_at, device_id)
  values (uid, 'secrets', 'secret', p_name, true, p_changed_at, p_device_id)
  on conflict (user_id, kind, key) do update
    set deleted = true, data = null, hash = null, changed_at = excluded.changed_at, device_id = excluded.device_id
  returning rev into r;
  return r;
end $$;

-- Delete my cloud data ----------------------------------------------------------------------
-- The app removes the rider's Storage objects through the Storage API first (Storage refuses
-- direct deletes from its tables), then calls this. Nothing on the rider's devices changes.

create function public.delete_my_cloud_data()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from vault.secrets where name like uid::text || '/%';
  delete from public.records where user_id = uid;
  delete from public.record_revs where user_id = uid;
  delete from auth.users where id = uid;
end $$;

-- An email to the owner for every new rider ---------------------------------------------------
-- Fires when a rider's email is first confirmed, which is the first code they type in. Someone
-- who asks for a code and never uses it doesn't count. A failed email never blocks a sign-up.

create function public.notify_new_rider() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  api_key text;
  to_addr text;
  from_addr text;
  api_url text;
  riders bigint;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;
  begin
    select decrypted_secret into api_key from vault.decrypted_secrets where name = 'notify.resend_key';
    select decrypted_secret into to_addr from vault.decrypted_secrets where name = 'notify.to';
    if api_key is null or to_addr is null then
      return new;
    end if;
    select coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'notify.from'), 'CrankHog <riders@crankhog.app>')
      into from_addr;
    select coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'notify.url'), 'https://api.resend.com/emails')
      into api_url;
    select count(*) into riders from auth.users where email_confirmed_at is not null;
    perform net.http_post(
      url := api_url,
      body := jsonb_build_object(
        'from', from_addr,
        'to', jsonb_build_array(to_addr),
        'subject', 'New CrankHog rider: ' || coalesce(new.email, 'no email'),
        'text', 'New CrankHog rider: ' || coalesce(new.email, 'no email') || E'\n\n'
          || riders || case when riders = 1 then ' rider' else ' riders' end || ' in total.'
      ),
      headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json')
    );
  exception when others then
    raise warning 'crankhog: new-rider email not sent: %', sqlerrm;
  end;
  return new;
end $$;

create trigger crankhog_new_rider
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.notify_new_rider();

-- Who may call what -------------------------------------------------------------------------

revoke execute on function public.records_before_write() from public, anon, authenticated;
revoke execute on function public.notify_new_rider() from public, anon, authenticated;

revoke execute on function public.put_my_secret(text, text, timestamptz, text) from public, anon;
revoke execute on function public.get_my_secrets(text[]) from public, anon;
revoke execute on function public.delete_my_secret(text, timestamptz, text) from public, anon;
revoke execute on function public.delete_my_cloud_data() from public, anon;

grant execute on function public.put_my_secret(text, text, timestamptz, text) to authenticated;
grant execute on function public.get_my_secrets(text[]) to authenticated;
grant execute on function public.delete_my_secret(text, timestamptz, text) to authenticated;
grant execute on function public.delete_my_cloud_data() to authenticated;
