-- Astly Check: uploading a finished report and showing it on the public page.
--
-- Run after 0001_init.sql (Supabase SQL editor). Running it again changes nothing.
-- The access model is unchanged: only the server, with the secret key, reads or writes.

begin;

-- ---------------------------------------------------------------------------
-- Results: one row per subject
-- ---------------------------------------------------------------------------

-- A test can produce several results (one per camera lens, one per screen of a foldable).
-- '' stands for "no subject" so the column can be part of the primary key.
alter table public.inspection_results
  add column if not exists subject text not null default '',
  -- Machine codes explaining the status; the report page translates them.
  add column if not exists reasons text[] not null default '{}';

-- Replace the key only while it still lacks the subject, so a second run does not rebuild it.
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.inspection_results'::regclass
      and c.contype = 'p'
      and a.attname = 'subject'
  ) then
    alter table public.inspection_results drop constraint if exists inspection_results_pkey;
    alter table public.inspection_results
      add constraint inspection_results_pkey primary key (inspection_id, test_id, subject);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Inspections: what the public page shows
-- ---------------------------------------------------------------------------

alter table public.inspections
  add column if not exists manufacturer text,
  add column if not exists brand text,
  add column if not exists market_name text,
  add column if not exists os_name text,
  add column if not exists device_type text,
  add column if not exists is_emulator boolean not null default false,
  -- Language the uploader used; the public page opens in it.
  add column if not exists language text not null default 'th',
  add column if not exists lock_summary text,
  -- Results the server changed or dropped while checking the upload, as "testId:reason".
  add column if not exists adjusted text[] not null default '{}',
  -- The phone's own clock when the inspection started. Not trusted; kept for reference.
  add column if not exists client_created_at timestamptz,
  -- The normalized report exactly as the public page serves it. Never contains the IMEI.
  add column if not exists report jsonb;

-- Finding earlier reports of the same device by the keyed hash of its IMEI.
create index if not exists inspections_imei_hash_idx
  on public.inspections (imei_hash)
  where imei_hash is not null;

-- ---------------------------------------------------------------------------
-- Rulesets the app has shipped with
-- ---------------------------------------------------------------------------

-- inspections.ruleset_version references this table, so every version an app can send has to
-- exist here. Thresholds stay empty until the server scores uploads itself.
insert into public.rulesets (version, thresholds, is_current)
values
  ('r1-2026-11-30', '{}'::jsonb, false),
  ('r2-2026-11-30', '{}'::jsonb, false)
on conflict (version) do nothing;

-- Marked in a second step: only one row may be current, and a newer one must not be replaced.
update public.rulesets
set is_current = true
where version = 'r2-2026-11-30'
  and not exists (select 1 from public.rulesets where is_current);

-- ---------------------------------------------------------------------------
-- Still locked down
-- ---------------------------------------------------------------------------

alter table public.inspections enable row level security;
alter table public.inspection_results enable row level security;
alter table public.rulesets enable row level security;

-- Repeated from 0001 so nothing granted in between survives.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

commit;
