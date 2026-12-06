begin;

create table public.recurring_rules (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  rule jsonb not null check (jsonb_typeof(rule) = 'object' and (rule->>'id') is not distinct from id),
  primary key (user_id, id)
);

alter table public.recurring_rules enable row level security;
grant select, insert, update, delete on public.recurring_rules to authenticated;

create policy recurring_rules_own on public.recurring_rules
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
