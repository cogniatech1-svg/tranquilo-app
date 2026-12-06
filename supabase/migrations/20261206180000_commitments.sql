begin;

create table public.commitments (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('debt', 'check')),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  primary key (user_id, id),
  check ((kind = 'check' and id = 'last-check') or
         (kind = 'debt' and id <> 'last-check' and (data->>'id') is not distinct from id))
);

alter table public.commitments enable row level security;
grant select, insert, update, delete on public.commitments to authenticated;

create policy commitments_own on public.commitments
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
