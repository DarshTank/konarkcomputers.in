-- ============================================================================
-- Konark Computers: initial schema (migration from Firestore)
--
-- Shape: each table stores the record exactly as the application uses it in a
-- `doc` jsonb column, so the TypeScript types and the Firestore export map onto
-- it without translation. Columns the app filters, sorts or looks up by are
-- GENERATED from `doc`, so they are indexed yet can never disagree with it.
--
-- Security: every table has row-level security enabled and NO policies, and
-- the anon/authenticated roles get no privileges. All access goes through the
-- server with the secret key. Quotes hold customer names, phones, emails and
-- GSTINs; nothing here is readable with the publishable key shipped to browsers.
-- ============================================================================

-- ---------------------------------------------------------------- catalog ---

create table public.categories (
  id          text primary key,
  doc         jsonb not null,
  sort_order  integer generated always as ((doc->>'sortOrder')::integer) stored,
  is_active   boolean generated always as (coalesce((doc->>'isActive')::boolean, false)) stored,
  updated_at  timestamptz not null default now()
);
create index categories_sort_idx on public.categories (sort_order);

create table public.brands (
  id          text primary key,
  doc         jsonb not null,
  is_active   boolean generated always as (coalesce((doc->>'isActive')::boolean, false)) stored,
  updated_at  timestamptz not null default now()
);

create table public.attribute_definitions (
  id             text primary key,
  doc            jsonb not null,
  category_id    text generated always as (doc->>'categoryId') stored,
  display_order  integer generated always as ((doc->>'displayOrder')::integer) stored,
  updated_at     timestamptz not null default now()
);
create index attribute_definitions_order_idx on public.attribute_definitions (display_order);

create table public.compatibility_rules (
  id          text primary key,
  doc         jsonb not null,
  is_active   boolean generated always as (coalesce((doc->>'isActive')::boolean, false)) stored,
  updated_at  timestamptz not null default now()
);

create table public.services (
  id          text primary key,
  doc         jsonb not null,
  is_active   boolean generated always as (coalesce((doc->>'isActive')::boolean, false)) stored,
  updated_at  timestamptz not null default now()
);

create table public.products (
  id           text primary key,
  doc          jsonb not null,
  category_id  text generated always as (doc->>'categoryId') stored,
  brand_id     text generated always as (doc->>'brandId') stored,
  sku          text generated always as (doc->>'sku') stored,
  is_active    boolean generated always as (coalesce((doc->>'isActive')::boolean, false)) stored,
  updated_at   timestamptz not null default now()
);
-- The product cache loads one category at a time.
create index products_category_idx on public.products (category_id);
create index products_sku_idx on public.products (sku);

create table public.build_profiles (
  id          text primary key,
  doc         jsonb not null,
  is_active   boolean generated always as (coalesce((doc->>'isActive')::boolean, false)) stored,
  updated_at  timestamptz not null default now()
);

-- Singleton documents: 'quote', 'company', 'tax', build config, ...
create table public.settings (
  id          text primary key,
  doc         jsonb not null,
  updated_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------- quotes ---

create table public.quotes (
  id            text primary key,
  doc           jsonb not null,
  quote_number  text generated always as (doc->>'quoteNumber') stored,
  public_token  text generated always as (doc->>'publicToken') stored,
  status        text generated always as (doc->>'status') stored,
  created_at    timestamptz generated always as
                  (to_timestamp((doc->'createdAt'->>'seconds')::double precision)) stored,
  updated_at    timestamptz not null default now()
);
-- Uniqueness enforced by the database, not by application logic.
create unique index quotes_quote_number_key on public.quotes (quote_number);
create unique index quotes_public_token_key on public.quotes (public_token);
create index quotes_created_idx on public.quotes (created_at desc);

create table public.quote_counters (
  year         integer primary key,
  last_number  integer not null
);

-- Next quote number for a year, e.g. 'KQ-2026-0007'. A single atomic statement:
-- concurrent submissions queue on the row lock, so no two quotes can ever get
-- the same number (the Firestore version needed a transaction plus a random
-- fallback that could collide).
create function public.next_quote_number(p_year integer)
returns text
language sql
as $$
  insert into public.quote_counters as c (year, last_number)
  values (p_year, 1)
  on conflict (year) do update set last_number = c.last_number + 1
  returning 'KQ-' || p_year || '-' || lpad(last_number::text, 4, '0');
$$;

-- ------------------------------------------------------------ operations ---

create table public.admin_audit (
  id          bigint generated always as identity primary key,
  doc         jsonb not null,
  created_at  timestamptz not null default now()
);
create index admin_audit_created_idx on public.admin_audit (created_at desc);

create table public.rate_limits (
  key         text primary key,
  count       integer not null,
  reset_at    bigint not null,           -- epoch milliseconds
  updated_at  timestamptz not null default now()
);

-- Fixed-window rate limit, atomic per key. Returns whether this hit is allowed.
create function public.check_rate_limit(p_key text, p_limit integer, p_window_ms bigint)
returns table (allowed boolean, remaining integer, reset_at bigint)
language plpgsql
as $$
declare
  now_ms  bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  row_    public.rate_limits%rowtype;
begin
  insert into public.rate_limits as r (key, count, reset_at)
  values (p_key, 0, now_ms + p_window_ms)
  on conflict (key) do nothing;

  select * into row_ from public.rate_limits r where r.key = p_key for update;

  if now_ms >= row_.reset_at then
    update public.rate_limits r
       set count = 1, reset_at = now_ms + p_window_ms, updated_at = now()
     where r.key = p_key;
    return query select true, greatest(p_limit - 1, 0), now_ms + p_window_ms;
  elsif row_.count >= p_limit then
    return query select false, 0, row_.reset_at;
  else
    update public.rate_limits r
       set count = row_.count + 1, updated_at = now()
     where r.key = p_key;
    return query select true, greatest(p_limit - row_.count - 1, 0), row_.reset_at;
  end if;
end;
$$;

-- Written once a day by the Vercel cron so the free project never counts as
-- idle (Supabase pauses free projects after a week of no database activity).
create table public.keepalive (
  id         smallint primary key default 1 check (id = 1),
  pinged_at  timestamptz not null default now()
);
insert into public.keepalive (id) values (1);

-- --------------------------------------------------------------- security ---

do $$
declare t text;
begin
  foreach t in array array[
    'categories','brands','attribute_definitions','compatibility_rules',
    'services','products','build_profiles','settings','quotes',
    'quote_counters','admin_audit','rate_limits','keepalive'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Functions in the public schema are callable over the REST API by default.
-- Only the server may call these.
revoke all on function public.next_quote_number(integer) from public, anon, authenticated;
revoke all on function public.check_rate_limit(text, integer, bigint) from public, anon, authenticated;
grant execute on function public.next_quote_number(integer) to service_role;
grant execute on function public.check_rate_limit(text, integer, bigint) to service_role;
