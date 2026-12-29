-- ============================================================================
-- Corrección: alinear columna legacy "summary_text" y columnas esperadas
-- en public.warehouse_activity_events
--
-- Soluciona:
--   null value in column "summary_text" of relation "warehouse_activity_events"
--   violates not-null constraint
-- ============================================================================

alter table public.warehouse_activity_events
  add column if not exists event_type text not null default 'update',
  add column if not exists rack text not null default '',
  add column if not exists ubicacion text not null default '',
  add column if not exists sku text not null default '',
  add column if not exists responsable_fijo text not null default '',
  add column if not exists actor_uid text not null default '',
  add column if not exists actor_name text not null default '',
  add column if not exists summary text not null default '',
  add column if not exists affected_count integer not null default 1,
  add column if not exists created_at timestamptz not null default now();

-- Hacer opcional la columna anterior "summary_text" y copiar sus datos a "summary"
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'warehouse_activity_events'
      and column_name = 'summary_text'
  ) then
    execute 'update public.warehouse_activity_events set summary = coalesce(nullif(btrim(summary), ''''), summary_text, '''') where summary = ''''';
    execute 'alter table public.warehouse_activity_events alter column summary_text set default ''''';
    execute 'alter table public.warehouse_activity_events alter column summary_text drop not null';
  end if;
end;
$$;

notify pgrst, 'reload schema';

-- Verificación: lista si queda alguna otra columna NOT NULL sin default
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'warehouse_activity_events'
  and is_nullable = 'NO'
  and column_default is null
order by ordinal_position;
