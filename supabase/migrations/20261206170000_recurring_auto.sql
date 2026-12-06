begin;

alter table public.recurring_rules
  add column auto_register boolean not null default false;

commit;
