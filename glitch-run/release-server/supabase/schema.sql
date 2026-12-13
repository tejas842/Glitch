-- GLITCH RUNTIME — Supabase PostgreSQL Schema for Remote Release Management
-- Supports multi-game registration, stable/beta channels, Ed25519 signed manifests,
-- file integrity tracking, rollback authorization, download stats, and diagnostics.

create table if not exists public.games (
  id text primary key,
  name text not null,
  description text default '',
  active_public_key_spki text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.releases (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references public.games(id) on delete cascade,
  version text not null,
  release_channel text not null check (release_channel in ('stable', 'beta')),
  minimum_runtime_version text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'deprecated', 'revoked')),
  allow_rollback boolean not null default false,
  release_notes text default '',
  manifest_json jsonb not null,
  signature text not null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (game_id, version)
);

create table if not exists public.release_files (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.releases(id) on delete cascade,
  relative_path text not null,
  sha256 text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  storage_object_path text not null,
  is_optional boolean not null default false,
  unique (release_id, relative_path)
);

create table if not exists public.download_events (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references public.games(id) on delete cascade,
  version text not null,
  release_channel text not null,
  runtime_version text not null,
  platform text not null,
  downloaded_files_count int not null default 0,
  downloaded_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.update_diagnostics (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references public.games(id) on delete cascade,
  from_version text,
  target_version text,
  phase text not null,
  outcome text not null check (outcome in ('ACTIVATED', 'FAILED', 'ROLLED_BACK', 'INVALID_SIGNATURE')),
  error_message text,
  runtime_version text not null,
  platform text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_releases_lookup
  on public.releases (game_id, release_channel, status, published_at desc);

-- Row-Level Security: Public read for published releases only; writes restricted to service_role
alter table public.games enable row level security;
alter table public.releases enable row level security;
alter table public.release_files enable row level security;
alter table public.download_events enable row level security;
alter table public.update_diagnostics enable row level security;

create policy "Public read games" on public.games
  for select using (true);

create policy "Public read published releases" on public.releases
  for select using (status = 'published');

create policy "Public read published release files" on public.release_files
  for select using (
    exists (
      select 1 from public.releases r
      where r.id = release_files.release_id and r.status = 'published'
    )
  );

create policy "Anon insert update diagnostics" on public.update_diagnostics
  for insert with check (true);
