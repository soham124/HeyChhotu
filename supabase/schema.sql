-- Chotu cloud khata. Run once in Supabase: Dashboard -> SQL Editor -> paste -> Run.
-- The table is locked (RLS on, no policies). The browser can only reach it through two
-- functions, keyed by the shop's secret UUID (shown in Chotu's settings screen).

create table if not exists public.chotu_shops (
  id uuid primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.chotu_shops enable row level security;

create or replace function public.chotu_get(shop uuid)
returns jsonb language sql security definer set search_path = public as $$
  select data from public.chotu_shops where id = shop
$$;

create or replace function public.chotu_put(shop uuid, payload jsonb)
returns timestamptz language sql security definer set search_path = public as $$
  insert into public.chotu_shops (id, data, updated_at) values (shop, payload, now())
  on conflict (id) do update set data = excluded.data, updated_at = now()
  returning updated_at
$$;

revoke all on public.chotu_shops from anon, authenticated;
grant execute on function public.chotu_get(uuid) to anon, authenticated;
grant execute on function public.chotu_put(uuid, jsonb) to anon, authenticated;
