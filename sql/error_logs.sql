-- ============================================================================
-- Registro centralizado de errores para el Administrador (Supabase)
-- Marbete Digital Picking — guarda errores con código corto (ERR-XXXX)
-- sin depender de estar junto al picker que tuvo el incidente.
--
-- Cómo usarlo:
--   1. Abre Supabase -> SQL Editor -> New query
--   2. Pega todo este archivo y presiona Run
--   3. Listo: el administrador podrá revisar, filtrar y marcar resueltos
--      los errores desde Cuenta y equipo -> Errores reportados.
-- ============================================================================

create table if not exists public.warehouse_error_logs (
  id uuid primary key default gen_random_uuid(),
  error_code text not null,
  pg_code text not null default '',
  source text not null default 'rpc',
  rpc_name text not null default '',
  locator_ref text not null default '',
  user_message text not null default '',
  technical_message text not null default '',
  context_json jsonb not null default '{}'::jsonb,
  actor_uid text not null default '',
  actor_username text not null default '',
  actor_name text not null default '',
  actor_role text not null default '',
  runtime_env text not null default 'browser',
  app_version text not null default 'v1.9',
  status text not null default 'pending',
  resolved_at timestamptz null,
  resolved_by text not null default '',
  created_at timestamptz not null default now(),
  constraint warehouse_error_logs_status_check check (status in ('pending', 'resolved')),
  constraint warehouse_error_logs_source_check check (source in ('rpc', 'ui', 'window', 'action')),
  constraint warehouse_error_logs_code_len check (char_length(error_code) between 3 and 24)
);

create index if not exists warehouse_error_logs_status_created_idx
  on public.warehouse_error_logs (status, created_at desc);

create index if not exists warehouse_error_logs_error_code_idx
  on public.warehouse_error_logs (error_code);

alter table public.warehouse_error_logs enable row level security;
revoke all on table public.warehouse_error_logs from public, anon, authenticated;

-- Helper autocontenido para verificar sesión usando warehouse_sessions_verify.
create or replace function public._warehouse_error_logs_verify_user(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_raw jsonb;
  v_user jsonb;
begin
  if p_token is null or btrim(p_token) = '' then
    return null;
  end if;

  select to_jsonb(r)
  into v_raw
  from public.warehouse_sessions_verify(p_token) as r
  limit 1;

  if v_raw is null then
    return null;
  end if;

  if v_raw ? 'role' then
    v_user := v_raw;
  elsif jsonb_typeof(v_raw -> 'r') = 'object' then
    v_user := v_raw -> 'r';
  else
    v_user := v_raw;
  end if;

  if coalesce((v_user ->> 'active')::boolean, true) = false then
    return null;
  end if;

  return v_user;
end;
$$;

revoke all on function public._warehouse_error_logs_verify_user(text) from public, anon, authenticated;

-- 1. Registrar un error (toma identidad real desde p_token si hay sesión activa).
create or replace function public.warehouse_error_logs_create(
  p_token text default null,
  p_error_code text default 'ERR-0000',
  p_pg_code text default '',
  p_source text default 'rpc',
  p_rpc_name text default '',
  p_locator_ref text default '',
  p_user_message text default '',
  p_technical_message text default '',
  p_context jsonb default '{}'::jsonb,
  p_runtime_env text default 'browser',
  p_app_version text default 'v1.9'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_code text;
  v_source text;
  v_env text;
  v_ctx jsonb;
  v_id uuid;
begin
  v_user := public._warehouse_error_logs_verify_user(p_token);

  v_code := upper(left(regexp_replace(coalesce(btrim(p_error_code), 'ERR-0000'), '[^A-Z0-9\-]', '', 'g'), 24));
  if char_length(v_code) < 3 then
    v_code := 'ERR-0000';
  end if;

  v_source := lower(btrim(coalesce(p_source, 'rpc')));
  if v_source not in ('rpc', 'ui', 'window', 'action') then
    v_source := 'rpc';
  end if;

  v_env := lower(btrim(coalesce(p_runtime_env, 'browser')));
  if v_env not in ('apk', 'browser') then
    v_env := 'browser';
  end if;

  v_ctx := case
    when p_context is not null and jsonb_typeof(p_context) = 'object' and pg_column_size(p_context) <= 4096 then p_context
    else '{}'::jsonb
  end;

  insert into public.warehouse_error_logs (
    error_code,
    pg_code,
    source,
    rpc_name,
    locator_ref,
    user_message,
    technical_message,
    context_json,
    actor_uid,
    actor_username,
    actor_name,
    actor_role,
    runtime_env,
    app_version,
    status
  )
  values (
    v_code,
    left(btrim(coalesce(p_pg_code, '')), 40),
    v_source,
    left(btrim(coalesce(p_rpc_name, '')), 80),
    left(btrim(coalesce(p_locator_ref, '')), 64),
    left(btrim(coalesce(p_user_message, '')), 300),
    left(btrim(coalesce(p_technical_message, '')), 1200),
    v_ctx,
    left(coalesce(v_user ->> 'uid', v_user ->> 'id', ''), 80),
    left(coalesce(v_user ->> 'username', ''), 60),
    left(coalesce(v_user ->> 'displayName', v_user ->> 'display_name', v_user ->> 'username', 'Sin sesión'), 80),
    left(lower(coalesce(v_user ->> 'role', '')), 40),
    v_env,
    left(btrim(coalesce(p_app_version, 'v1.9')), 24),
    'pending'
  )
  returning id into v_id;

  return jsonb_build_object('id', v_id::text, 'errorCode', v_code);
end;
$$;

-- 2. Listar errores (solo Administrador)
create or replace function public.warehouse_error_logs_list(
  p_token text,
  p_status text default 'all',
  p_limit integer default 100
)
returns table (
  id text,
  error_code text,
  pg_code text,
  source text,
  rpc_name text,
  locator_ref text,
  user_message text,
  technical_message text,
  context_json jsonb,
  actor_uid text,
  actor_username text,
  actor_name text,
  actor_role text,
  runtime_env text,
  app_version text,
  status text,
  resolved_at timestamptz,
  resolved_by text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_role text;
  v_status text;
  v_limit integer;
begin
  v_user := public._warehouse_error_logs_verify_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));

  if v_user is null or v_role <> 'admin' then
    raise exception 'Solo el administrador puede consultar el registro de errores.' using errcode = '42501';
  end if;

  v_status := lower(btrim(coalesce(p_status, 'all')));
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 300);

  return query
  select
    e.id::text,
    e.error_code,
    e.pg_code,
    e.source,
    e.rpc_name,
    e.locator_ref,
    e.user_message,
    e.technical_message,
    e.context_json,
    e.actor_uid,
    e.actor_username,
    e.actor_name,
    e.actor_role,
    e.runtime_env,
    e.app_version,
    e.status,
    e.resolved_at,
    e.resolved_by,
    e.created_at
  from public.warehouse_error_logs e
  where v_status = 'all' or e.status = v_status
  order by e.created_at desc
  limit v_limit;
end;
$$;

-- 3. Marcar error como resuelto o pendiente (solo Administrador)
create or replace function public.warehouse_error_logs_resolve(
  p_token text,
  p_id text,
  p_resolved boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_role text;
  v_actor text;
  v_id uuid;
begin
  v_user := public._warehouse_error_logs_verify_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));

  if v_user is null or v_role <> 'admin' then
    raise exception 'Solo el administrador puede actualizar el estado de errores.' using errcode = '42501';
  end if;

  v_actor := left(coalesce(v_user ->> 'displayName', v_user ->> 'display_name', v_user ->> 'username', 'Admin'), 80);

  begin
    v_id := btrim(p_id)::uuid;
  exception when invalid_text_representation then
    raise exception 'Identificador de error inválido.' using errcode = '22023';
  end;

  update public.warehouse_error_logs
  set status = case when coalesce(p_resolved, true) then 'resolved' else 'pending' end,
      resolved_at = case when coalesce(p_resolved, true) then now() else null end,
      resolved_by = case when coalesce(p_resolved, true) then v_actor else '' end
  where id = v_id;

  return jsonb_build_object('updated', found, 'id', v_id::text);
end;
$$;

-- 4. Limpiar errores ya resueltos (solo Administrador)
create or replace function public.warehouse_error_logs_clear_resolved(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_role text;
  v_deleted integer := 0;
begin
  v_user := public._warehouse_error_logs_verify_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));

  if v_user is null or v_role <> 'admin' then
    raise exception 'Solo el administrador puede limpiar errores resueltos.' using errcode = '42501';
  end if;

  delete from public.warehouse_error_logs where status = 'resolved';
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('deletedCount', v_deleted);
end;
$$;

revoke all on function public.warehouse_error_logs_create(text, text, text, text, text, text, text, text, jsonb, text, text) from public;
revoke all on function public.warehouse_error_logs_list(text, text, integer) from public;
revoke all on function public.warehouse_error_logs_resolve(text, text, boolean) from public;
revoke all on function public.warehouse_error_logs_clear_resolved(text) from public;

grant execute on function public.warehouse_error_logs_create(text, text, text, text, text, text, text, text, jsonb, text, text) to anon, authenticated;
grant execute on function public.warehouse_error_logs_list(text, text, integer) to anon, authenticated;
grant execute on function public.warehouse_error_logs_resolve(text, text, boolean) to anon, authenticated;
grant execute on function public.warehouse_error_logs_clear_resolved(text) to anon, authenticated;

notify pgrst, 'reload schema';
