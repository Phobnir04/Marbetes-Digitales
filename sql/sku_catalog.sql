-- ============================================================================
-- Catálogo centralizado de descripciones por SKU (Supabase)
-- Marbete Digital Picking — solo guarda SKU y Descripción (sin cantidades).
--
-- Cómo usarlo:
--   1. Abre Supabase -> SQL Editor -> New query
--   2. Pega todo este archivo y presiona Run
--   3. Listo: todas las PC y handhelds compartirán la misma plantilla.
-- ============================================================================

create table if not exists public.warehouse_sku_catalog (
  sku text primary key,
  descripcion text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  constraint warehouse_sku_catalog_sku_len check (char_length(sku) between 1 and 40),
  constraint warehouse_sku_catalog_desc_len check (char_length(descripcion) between 1 and 200)
);

-- Seguridad: sin acceso directo por REST; todo pasa por RPCs con sesión verificada.
alter table public.warehouse_sku_catalog enable row level security;
revoke all on table public.warehouse_sku_catalog from public, anon, authenticated;

-- Helper privado para validar el token usando la función existente warehouse_sessions_verify.
-- Soporta tanto retorno TABLE/composite como retorno jsonb.
create or replace function public._warehouse_sku_catalog_require_user(p_token text)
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

  -- Si warehouse_sessions_verify devolvió jsonb escalar, viene envuelto en {"r": {...}}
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

revoke all on function public._warehouse_sku_catalog_require_user(text) from public, anon, authenticated;

-- 1. Listar catálogo completo (cualquier usuario autenticado puede leer para autocompletar)
create or replace function public.warehouse_sku_catalog_list(p_token text)
returns table (
  sku text,
  descripcion text,
  updated_at timestamptz,
  updated_by text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._warehouse_sku_catalog_require_user(p_token);

  return query
  select c.sku, c.descripcion, c.updated_at, c.updated_by
  from public.warehouse_sku_catalog c
  order by c.sku asc;
end;
$$;

-- 2. Subir o combinar plantilla en lote (admin, gerente, supervisor, mesa_control_2)
create or replace function public.warehouse_sku_catalog_upsert_bulk(
  p_token text,
  p_entries jsonb,
  p_mode text default 'merge'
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
  v_mode text;
  v_item jsonb;
  v_sku text;
  v_desc text;
  v_prev_desc text;
  v_added integer := 0;
  v_updated integer := 0;
  v_total integer := 0;
  v_count integer := 0;
begin
  v_user := public._warehouse_sku_catalog_require_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));
  v_actor := left(coalesce(v_user ->> 'displayName', v_user ->> 'display_name', v_user ->> 'username', 'Sistema'), 80);

  if v_role not in ('admin', 'gerente', 'supervisor', 'mesa_control_2') then
    raise exception 'Tu rol no tiene permisos para editar la plantilla de descripciones SKU.' using errcode = '42501';
  end if;

  v_mode := lower(btrim(coalesce(p_mode, 'merge')));
  if v_mode not in ('merge', 'replace') then
    raise exception 'Modo inválido. Usa "merge" o "replace".' using errcode = '22023';
  end if;

  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'La lista de SKUs debe enviarse como un arreglo JSON.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_entries) = 0 then
    raise exception 'No hay SKUs válidos para guardar.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_entries) > 5000 then
    raise exception 'Máximo 5,000 SKUs por carga.' using errcode = '22023';
  end if;

  -- Si se reemplaza la plantilla, vaciamos primero dentro de la misma transacción.
  if v_mode = 'replace' then
    delete from public.warehouse_sku_catalog;
  end if;

  for v_item in select value from jsonb_array_elements(p_entries)
  loop
    v_count := v_count + 1;
    v_sku := upper(regexp_replace(btrim(coalesce(v_item ->> 'sku', '')), '\s+', '', 'g'));
    v_desc := btrim(regexp_replace(coalesce(v_item ->> 'descripcion', ''), '[\r\n\t\s]+', ' ', 'g'));

    if char_length(v_sku) < 1 or char_length(v_sku) > 40 or char_length(v_desc) < 1 then
      continue;
    end if;

    v_desc := left(v_desc, 200);

    select c.descripcion into v_prev_desc
    from public.warehouse_sku_catalog c
    where c.sku = v_sku;

    if not found then
      insert into public.warehouse_sku_catalog (sku, descripcion, updated_at, updated_by)
      values (v_sku, v_desc, now(), v_actor);
      v_added := v_added + 1;
    elsif v_prev_desc <> v_desc then
      update public.warehouse_sku_catalog
      set descripcion = v_desc,
          updated_at = now(),
          updated_by = v_actor
      where sku = v_sku;
      v_updated := v_updated + 1;
    end if;
  end loop;

  select count(*)::integer into v_total from public.warehouse_sku_catalog;

  return jsonb_build_object(
    'total', v_total,
    'added', v_added,
    'updated', v_updated
  );
end;
$$;

-- 3. Eliminar un SKU individual del catálogo
create or replace function public.warehouse_sku_catalog_delete(
  p_token text,
  p_sku text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_role text;
  v_sku text;
  v_deleted integer := 0;
begin
  v_user := public._warehouse_sku_catalog_require_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));

  if v_role not in ('admin', 'gerente', 'supervisor', 'mesa_control_2') then
    raise exception 'Tu rol no tiene permisos para eliminar SKUs de la plantilla.' using errcode = '42501';
  end if;

  v_sku := upper(regexp_replace(btrim(coalesce(p_sku, '')), '\s+', '', 'g'));
  if v_sku = '' then
    raise exception 'SKU inválido.' using errcode = '22023';
  end if;

  delete from public.warehouse_sku_catalog where sku = v_sku;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('deleted', v_deleted > 0, 'sku', v_sku);
end;
$$;

-- 4. Vaciar por completo el catálogo
create or replace function public.warehouse_sku_catalog_clear(p_token text)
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
  v_user := public._warehouse_sku_catalog_require_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));

  if v_role not in ('admin', 'gerente', 'supervisor', 'mesa_control_2') then
    raise exception 'Tu rol no tiene permisos para vaciar la plantilla.' using errcode = '42501';
  end if;

  delete from public.warehouse_sku_catalog;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('deletedCount', v_deleted);
end;
$$;

-- Exponer únicamente los 4 RPCs a los clientes
revoke all on function public.warehouse_sku_catalog_list(text) from public;
revoke all on function public.warehouse_sku_catalog_upsert_bulk(text, jsonb, text) from public;
revoke all on function public.warehouse_sku_catalog_delete(text, text) from public;
revoke all on function public.warehouse_sku_catalog_clear(text) from public;

grant execute on function public.warehouse_sku_catalog_list(text) to anon, authenticated;
grant execute on function public.warehouse_sku_catalog_upsert_bulk(text, jsonb, text) to anon, authenticated;
grant execute on function public.warehouse_sku_catalog_delete(text, text) to anon, authenticated;
grant execute on function public.warehouse_sku_catalog_clear(text) to anon, authenticated;

-- Recargar caché de esquema en PostgREST para que los RPCs estén disponibles de inmediato
notify pgrst, 'reload schema';
