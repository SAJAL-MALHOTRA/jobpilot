-- JobPilot PostgreSQL + pgvector initial schema
-- Covers companies, open/closed jobs with 1536-dim embeddings, candidate profiles,
-- saved jobs tracker, anonymized public Reality Check snapshots, email digest subscriptions,
-- and founder-verified startup claims.

create extension if not exists pgcrypto;
create extension if not exists vector;

-- Shared updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. companies
-- ---------------------------------------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  website_url text not null default '',
  website_domain text not null default '',
  ats_provider text check (ats_provider in ('greenhouse', 'lever', 'ashby', 'hn', 'custom')),
  ats_slug text,
  yc_backed boolean not null default false,
  hq_location text not null default '',
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_companies_website_domain
  on public.companies (website_domain)
  where website_domain <> '';

create index if not exists idx_companies_ats
  on public.companies (ats_provider, ats_slug)
  where ats_slug is not null;

drop trigger if exists trg_companies_updated_at on public.companies;
create trigger trg_companies_updated_at
  before update on public.companies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. jobs
-- ---------------------------------------------------------------------------
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  external_id text not null,
  company_name text not null,
  title text not null,
  location text not null default '',
  salary text not null default '',
  salary_min_usd int,
  salary_max_usd int,
  remote boolean not null default false,
  india_on_site boolean not null default false,
  india_friendly boolean not null default false,
  yc_backed boolean not null default false,
  contact_email text not null default '',
  link text not null default '',
  source_url text not null default '',
  source text not null default '',
  source_type text not null default 'ats' check (source_type in ('hn', 'ats', 'founder')),
  posted_at timestamptz not null default now(),
  closed_at timestamptz,
  skills text[] not null default '{}',
  required_skills text[] not null default '{}',
  nice_to_have_skills text[] not null default '{}',
  min_yoe int,
  max_yoe int,
  description text not null default '',
  embedding vector(1536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_jobs_yoe_range check (
    min_yoe is null or max_yoe is null or min_yoe <= max_yoe
  ),
  constraint chk_jobs_salary_range check (
    salary_min_usd is null or salary_max_usd is null or salary_min_usd <= salary_max_usd
  )
);

create unique index if not exists uq_jobs_company_external_id
  on public.jobs (company_id, external_id);

create index if not exists idx_jobs_external_id
  on public.jobs (external_id);

create index if not exists idx_jobs_open_posted_at
  on public.jobs (posted_at desc)
  where closed_at is null;

create index if not exists idx_jobs_open_source_type
  on public.jobs (source_type, posted_at desc)
  where closed_at is null;

create index if not exists idx_jobs_open_region_flags
  on public.jobs (india_on_site, india_friendly, remote)
  where closed_at is null;

create index if not exists idx_jobs_skills_gin
  on public.jobs using gin (skills);

create index if not exists idx_jobs_required_skills_gin
  on public.jobs using gin (required_skills);

create index if not exists idx_jobs_embedding_hnsw
  on public.jobs using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

drop trigger if exists trg_jobs_updated_at on public.jobs;
create trigger trg_jobs_updated_at
  before update on public.jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. candidate_profiles
-- ---------------------------------------------------------------------------
create table if not exists public.candidate_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null default '',
  skills text[] not null default '{}',
  roles text[] not null default '{}',
  locations text[] not null default '{}',
  years_of_experience int,
  github_url text,
  resume_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_candidate_profiles_updated_at on public.candidate_profiles;
create trigger trg_candidate_profiles_updated_at
  before update on public.candidate_profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. saved_jobs
-- ---------------------------------------------------------------------------
create table if not exists public.saved_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id text not null,
  job_uuid uuid references public.jobs(id) on delete set null,
  status text not null default 'saved' check (status in ('saved', 'pitched', 'interviewing', 'passed')),
  notes text not null default '',
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_saved_jobs_user_job unique (user_id, job_id)
);

create index if not exists idx_saved_jobs_user_status
  on public.saved_jobs (user_id, status, saved_at desc);

drop trigger if exists trg_saved_jobs_updated_at on public.saved_jobs;
create trigger trg_saved_jobs_updated_at
  before update on public.saved_jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. reality_checks (anonymized public share snapshots — zero PII)
-- ---------------------------------------------------------------------------
create table if not exists public.reality_checks (
  id uuid primary key default gen_random_uuid(),
  short_slug text not null unique,
  edition_number text not null default '',
  role text not null default '',
  verdict_headline text not null,
  verdict_subline text not null default '',
  share_one_liner text not null default '',
  strong_fit_count int not null default 0,
  good_fit_count int not null default 0,
  total_jobs_scanned int not null default 0,
  top_missing_skills jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_reality_checks_created_at
  on public.reality_checks (created_at desc);

-- ---------------------------------------------------------------------------
-- 6. digest_subscriptions
-- ---------------------------------------------------------------------------
create table if not exists public.digest_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  email text not null unique,
  skills text[] not null default '{}',
  roles text[] not null default '{}',
  region text not null default 'all' check (region in ('all', 'india', 'india_global', 'remote')),
  frequency text not null default 'daily' check (frequency in ('daily', 'twice_weekly')),
  active boolean not null default true,
  last_sent_at timestamptz,
  unsubscribe_token text not null default encode(gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_digest_subscriptions_active_freq
  on public.digest_subscriptions (active, frequency)
  where active = true;

drop trigger if exists trg_digest_subscriptions_updated_at on public.digest_subscriptions;
create trigger trg_digest_subscriptions_updated_at
  before update on public.digest_subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. startup_claims
-- ---------------------------------------------------------------------------
create table if not exists public.startup_claims (
  id uuid primary key default gen_random_uuid(),
  company_name text not null,
  website_url text not null,
  website_domain text not null,
  founder_name text not null default '',
  founder_email text not null,
  ats_provider text not null default 'none' check (ats_provider in ('greenhouse', 'lever', 'ashby', 'none')),
  ats_slug text,
  role_title text,
  role_location text,
  role_salary text,
  role_url text,
  status text not null default 'pending_verification' check (
    status in ('pending_verification', 'verified', 'rejected')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_startup_claims_domain_status
  on public.startup_claims (website_domain, status);

drop trigger if exists trg_startup_claims_updated_at on public.startup_claims;
create trigger trg_startup_claims_updated_at
  before update on public.startup_claims
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row-Level Security (RLS)
-- ---------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.jobs enable row level security;
alter table public.candidate_profiles enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.reality_checks enable row level security;
alter table public.digest_subscriptions enable row level security;
alter table public.startup_claims enable row level security;

-- Public read access for companies, open jobs, and anonymized reality checks
drop policy if exists "Public can read companies" on public.companies;
create policy "Public can read companies"
  on public.companies
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Public can read open jobs" on public.jobs;
create policy "Public can read open jobs"
  on public.jobs
  for select
  to anon, authenticated
  using (closed_at is null);

drop policy if exists "Public can read anonymized reality checks" on public.reality_checks;
create policy "Public can read anonymized reality checks"
  on public.reality_checks
  for select
  to anon, authenticated
  using (true);

-- Strict owner-only access for candidate_profiles
drop policy if exists "Users can read own candidate profile" on public.candidate_profiles;
create policy "Users can read own candidate profile"
  on public.candidate_profiles
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own candidate profile" on public.candidate_profiles;
create policy "Users can insert own candidate profile"
  on public.candidate_profiles
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own candidate profile" on public.candidate_profiles;
create policy "Users can update own candidate profile"
  on public.candidate_profiles
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own candidate profile" on public.candidate_profiles;
create policy "Users can delete own candidate profile"
  on public.candidate_profiles
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Strict owner-only access for saved_jobs
drop policy if exists "Users can read own saved jobs" on public.saved_jobs;
create policy "Users can read own saved jobs"
  on public.saved_jobs
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own saved jobs" on public.saved_jobs;
create policy "Users can insert own saved jobs"
  on public.saved_jobs
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own saved jobs" on public.saved_jobs;
create policy "Users can update own saved jobs"
  on public.saved_jobs
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own saved jobs" on public.saved_jobs;
create policy "Users can delete own saved jobs"
  on public.saved_jobs
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Authenticated users can read/manage only their own digest subscription;
-- anonymous signups and cron dispatch execute via service role on serverless routes.
drop policy if exists "Users can read own digest subscription" on public.digest_subscriptions;
create policy "Users can read own digest subscription"
  on public.digest_subscriptions
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can update own digest subscription" on public.digest_subscriptions;
create policy "Users can update own digest subscription"
  on public.digest_subscriptions
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- startup_claims contains founder email addresses; managed exclusively via service role API routes.
