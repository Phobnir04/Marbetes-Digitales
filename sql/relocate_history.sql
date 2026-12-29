-- ============================================================================
-- Historial de reubicaciones e intercambios entre localizadores (Supabase)
-- Marbete Digital Picking — lee public.warehouse_activity_events
--
-- Cómo usarlo:
--   1. Abre Supabase -> SQL Editor -> New query
--   2. Pega todo este archivo y presiona Run
--   3. Listo: la pestaña Historial -> Reubicaciones mostrará todos los cambios
--      e intercambios pasados y futuros entre localizadores.
-- ============================================================================

-- Helper privado para validar el token con warehouse_sessions_verify (autocontenido).
create or replace function public._warehouse_relocate_history_require_user(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_raw jsonb;
  v_user jsonb;
  v_role text;
  v_active boolean;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Sesión no iniciada o expirada.' using errcode = '42501';
  end if;

  select to_jsonb(r)
  into v_raw
  from public.warehouse_sessions_verify(p_token) as r
  limit 1;

  if v_raw is null then
    raise exception 'Tu sesión expiró o fue cerrada. Inicia sesión de nuevo.' using errcode = '42501';
  end if;

  if v_raw ? 'role' then
    v_user := v_raw;
  elsif jsonb_typeof(v_raw -> 'r') = 'object' then
    v_user := v_raw -> 'r';
  else
    v_user := v_raw;
  end if;

  v_role := lower(coalesce(v_user ->> 'role', ''));
  v_active := coalesce((v_user ->> 'active')::boolean, true);

  if v_role = '' or not v_active then
    raise exception 'Tu sesión no es válida o el usuario está desactivado.' using errcode = '42501';
  end if;

  return v_user;
end;
$$;

revoke all on function public._warehouse_relocate_history_require_user(text) from public, anon, authenticated;

-- Listar reubicaciones e intercambios (roles con acceso a Historial)
create or replace function public.warehouse_relocate_events_list(
  p_token text,
  p_limit integer default 200
)
returns table (
  id text,
  event_type text,
  rack text,
  ubicacion text,
  sku text,
  responsable_fijo text,
  actor_uid text,
  actor_name text,
  summary text,
  affected_count integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_role text;
  v_limit integer;
begin
  v_user := public._warehouse_relocate_history_require_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));

  if v_role not in ('admin', 'gerente', 'supervisor', 'mesa_control_1', 'mesa_control_2') then
    raise exception 'Solo los usuarios especiales pueden consultar el historial de reubicaciones.' using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 200), 1), 500);

  return query
  select
    e.id::text,
    coalesce(e.event_type, 'relocate')::text,
    coalesce(e.rack, '')::text,
    coalesce(e.ubicacion, '')::text,
    coalesce(e.sku, '')::text,
    coalesce(e.responsable_fijo, '')::text,
    coalesce(e.actor_uid::text, '')::text,
    coalesce(e.actor_name, '')::text,
    coalesce(
      nullif(btrim(to_jsonb(e) ->> 'summary'), ''),
      nullif(btrim(to_jsonb(e) ->> 'summary_text'), ''),
      ''
    )::text as summary,
    greatest(coalesce(e.affected_count, 1), 1)::integer,
    coalesce(e.created_at, now())::timestamptz
  from public.warehouse_activity_events e
  where e.event_type in ('relocate', 'relocate_alert')
  order by e.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.warehouse_relocate_events_list(text, integer) from public;
grant execute on function public.warehouse_relocate_events_list(text, integer) to anon, authenticated;

notify pgrst, 'reload schema';
