-- ============================================================================
-- Últimos actualizados detallados y notificaciones ligeras entre usuarios
-- Marbete Digital Picking (Supabase)
--
-- Optimizado para bajo consumo de espacio y tráfico en Supabase:
--   - Usa "watermarks" (1 fila por usuario, ~80 bytes) al marcar todo como leído
--     en lugar de duplicar decenas o cientos de filas por usuario.
--   - Limpia automáticamente registros de lectura de más de 35 días.
--   - Mantiene límites compactos (últimos 10 movimientos / 25 notificaciones).
--
-- Cómo usarlo:
--   1. Abre Supabase -> SQL Editor -> New query
--   2. Pega todo este archivo y presiona Run
-- ============================================================================

-- 1. Asegurar columnas base en warehouse_activity_events sin romper legacy.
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

create index if not exists warehouse_activity_events_created_at_idx
  on public.warehouse_activity_events (created_at desc);

create index if not exists warehouse_activity_events_type_created_idx
  on public.warehouse_activity_events (event_type, created_at desc);

-- Asegurar que Realtime publique los INSERT de warehouse_activity_events.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.warehouse_activity_events;
    exception
      when duplicate_object then null;
      when insufficient_privilege then null;
    end;
  end if;
end;
$$;

-- 2. Tabla compacta de marca de tiempo por usuario ("marcar todas como leídas" = 1 fila).
create table if not exists public.warehouse_notification_watermarks (
  user_uid text primary key,
  read_before timestamptz not null default '1970-01-01'::timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.warehouse_notification_watermarks enable row level security;
revoke all on table public.warehouse_notification_watermarks from public, anon, authenticated;

-- 3. Tabla persistente solo para lecturas puntuales y confirmaciones de alerta obligatoria.
create table if not exists public.warehouse_activity_notification_reads (
  event_id text not null,
  user_uid text not null,
  kind text not null default 'inbox',
  read_at timestamptz not null default now(),
  primary key (event_id, user_uid, kind),
  constraint warehouse_notif_reads_kind_check check (kind in ('inbox', 'alert'))
);

create index if not exists warehouse_notif_reads_user_idx
  on public.warehouse_activity_notification_reads (user_uid, kind);

create index if not exists warehouse_notif_reads_read_at_idx
  on public.warehouse_activity_notification_reads (read_at);

alter table public.warehouse_activity_notification_reads enable row level security;
revoke all on table public.warehouse_activity_notification_reads from public, anon, authenticated;

-- 4. Helpers privados autocontenidos.
create or replace function public._warehouse_notif_normalize_name(p_value text)
returns text
language sql
immutable
as $$
  select regexp_replace(
    btrim(
      translate(
        lower(coalesce(p_value, '')),
        'áàäâãéèëêíìïîóòöôõúùüûñç',
        'aaaaaeeeeiiiiooooouuuunc'
      )
    ),
    '\s+',
    ' ',
    'g'
  );
$$;

revoke all on function public._warehouse_notif_normalize_name(text) from public, anon, authenticated;

create or replace function public._warehouse_notif_matches_responsible(
  p_responsable text,
  p_display_name text,
  p_username text
)
returns boolean
language plpgsql
immutable
as $$
declare
  v_resp text;
  v_disp text;
  v_user text;
  v_resp_tokens text[];
  v_disp_tokens text[];
  v_shorter text[];
  v_longer text[];
  v_tok text;
begin
  v_resp := public._warehouse_notif_normalize_name(p_responsable);
  if v_resp = '' then
    return false;
  end if;

  v_disp := public._warehouse_notif_normalize_name(p_display_name);
  v_user := public._warehouse_notif_normalize_name(p_username);

  if v_resp = v_disp or v_resp = v_user then
    return true;
  end if;

  v_resp_tokens := array_remove(string_to_array(v_resp, ' '), '');
  v_disp_tokens := array_remove(string_to_array(v_disp, ' '), '');

  if coalesce(array_length(v_resp_tokens, 1), 0) >= 2
     and coalesce(array_length(v_disp_tokens, 1), 0) >= 2 then
    if array_length(v_resp_tokens, 1) <= array_length(v_disp_tokens, 1) then
      v_shorter := v_resp_tokens;
      v_longer := v_disp_tokens;
    else
      v_shorter := v_disp_tokens;
      v_longer := v_resp_tokens;
    end if;

    foreach v_tok in array v_shorter loop
      if not (v_tok = any(v_longer)) then
        return false;
      end if;
    end loop;

    return true;
  end if;

  return false;
end;
$$;

revoke all on function public._warehouse_notif_matches_responsible(text, text, text) from public, anon, authenticated;

create or replace function public._warehouse_notif_require_user(p_token text)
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

revoke all on function public._warehouse_notif_require_user(text) from public, anon, authenticated;

-- 5. Últimos cambios del almacén para Resumen -> "Últimos actualizados".
drop function if exists public.warehouse_activity_events_recent(text, integer);
create or replace function public.warehouse_activity_events_recent(
  p_token text,
  p_limit integer default 10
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
  v_display text;
  v_username text;
  v_is_special boolean;
  v_limit integer;
begin
  v_user := public._warehouse_notif_require_user(p_token);
  v_role := lower(coalesce(v_user ->> 'role', ''));
  v_display := coalesce(v_user ->> 'displayName', v_user ->> 'display_name', '');
  v_username := coalesce(v_user ->> 'username', '');
  v_is_special := v_role in ('admin', 'gerente', 'supervisor', 'mesa_control_1', 'mesa_control_2');
  v_limit := least(greatest(coalesce(p_limit, 10), 1), 40);

  return query
  select
    e.id::text,
    coalesce(e.event_type, 'update')::text,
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
  where v_is_special
     or public._warehouse_notif_matches_responsible(e.responsable_fijo, v_display, v_username)
  order by e.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.warehouse_activity_events_recent(text, integer) from public;
grant execute on function public.warehouse_activity_events_recent(text, integer) to anon, authenticated;

-- 6. Bandeja compacta de notificaciones reales para la campanita.
drop function if exists public.warehouse_notifications_list(text, integer);
create or replace function public.warehouse_notifications_list(
  p_token text,
  p_limit integer default 25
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
  created_at timestamptz,
  is_read boolean,
  is_acknowledged boolean,
  is_personal boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_uid text;
  v_role text;
  v_display text;
  v_username text;
  v_is_special boolean;
  v_limit integer;
  v_read_before timestamptz;
begin
  v_user := public._warehouse_notif_require_user(p_token);
  v_uid := coalesce(v_user ->> 'uid', v_user ->> 'id', '');
  v_role := lower(coalesce(v_user ->> 'role', ''));
  v_display := coalesce(v_user ->> 'displayName', v_user ->> 'display_name', '');
  v_username := coalesce(v_user ->> 'username', '');
  v_is_special := v_role in ('admin', 'gerente', 'supervisor', 'mesa_control_1', 'mesa_control_2');
  v_limit := least(greatest(coalesce(p_limit, 25), 1), 60);

  select w.read_before
  into v_read_before
  from public.warehouse_notification_watermarks w
  where w.user_uid = v_uid;

  v_read_before := coalesce(v_read_before, '1970-01-01'::timestamptz);

  return query
  select
    e.id::text,
    coalesce(e.event_type, 'update')::text,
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
    coalesce(e.created_at, now())::timestamptz,
    ((e.created_at <= v_read_before) or (r_read.event_id is not null)) as is_read,
    (r_ack.event_id is not null) as is_acknowledged,
    public._warehouse_notif_matches_responsible(e.responsable_fijo, v_display, v_username) as is_personal
  from public.warehouse_activity_events e
  left join public.warehouse_activity_notification_reads r_read
    on r_read.event_id = e.id::text
   and r_read.user_uid = v_uid
   and r_read.kind = 'inbox'
  left join public.warehouse_activity_notification_reads r_ack
    on r_ack.event_id = e.id::text
   and r_ack.user_uid = v_uid
   and r_ack.kind = 'alert'
  where coalesce(e.actor_uid::text, '') <> v_uid
    and e.created_at >= now() - interval '30 days'
    and (
      v_is_special
      or public._warehouse_notif_matches_responsible(e.responsable_fijo, v_display, v_username)
    )
  order by
    case when e.event_type = 'relocate_alert' and r_ack.event_id is null then 0 else 1 end asc,
    e.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.warehouse_notifications_list(text, integer) from public;
grant execute on function public.warehouse_notifications_list(text, integer) to anon, authenticated;

-- 7. Marcar notificaciones como leídas (ultraligero: 1 fila watermark al marcar todas).
drop function if exists public.warehouse_notifications_mark_read(text, text[]);
create or replace function public.warehouse_notifications_mark_read(
  p_token text,
  p_event_ids text[] default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_uid text;
  v_count integer := 0;
begin
  v_user := public._warehouse_notif_require_user(p_token);
  v_uid := coalesce(v_user ->> 'uid', v_user ->> 'id', '');

  if v_uid = '' then
    return 0;
  end if;

  -- Purgar marcas de lectura vencidas (> 35 días) para mantener la tabla pequeña.
  delete from public.warehouse_activity_notification_reads
  where read_at < now() - interval '35 days';

  if p_event_ids is not null and array_length(p_event_ids, 1) > 0 then
    insert into public.warehouse_activity_notification_reads (event_id, user_uid, kind)
    select distinct btrim(id_item), v_uid, 'inbox'
    from unnest(p_event_ids) as id_item
    where btrim(coalesce(id_item, '')) <> ''
    on conflict (event_id, user_uid, kind) do nothing;
    get diagnostics v_count = row_count;
  else
    -- Marcar todas: actualiza una sola fila (watermark) y elimina marcas inbox redundantes de este usuario.
    insert into public.warehouse_notification_watermarks (user_uid, read_before, updated_at)
    values (v_uid, now(), now())
    on conflict (user_uid) do update
      set read_before = greatest(public.warehouse_notification_watermarks.read_before, now()),
          updated_at = now();

    delete from public.warehouse_activity_notification_reads
    where user_uid = v_uid
      and kind = 'inbox';

    v_count := 1;
  end if;

  return v_count;
end;
$$;

revoke all on function public.warehouse_notifications_mark_read(text, text[]) from public;
grant execute on function public.warehouse_notifications_mark_read(text, text[]) to anon, authenticated;

-- 8. Alertas obligatorias pendientes de traspaso sin autorización.
drop function if exists public.warehouse_relocate_alerts_pending(text);
create or replace function public.warehouse_relocate_alerts_pending(
  p_token text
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
  v_uid text;
  v_role text;
  v_display text;
  v_username text;
  v_is_special boolean;
begin
  v_user := public._warehouse_notif_require_user(p_token);
  v_uid := coalesce(v_user ->> 'uid', v_user ->> 'id', '');
  v_role := lower(coalesce(v_user ->> 'role', ''));
  v_display := coalesce(v_user ->> 'displayName', v_user ->> 'display_name', '');
  v_username := coalesce(v_user ->> 'username', '');
  v_is_special := v_role in ('admin', 'gerente', 'supervisor', 'mesa_control_1', 'mesa_control_2');

  return query
  select
    e.id::text,
    coalesce(e.event_type, 'relocate_alert')::text,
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
  where e.event_type = 'relocate_alert'
    and coalesce(e.actor_uid::text, '') <> v_uid
    and e.created_at >= now() - interval '30 days'
    and (
      v_is_special
      or public._warehouse_notif_matches_responsible(e.responsable_fijo, v_display, v_username)
    )
    and not exists (
      select 1
      from public.warehouse_activity_notification_reads r
      where r.event_id = e.id::text
        and r.user_uid = v_uid
        and r.kind = 'alert'
    )
  order by e.created_at asc
  limit 20;
end;
$$;

revoke all on function public.warehouse_relocate_alerts_pending(text) from public;
grant execute on function public.warehouse_relocate_alerts_pending(text) to anon, authenticated;

-- 9. Confirmar enterado de una alerta obligatoria.
drop function if exists public.warehouse_relocate_alerts_ack(text, text);
create or replace function public.warehouse_relocate_alerts_ack(
  p_token text,
  p_event_id text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user jsonb;
  v_uid text;
  v_clean_id text;
begin
  v_user := public._warehouse_notif_require_user(p_token);
  v_uid := coalesce(v_user ->> 'uid', v_user ->> 'id', '');
  v_clean_id := btrim(coalesce(p_event_id, ''));

  if v_uid = '' or v_clean_id = '' then
    return;
  end if;

  delete from public.warehouse_activity_notification_reads
  where read_at < now() - interval '35 days';

  insert into public.warehouse_activity_notification_reads (event_id, user_uid, kind)
  values (v_clean_id, v_uid, 'alert')
  on conflict (event_id, user_uid, kind) do update
    set read_at = now();
end;
$$;

revoke all on function public.warehouse_relocate_alerts_ack(text, text) from public;
grant execute on function public.warehouse_relocate_alerts_ack(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
