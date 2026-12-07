create table public.portalis_skills (
  sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  archive text not null check (length(archive) between 1 and 2796204)
);

alter table public.portalis_skills enable row level security;
revoke all on public.portalis_skills from public, anon, authenticated, service_role;
grant select on public.portalis_skills to service_role;
