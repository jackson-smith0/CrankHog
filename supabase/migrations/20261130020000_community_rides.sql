-- Friends open each other's rides: by default the same page the rider sees in
-- History (the ride's numbers, laps, zones, power curve, notes and debrief),
-- and its charts. Each rider chooses what goes, in Settings → Community; the
-- app leaves out what they turned off before anything is sent.
--
-- The charts are a small copy (power, cadence, speed, and heart rate when
-- it's shared) at '<user_id>/community/<ride_id>.json.gz' in the rider's
-- Storage folder. A friend may read exactly the copies named by rides they can
-- see, and nothing else in that folder.

alter table public.activities
  add column avg_hr real,
  add column detail jsonb check (detail is null or octet_length(detail::text) <= 262144),
  add column streams_path text,
  add column has_detail boolean generated always as (detail is not null) stored;

-- a ride may only point at its own rider's copy for that ride
alter table public.activities add constraint activities_streams_own_copy
  check (streams_path is null or streams_path = user_id::text || '/community/' || ride_id || '.json.gz');

-- the activities policy applies inside: only rides the reader can see
create policy crankhog_friends_read_shared_rides on storage.objects
  for select to authenticated
  using (bucket_id = 'crankhog' and exists (select 1 from public.activities a where a.streams_path = storage.objects.name));
