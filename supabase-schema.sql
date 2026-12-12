-- Frontier AI US jobs trend warehouse (Supabase / PostgreSQL)
-- Run once in the Supabase SQL editor. Collectors write with the service-role key;
-- the dashboard only needs SELECT on the analytics view.

create extension if not exists pgcrypto;

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  display_name text not null,
  parent_company text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.source_registry (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  source_name text not null,
  source_kind text not null check (source_kind in
    ('official_ats','official_careers','linkedin_email','public_library','archive')),
  endpoint text not null,
  cadence_minutes integer,
  authority_rank smallint not null check (authority_rank between 1 and 5),
  enabled boolean not null default true,
  notes text,
  unique (company_id, source_name, endpoint)
);

create table if not exists public.collection_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.source_registry(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','ok','warning','failed')),
  http_status integer,
  records_seen integer not null default 0,
  records_new integer not null default 0,
  records_changed integer not null default 0,
  records_closed integer not null default 0,
  response_hash text,
  error_message text,
  audit jsonb not null default '{}'::jsonb
);

create table if not exists public.job_postings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  canonical_key text not null unique,
  official_requisition_id text,
  canonical_apply_url text,
  title text not null,
  job_function text not null default 'Other',
  employment_type text,
  workplace_type text,
  description_text text,
  primary_city text,
  primary_state_code text,
  country_code text not null default 'US',
  location_group text generated always as (
    case
      when primary_state_code = 'CA' then 'CA'
      when primary_state_code = 'NY' then 'NY'
      else 'Rest of US'
    end
  ) stored,
  salary_currency text,
  salary_period text,
  salary_min numeric,
  salary_max numeric,
  salary_midpoint numeric generated always as (
    case
      when salary_min is not null and salary_max is not null then (salary_min + salary_max) / 2
      else coalesce(salary_min, salary_max)
    end
  ) stored,
  min_experience_years numeric,
  title_skills text[] not null default '{}',
  first_source_name text,
  collection_type text not null default 'forward' check
    (collection_type in ('forward','backfill')),
  backfill_confidence text check
    (backfill_confidence is null or backfill_confidence in ('high','medium','low')),
  source_posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  closed_at timestamptz,
  status text not null default 'open' check
    (status in ('open','closed','unverified_secondary','review')),
  verification_confidence numeric(4,3) not null default 1.000 check
    (verification_confidence between 0 and 1),
  content_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, official_requisition_id)
);

create index if not exists job_postings_company_idx on public.job_postings(company_id);
create index if not exists job_postings_seen_idx on public.job_postings(first_seen_at desc);
create index if not exists job_postings_state_idx on public.job_postings(primary_state_code);
create index if not exists job_postings_function_idx on public.job_postings(job_function);
create index if not exists job_postings_status_idx on public.job_postings(status);

alter table public.job_postings add column if not exists ai_org text;
alter table public.job_postings add column if not exists org_match_field text;
alter table public.job_postings add column if not exists org_match_evidence text;
alter table public.job_postings add column if not exists org_classifier_version text;

create table if not exists public.job_locations (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.job_postings(id) on delete cascade,
  city text,
  state_code text,
  country_code text not null default 'US',
  raw_location text,
  unique (job_id, city, state_code, country_code)
);

-- Every source claim is retained, even when multiple claims map to one job.
create table if not exists public.source_observations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.collection_runs(id) on delete cascade,
  source_id uuid not null references public.source_registry(id),
  job_id uuid references public.job_postings(id),
  source_job_id text not null,
  source_url text,
  source_posted_at timestamptz,
  observed_at timestamptz not null default now(),
  raw_hash text not null,
  payload jsonb not null,
  verification_status text not null default 'pending' check
    (verification_status in ('pending','verified','conflict','secondary_only')),
  unique (run_id, source_id, source_job_id)
);

create index if not exists source_observations_job_idx on public.source_observations(job_id);
create index if not exists source_observations_source_job_idx
  on public.source_observations(source_id, source_job_id, observed_at desc);

-- A version row is added only when normalized content changes.
create table if not exists public.job_versions (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.job_postings(id) on delete cascade,
  valid_from timestamptz not null default now(),
  content_hash text not null,
  changed_fields text[] not null default '{}',
  normalized_record jsonb not null,
  unique (job_id, content_hash)
);

create or replace view public.job_posting_analytics as
select
  j.id,
  c.display_name as company,
  j.title,
  j.job_function,
  j.employment_type,
  j.workplace_type,
  j.primary_state_code as state_code,
  j.location_group,
  j.salary_midpoint,
  j.min_experience_years,
  j.title_skills,
  j.ai_org,
  j.org_match_field,
  j.org_match_evidence,
  j.org_classifier_version,
  j.first_source_name,
  j.collection_type,
  j.backfill_confidence,
  j.source_posted_at,
  j.first_seen_at,
  j.last_seen_at,
  j.closed_at,
  j.status,
  j.verification_confidence
from public.job_postings j
join public.companies c on c.id = j.company_id
where j.country_code = 'US'
  and j.status <> 'unverified_secondary';

create or replace view public.source_run_analytics as
select
  s.id,
  coalesce(c.display_name, 'All companies') as company,
  s.source_name,
  s.source_kind,
  s.endpoint,
  s.cadence_minutes,
  s.enabled,
  latest_attempt.started_at as last_attempt_at,
  latest_attempt.status as last_status,
  coalesce(latest_attempt.records_seen, 0) as records_seen,
  coalesce(nullif(latest_attempt.audit->>'us_eligible', '')::integer, 0) as us_eligible,
  coalesce(nullif(latest_attempt.audit->>'duplicates_removed', '')::integer, 0) as duplicates_removed,
  coalesce(nullif(latest_attempt.audit->>'duplicates_within_source', '')::integer, 0) as duplicates_within_source,
  coalesce(nullif(latest_attempt.audit->>'overlap_with_current', '')::integer, 0) as overlap_with_current,
  coalesce(nullif(latest_attempt.audit->>'outside_us', '')::integer, 0) as outside_us,
  coalesce(nullif(latest_attempt.audit->>'out_of_scope_org', '')::integer, 0) as out_of_scope_org,
  coalesce(nullif(latest_attempt.audit->>'unique_us_kept', '')::integer, 0) as unique_us_kept,
  coalesce(nullif(latest_attempt.audit->>'unresolved_points', '')::integer, 0) as unresolved_points,
  latest_success.finished_at as last_success_at,
  coalesce(run_quality.successful_runs, 0) as successful_runs,
  coalesce(run_quality.total_runs, 0) as total_runs,
  case when coalesce(run_quality.total_runs, 0) = 0 then null
       else round(100.0 * run_quality.successful_runs / run_quality.total_runs, 1)
  end as reliability_pct,
  coalesce(points.current_week_points, 0) as current_week_points,
  coalesce(points.previous_week_points, 0) as previous_week_points,
  coalesce(points.forward_points, 0) as forward_points,
  coalesce(points.backfill_points, 0) as backfill_points
from public.source_registry s
left join public.companies c on c.id = s.company_id
left join lateral (
  select r.started_at, r.status, r.records_seen, r.audit
  from public.collection_runs r
  where r.source_id = s.id
  order by r.started_at desc
  limit 1
) latest_attempt on true
left join lateral (
  select r.finished_at
  from public.collection_runs r
  where r.source_id = s.id and r.status = 'ok'
  order by r.finished_at desc nulls last
  limit 1
) latest_success on true
left join lateral (
  select
    count(*) filter (where r.status = 'ok') as successful_runs,
    count(*) as total_runs
  from public.collection_runs r
  where r.source_id = s.id
    and r.started_at >= now() - interval '30 days'
) run_quality on true
left join lateral (
  select
    count(distinct coalesce(o.job_id::text, s.id::text || ':' || o.source_job_id))
      filter (where o.observed_at >= date_trunc('week', now())) as current_week_points,
    count(distinct coalesce(o.job_id::text, s.id::text || ':' || o.source_job_id))
      filter (where o.observed_at >= date_trunc('week', now()) - interval '7 days'
              and o.observed_at < date_trunc('week', now())) as previous_week_points,
    count(distinct o.job_id) filter (where j.collection_type = 'forward') as forward_points,
    count(distinct o.job_id) filter (where j.collection_type = 'backfill') as backfill_points
  from public.source_observations o
  left join public.job_postings j on j.id = o.job_id
  where o.source_id = s.id
) points on true;

alter table public.companies enable row level security;
alter table public.source_registry enable row level security;
alter table public.collection_runs enable row level security;
alter table public.job_postings enable row level security;
alter table public.job_locations enable row level security;
alter table public.source_observations enable row level security;
alter table public.job_versions enable row level security;

-- The dashboard can read only the cleaned canonical table. Raw payloads and run
-- diagnostics remain service-role-only. Remove this policy for a private app and
-- proxy reads through your own authenticated backend instead.
drop policy if exists "public dashboard reads canonical jobs" on public.job_postings;
create policy "public dashboard reads canonical jobs"
on public.job_postings for select to anon
using (country_code = 'US' and status <> 'unverified_secondary');

drop policy if exists "public dashboard reads company names" on public.companies;
create policy "public dashboard reads company names"
on public.companies for select to anon
using (active = true);

grant usage on schema public to anon;
grant select on public.job_posting_analytics to anon;
grant select on public.source_run_analytics to anon;

insert into public.companies (slug, display_name, parent_company)
values
  ('anthropic', 'Anthropic', null),
  ('openai', 'OpenAI', null),
  ('xai', 'xAI', null),
  ('google-deepmind', 'Google DeepMind', 'Google')
on conflict (slug) do update set
  display_name = excluded.display_name,
  parent_company = excluded.parent_company,
  active = true;

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select c.id, 'Anthropic Greenhouse', 'official_ats',
  'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true', 360, 1,
  'Public GET; canonical current postings.'
from public.companies c
where c.slug = 'anthropic'
  and not exists (select 1 from public.source_registry s where s.endpoint = 'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true');

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select c.id, 'OpenAI Ashby', 'official_ats',
  'https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true', 360, 1,
  'Public GET with compensation; canonical current postings.'
from public.companies c
where c.slug = 'openai'
  and not exists (select 1 from public.source_registry s where s.endpoint = 'https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true');

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select c.id, 'xAI Greenhouse', 'official_ats',
  'https://boards-api.greenhouse.io/v1/boards/xai/jobs?content=true', 360, 1,
  'Public GET; canonical current postings.'
from public.companies c
where c.slug = 'xai'
  and not exists (select 1 from public.source_registry s where s.endpoint = 'https://boards-api.greenhouse.io/v1/boards/xai/jobs?content=true');

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select c.id, 'Google Careers', 'official_careers',
  'https://deepmind.google/careers/', 720, 1,
  'Discover and retain linked official Google Careers requisitions.'
from public.companies c
where c.slug = 'google-deepmind'
  and not exists (select 1 from public.source_registry s where s.endpoint = 'https://deepmind.google/careers/');

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select null, 'LinkedIn alert email', 'linkedin_email',
  'job-alert email (optional)', 10080, 3,
  'Weekly discovery/reconciliation only; verify against official source.'
where not exists (select 1 from public.source_registry s where s.source_name = 'LinkedIn alert email');

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select null, 'Common Crawl backfill', 'archive',
  'https://index.commoncrawl.org/collinfo.json', null, 4,
  'One-off/quarterly historical URL discovery; incomplete coverage.'
where not exists (select 1 from public.source_registry s where s.source_name = 'Common Crawl backfill');

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select c.id, 'Internet Archive backfill', 'archive',
  'https://web.archive.org/cdx/search/cdx?url=boards-api.greenhouse.io%2Fv1%2Fboards%2Fanthropic%2Fjobs%3Fcontent%3Dtrue', null, 2,
  'Archived official Anthropic Greenhouse JSON; high-confidence but incomplete historical coverage.'
from public.companies c
where c.slug = 'anthropic'
  and not exists (
    select 1 from public.source_registry s
    where s.company_id = c.id and s.source_name = 'Internet Archive backfill'
  );

insert into public.source_registry
  (company_id, source_name, source_kind, endpoint, cadence_minutes, authority_rank, notes)
select c.id, 'Internet Archive backfill', 'archive',
  'https://web.archive.org/cdx/search/cdx?url=api.ashbyhq.com%2Fposting-api%2Fjob-board%2Fopenai%3FincludeCompensation%3Dtrue', null, 2,
  'Archived official OpenAI Ashby JSON; high-confidence but incomplete historical coverage.'
from public.companies c
where c.slug = 'openai'
  and not exists (
    select 1 from public.source_registry s
    where s.company_id = c.id and s.source_name = 'Internet Archive backfill'
  );
