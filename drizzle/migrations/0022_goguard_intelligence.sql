-- GoGuard Intelligence (Guard, powered by FlowX).
--
-- School-exclusive AI support: conversations, messages, knowledge articles,
-- support tickets, measured usage and a concurrency-safe spending budget.
--
-- Every row is scoped to an organisation. The browser never writes these tables:
-- the streaming endpoint and the server functions use the service role, and the
-- policies below only allow a signed-in administrator to read their own chat.

-- ---------------------------------------------------------------- settings --
create table if not exists public.intelligence_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  provider text not null default 'gemini',
  model text not null default 'gemini-3.8-flash',
  monthly_budget_gbp numeric(8, 2) not null default 5.00,
  usd_per_gbp numeric(6, 3) not null default 1.35,
  per_school_daily_messages integer not null default 200,
  per_user_hourly_messages integer not null default 30,
  max_output_tokens integer not null default 700,
  retention_days integer not null default 90,
  operational_tools boolean not null default false,
  support_email text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

insert into public.intelligence_settings (id) values (true)
on conflict (id) do nothing;

alter table public.intelligence_settings enable row level security;

-- ------------------------------------------------------------ school access --
create table if not exists public.intelligence_school_access (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  enabled boolean not null default true,
  daily_message_limit integer,
  note text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.intelligence_school_access enable row level security;

-- ------------------------------------------------------------- conversations --
create table if not exists public.intelligence_conversations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New conversation',
  summary text,
  message_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create index if not exists intelligence_conversations_user_idx
  on public.intelligence_conversations (user_id, last_message_at desc);
create index if not exists intelligence_conversations_org_idx
  on public.intelligence_conversations (org_id, last_message_at desc);

alter table public.intelligence_conversations enable row level security;

drop policy if exists "read own intelligence conversations" on public.intelligence_conversations;
create policy "read own intelligence conversations"
  on public.intelligence_conversations
  for select to authenticated
  using (
    user_id = auth.uid()
    and org_id = public.get_user_org_id(auth.uid())
  );

-- ----------------------------------------------------------------- messages --
create table if not exists public.intelligence_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.intelligence_conversations (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  page_context text,
  client_message_id text,
  prompt_tokens integer,
  completion_tokens integer,
  latency_ms integer,
  model text,
  created_at timestamptz not null default now()
);

create index if not exists intelligence_messages_conversation_idx
  on public.intelligence_messages (conversation_id, created_at);
create index if not exists intelligence_messages_user_time_idx
  on public.intelligence_messages (user_id, role, created_at desc);
create index if not exists intelligence_messages_org_time_idx
  on public.intelligence_messages (org_id, role, created_at desc);
create unique index if not exists intelligence_messages_client_idx
  on public.intelligence_messages (conversation_id, client_message_id)
  where client_message_id is not null;

alter table public.intelligence_messages enable row level security;

drop policy if exists "read own intelligence messages" on public.intelligence_messages;
create policy "read own intelligence messages"
  on public.intelligence_messages
  for select to authenticated
  using (
    user_id = auth.uid()
    and org_id = public.get_user_org_id(auth.uid())
  );

-- ---------------------------------------------------------------- knowledge --
create table if not exists public.intelligence_knowledge (
  id uuid primary key default gen_random_uuid(),
  -- null org_id means the article is GoGuard-wide and available to every school.
  org_id uuid references public.organizations (id) on delete cascade,
  title text not null,
  category text not null default 'General',
  content text not null,
  keywords text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  source text,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists intelligence_knowledge_status_idx
  on public.intelligence_knowledge (status, category);
create index if not exists intelligence_knowledge_org_idx
  on public.intelligence_knowledge (org_id, status);

alter table public.intelligence_knowledge enable row level security;

drop policy if exists "read published intelligence knowledge" on public.intelligence_knowledge;
create policy "read published intelligence knowledge"
  on public.intelligence_knowledge
  for select to authenticated
  using (
    status = 'published'
    and (org_id is null or org_id = public.get_user_org_id(auth.uid()))
  );

-- ------------------------------------------------------------- unanswered --
create table if not exists public.intelligence_questions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid references public.intelligence_conversations (id) on delete set null,
  question text not null,
  status text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null
);

create index if not exists intelligence_questions_status_idx
  on public.intelligence_questions (status, created_at desc);

alter table public.intelligence_questions enable row level security;

-- ---------------------------------------------------------------- feedback --
create table if not exists public.intelligence_feedback (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.intelligence_conversations (id) on delete cascade,
  message_id uuid references public.intelligence_messages (id) on delete cascade,
  rating smallint not null check (rating in (-1, 1)),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists intelligence_feedback_time_idx
  on public.intelligence_feedback (created_at desc);

alter table public.intelligence_feedback enable row level security;

-- ----------------------------------------------------------------- tickets --
create table if not exists public.intelligence_tickets (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  org_id uuid not null references public.organizations (id) on delete cascade,
  branch_id uuid references public.branches (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  contact_email text not null,
  category text not null default 'General',
  summary text not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'acknowledged', 'closed')),
  emailed_at timestamptz,
  email_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists intelligence_tickets_status_idx
  on public.intelligence_tickets (status, created_at desc);
create index if not exists intelligence_tickets_org_idx
  on public.intelligence_tickets (org_id, created_at desc);

alter table public.intelligence_tickets enable row level security;

-- ------------------------------------------------------------------- usage --
create table if not exists public.intelligence_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  day date not null default current_date,
  requests integer not null default 0,
  prompt_tokens bigint not null default 0,
  completion_tokens bigint not null default 0,
  cost_micros bigint not null default 0,
  unique (org_id, user_id, day)
);

create index if not exists intelligence_usage_day_idx
  on public.intelligence_usage (day, org_id);

alter table public.intelligence_usage enable row level security;

-- --------------------------------------------------------------- budget ----
-- Stored in micro-USD so integer maths keeps concurrent reservations exact.
create table if not exists public.intelligence_budget (
  month date primary key,
  limit_micros bigint not null default 0,
  spent_micros bigint not null default 0,
  reserved_micros bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.intelligence_budget enable row level security;

-- ----------------------------------------------------------------- events --
create table if not exists public.intelligence_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations (id) on delete set null,
  level text not null default 'error' check (level in ('info', 'warn', 'error')),
  code text not null,
  message text,
  created_at timestamptz not null default now()
);

create index if not exists intelligence_events_time_idx
  on public.intelligence_events (created_at desc);

alter table public.intelligence_events enable row level security;

-- --------------------------------------------------------------- functions --
create or replace function public.intelligence_reserve_budget(
  _limit_micros bigint,
  _estimate_micros bigint
)
returns table (allowed boolean, remaining_micros bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now())::date;
  v_used bigint;
  v_estimate bigint := greatest(coalesce(_estimate_micros, 0), 0);
  v_limit bigint := greatest(coalesce(_limit_micros, 0), 0);
begin
  insert into public.intelligence_budget (month, limit_micros)
  values (v_month, v_limit)
  on conflict (month) do update
    set limit_micros = excluded.limit_micros,
        updated_at = now();

  select spent_micros + reserved_micros into v_used
  from public.intelligence_budget
  where month = v_month
  for update;

  if v_used + v_estimate > v_limit then
    return query select false, greatest(v_limit - v_used, 0);
    return;
  end if;

  update public.intelligence_budget
  set reserved_micros = reserved_micros + v_estimate,
      updated_at = now()
  where month = v_month;

  return query select true, greatest(v_limit - v_used - v_estimate, 0);
end;
$$;

create or replace function public.intelligence_settle_budget(
  _reserved_micros bigint,
  _actual_micros bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now())::date;
begin
  update public.intelligence_budget
  set reserved_micros = greatest(reserved_micros - greatest(coalesce(_reserved_micros, 0), 0), 0),
      spent_micros = spent_micros + greatest(coalesce(_actual_micros, 0), 0),
      updated_at = now()
  where month = v_month;
end;
$$;

create or replace function public.intelligence_record_usage(
  _org_id uuid,
  _user_id uuid,
  _prompt_tokens integer,
  _completion_tokens integer,
  _cost_micros bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.intelligence_usage (org_id, user_id, day, requests, prompt_tokens, completion_tokens, cost_micros)
  values (
    _org_id,
    _user_id,
    current_date,
    1,
    greatest(coalesce(_prompt_tokens, 0), 0),
    greatest(coalesce(_completion_tokens, 0), 0),
    greatest(coalesce(_cost_micros, 0), 0)
  )
  on conflict (org_id, user_id, day) do update
    set requests = public.intelligence_usage.requests + 1,
        prompt_tokens = public.intelligence_usage.prompt_tokens + greatest(coalesce(_prompt_tokens, 0), 0),
        completion_tokens = public.intelligence_usage.completion_tokens + greatest(coalesce(_completion_tokens, 0), 0),
        cost_micros = public.intelligence_usage.cost_micros + greatest(coalesce(_cost_micros, 0), 0);
end;
$$;

revoke all on function public.intelligence_reserve_budget(bigint, bigint) from public, anon, authenticated;
revoke all on function public.intelligence_settle_budget(bigint, bigint) from public, anon, authenticated;
revoke all on function public.intelligence_record_usage(uuid, uuid, integer, integer, bigint) from public, anon, authenticated;
grant execute on function public.intelligence_reserve_budget(bigint, bigint) to service_role;
grant execute on function public.intelligence_settle_budget(bigint, bigint) to service_role;
grant execute on function public.intelligence_record_usage(uuid, uuid, integer, integer, bigint) to service_role;

-- Grants: service_role needs table/function privileges even though it bypasses RLS.
GRANT ALL ON public.intelligence_settings TO service_role;
GRANT ALL ON public.intelligence_school_access TO service_role;
GRANT ALL ON public.intelligence_conversations TO service_role;
GRANT ALL ON public.intelligence_messages TO service_role;
GRANT ALL ON public.intelligence_knowledge TO service_role;
GRANT ALL ON public.intelligence_questions TO service_role;
GRANT ALL ON public.intelligence_feedback TO service_role;
GRANT ALL ON public.intelligence_tickets TO service_role;
GRANT ALL ON public.intelligence_usage TO service_role;
GRANT ALL ON public.intelligence_budget TO service_role;
GRANT ALL ON public.intelligence_events TO service_role;

-- Reload PostgREST schema cache so new tables/functions are visible.
NOTIFY pgrst, 'reload schema';
