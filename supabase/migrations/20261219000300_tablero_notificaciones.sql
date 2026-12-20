-- Fase 7 · Tablero, reportes y notificaciones
--  * dashboard_summary(): indicadores de todos los módulos en una sola consulta
--    (cada bloque solo si la persona tiene el permiso de lectura).
--  * my_pending(): lo que la persona tiene por hacer.
--  * Declaración de aplicabilidad: decisión y justificación por requisito.
--  * Notificaciones: bandeja por persona, reglas por organización, generación
--    diaria (pg_cron) y cola de correo (se envía con Brevo cuando se configure).

-- ---------------------------------------------------------------------
-- Tablero
-- ---------------------------------------------------------------------
create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_org  uuid := app.current_org_id();
  v_out  jsonb := '{}'::jsonb;
  v_soon date := current_date + 30;
begin
  if v_org is null then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;

  if app.has_permission('risks.read') then
    v_out := v_out || jsonb_build_object('riesgos', (
      select jsonb_build_object(
        'total', count(*),
        'valorados', count(*) filter (where residual_score is not null),
        'fuera_tolerancia', count(*) filter (where out_of_tolerance and accepted_at is null),
        'sin_tratamiento', count(*) filter (where out_of_tolerance and accepted_at is null and not has_treatment),
        'aceptados', count(*) filter (where accepted_at is not null),
        'zonas_residual', coalesce((select jsonb_object_agg(z, n) from (
            select residual_zone z, count(*) n from public.risk_entries_view
             where active and residual_zone is not null group by 1) s), '{}'::jsonb))
        from public.risk_entries_view where active));
  end if;

  if app.has_permission('controls.read') then
    v_out := v_out || jsonb_build_object('controles', (
      select jsonb_build_object(
        'total', count(*),
        'implementados', count(*) filter (where implementation_status = 'implementado'),
        'en_implementacion', count(*) filter (where implementation_status = 'en_implementacion'),
        'planeados', count(*) filter (where implementation_status = 'planeado'),
        'sin_evaluar', count(*) filter (where implementation_status = 'implementado' and effectiveness_rating is null))
        from public.controls where active and implementation_status <> 'no_aplica'));
  end if;

  if app.has_permission('gap.read') then
    v_out := v_out || jsonb_build_object('gap', (
      select jsonb_build_object(
        'codigo', g.code, 'nombre', g.name, 'estado', g.status,
        'cumplimiento', (select round(100.0 * sum(case i.status when 'cumple' then 1 when 'parcial' then g.partial_weight else 0 end)
                                       / nullif(count(*) filter (where i.status in ('cumple', 'parcial', 'no_cumple')), 0), 1)
                           from public.gap_items i where i.assessment_id = g.id and i.primary_item_id is null),
        'sin_calificar', (select count(*) from public.gap_items i where i.assessment_id = g.id and i.status is null and i.primary_item_id is null))
        from public.gap_assessments g order by (g.status = 'cerrado'), g.started_on desc limit 1));
  end if;

  if app.has_permission('plans.read') then
    v_out := v_out || jsonb_build_object('acciones', (
      select jsonb_build_object(
        'abiertas', count(*) filter (where status in ('pendiente', 'en_curso')),
        'vencidas', count(*) filter (where status in ('pendiente', 'en_curso') and due_on < current_date),
        'por_vencer', count(*) filter (where status in ('pendiente', 'en_curso') and due_on between current_date and v_soon),
        'terminadas', count(*) filter (where status = 'terminada'),
        'avance', round(avg(progress) filter (where status <> 'cancelada'), 1),
        'por_origen', coalesce((select jsonb_object_agg(origin, n) from (
            select p.origin, count(*) n from public.actions a join public.action_plans p on p.id = a.plan_id
             where a.status in ('pendiente', 'en_curso') group by 1) s), '{}'::jsonb))
        from public.actions));
  end if;

  if app.has_permission('documents.read') then
    v_out := v_out || jsonb_build_object('documentos', (
      select jsonb_build_object(
        'vigentes', count(*) filter (where d.active),
        'revision_vencida', count(*) filter (where d.active and d.next_review_on < current_date),
        'en_flujo', (select count(*) from public.document_versions v where v.status in ('en_revision', 'revisado', 'aprobado')),
        'politicas_por_aceptar', (select count(*) from public.document_versions v join public.documents dd on dd.id = v.document_id
                                    where v.status = 'publicado' and dd.requires_acknowledgment and dd.active
                                      and not exists (select 1 from public.policy_acknowledgments k
                                                       where k.document_version_id = v.id and k.user_id = auth.uid())))
        from public.documents d));
  end if;

  if app.has_permission('third_parties.read') then
    v_out := v_out || jsonb_build_object('terceros', (
      select jsonb_build_object(
        'activos', count(*),
        'criticos', count(*) filter (where criticality >= 4),
        'evaluacion_vencida', count(*) filter (where next_review_on < current_date
                                               or (last_assessed_on is null and coalesce(criticality, 0) >= 3)),
        'riesgo_alto', count(*) filter (where risk_level in ('alto', 'critico')),
        'contratos_por_vencer', (select count(*) from public.third_party_contracts c join public.third_parties t on t.id = c.party_id
                                   where c.active and t.status = 'activo' and c.end_on between current_date and current_date + 60))
        from public.third_parties where status = 'activo'));
  end if;

  if app.has_permission('audits.read') then
    v_out := v_out || jsonb_build_object('auditorias', (
      select jsonb_build_object(
        'anio', extract(year from current_date)::int,
        'programadas', count(*) filter (where status <> 'cancelada'),
        'cerradas', count(*) filter (where status = 'cerrada'),
        'en_curso', count(*) filter (where status in ('en_ejecucion', 'informe')),
        'atrasadas', count(*) filter (where status = 'planificada' and planned_start < current_date))
        from public.audits
       where coalesce(planned_start, created_at::date) >= date_trunc('year', current_date)
         and coalesce(planned_start, created_at::date) < date_trunc('year', current_date) + interval '1 year'));
  end if;

  if app.has_permission('findings.read') then
    v_out := v_out || jsonb_build_object('hallazgos', (
      select jsonb_build_object(
        'nc_mayor', count(*) filter (where finding_type = 'nc_mayor' and status not in ('cerrado', 'anulado')),
        'nc_menor', count(*) filter (where finding_type = 'nc_menor' and status not in ('cerrado', 'anulado')),
        'otros_abiertos', count(*) filter (where finding_type in ('observacion', 'oportunidad') and status not in ('cerrado', 'anulado')),
        'por_verificar', count(*) filter (where status = 'por_verificar'),
        'vencidos', count(*) filter (where status not in ('cerrado', 'anulado') and due_on < current_date),
        'cerrados_eficaces', count(*) filter (where status = 'cerrado' and effective),
        'no_eficaces', count(*) filter (where reopen_count > 0))
        from public.findings));
  end if;

  if app.has_permission('assets.read') then
    v_out := v_out || jsonb_build_object('activos', (
      select jsonb_build_object('total', count(*), 'criticos', count(*) filter (where criticality >= 4))
        from public.assets where status not in ('dado_de_baja', 'perdido')));
  end if;
  return v_out;
end;
$$;
revoke execute on function public.dashboard_summary() from public, anon;
grant execute on function public.dashboard_summary() to authenticated;

-- Pendientes de la persona que consulta
create or replace function public.my_pending()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_out jsonb := '{}'::jsonb;
begin
  if app.current_org_id() is null then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if app.has_permission('plans.read') then
    v_out := v_out || jsonb_build_object('acciones', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'plan_id', a.plan_id, 'titulo', a.title, 'vence', a.due_on, 'estado', a.status,
                                          'avance', a.progress) order by a.due_on nulls last)
        from (select * from public.actions where owner_id = v_uid and status in ('pendiente', 'en_curso')
               order by due_on nulls last limit 30) a), '[]'::jsonb));
  end if;
  if app.has_permission('findings.read') then
    v_out := v_out || jsonb_build_object('hallazgos', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'codigo', f.code, 'titulo', f.title, 'estado', f.status, 'vence', f.due_on))
        from (select * from public.findings where owner_id = v_uid and status not in ('cerrado', 'anulado')
               order by due_on nulls last limit 30) f), '[]'::jsonb));
    if app.has_permission('findings.verify') then
      v_out := v_out || jsonb_build_object('por_verificar', coalesce((
        select jsonb_agg(jsonb_build_object('id', f.id, 'codigo', f.code, 'titulo', f.title))
          from (select * from public.findings where status = 'por_verificar' and owner_id is distinct from v_uid limit 30) f), '[]'::jsonb));
    end if;
  end if;
  if app.has_permission('documents.read') then
    v_out := v_out || jsonb_build_object('politicas', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'documento_id', d.id, 'codigo', d.code, 'titulo', d.title))
        from public.document_versions v join public.documents d on d.id = v.document_id
       where v.status = 'publicado' and d.requires_acknowledgment and d.active
         and not exists (select 1 from public.policy_acknowledgments k where k.document_version_id = v.id and k.user_id = v_uid)), '[]'::jsonb));
    v_out := v_out || jsonb_build_object('documentos', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'codigo', d.code, 'titulo', d.title, 'estado', v.status))
        from public.document_versions v join public.documents d on d.id = v.document_id
       where (v.status = 'en_revision' and app.has_permission('documents.write') and v.created_by is distinct from v_uid)
          or (v.status = 'revisado' and app.has_permission('documents.approve') and v.reviewed_by is distinct from v_uid)
          or (v.status = 'aprobado' and app.has_permission('documents.approve'))), '[]'::jsonb));
  end if;
  return v_out;
end;
$$;
revoke execute on function public.my_pending() from public, anon;
grant execute on function public.my_pending() to authenticated;

-- ---------------------------------------------------------------------
-- Declaración de aplicabilidad (decisión por requisito)
-- ---------------------------------------------------------------------
create table public.soa_decisions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  requirement_id   uuid not null,
  applicable       boolean not null default true,
  justification    text check (justification is null or length(justification) <= 2000),
  decided_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (requirement_id),
  foreign key (organization_id, requirement_id) references public.requirements(organization_id, id) on delete cascade,
  foreign key (organization_id, decided_by) references public.profiles(organization_id, id) on delete set null (decided_by)
);

-- ---------------------------------------------------------------------
-- Notificaciones
-- ---------------------------------------------------------------------
create table public.notification_settings (
  organization_id  uuid primary key references public.organizations(id) on delete cascade,
  enabled          boolean not null default true,
  email_enabled    boolean not null default false,
  days_before      smallint not null default 7 check (days_before between 1 and 60),
  kinds            text[] not null default array['accion', 'hallazgo', 'verificacion', 'documento', 'politica',
                                                  'revision_documento', 'tercero', 'contrato', 'auditoria'],
  updated_at       timestamptz not null default now(),
  constraint notification_settings_kinds_check check (kinds <@ array['accion', 'hallazgo', 'verificacion', 'documento', 'politica',
                        'revision_documento', 'tercero', 'contrato', 'auditoria'])
);

create table public.notifications (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid not null,
  kind             text not null,
  title            text not null check (length(title) <= 300),
  body             text check (body is null or length(body) <= 1000),
  link             text check (link is null or link ~ '^/[A-Za-z0-9/_?=&#.-]*$'),
  dedupe_key       text not null,
  created_at       timestamptz not null default now(),
  read_at          timestamptz,
  email_status     text not null default 'no' check (email_status in ('no', 'pendiente', 'enviado', 'error')),
  emailed_at       timestamptz,
  unique (user_id, dedupe_key),
  foreign key (organization_id, user_id) references public.profiles(organization_id, id) on delete cascade
);
create index notifications_user_idx on public.notifications(user_id, read_at, created_at desc);
create index notifications_email_idx on public.notifications(email_status) where email_status = 'pendiente';

-- Personas activas de la organización con un permiso
create or replace function app.users_with_permission(p_org uuid, p_code text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.id
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id and ur.organization_id = p.organization_id
    join public.role_permissions rp on rp.role_id = ur.role_id
   where p.organization_id = p_org and p.active and rp.permission_code = p_code
$$;
revoke execute on function app.users_with_permission(uuid, text) from public, anon;

-- Gancho para avisos de otros módulos: inserta en la tabla temporal _nt
create or replace function app.notifications_extra(p_org uuid, p_kinds text[], p_soon date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  return;
end;
$$;
revoke execute on function app.notifications_extra(uuid, text[], date) from public, anon;

-- Genera las notificaciones de una organización (idempotente por dedupe_key)
create or replace function app.notifications_generate(p_org uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  s      public.notification_settings;
  v_soon date;
  v_mail text;
  n      int := 0;
  k      int;
begin
  select * into s from public.notification_settings where organization_id = p_org;
  if s.organization_id is null then
    insert into public.notification_settings (organization_id) values (p_org) returning * into s;
  end if;
  if not s.enabled then
    return 0;
  end if;
  v_soon := current_date + s.days_before;
  v_mail := case when s.email_enabled then 'pendiente' else 'no' end;

  create temp table if not exists _nt (user_id uuid, kind text, title text, body text, link text, dedupe_key text) on commit drop;
  truncate _nt;

  -- Actividades asignadas: por vencer y vencidas
  if 'accion' = any(s.kinds) then
    insert into _nt
    select a.owner_id, 'accion',
           left(case when a.due_on < current_date then 'Actividad vencida: ' else 'Actividad por vencer: ' end || a.title, 300),
           'Vence el ' || to_char(a.due_on, 'YYYY-MM-DD') || ' · avance ' || a.progress || ' %',
           '/plan/' || a.plan_id,
           'accion:' || a.id || ':' || case when a.due_on < current_date then 'vencida' else 'por_vencer' end
      from public.actions a
     where a.organization_id = p_org and a.owner_id is not null and a.status in ('pendiente', 'en_curso')
       and a.due_on is not null and a.due_on <= v_soon;
  end if;

  -- Hallazgos del responsable: fecha límite cercana o vencida
  if 'hallazgo' = any(s.kinds) then
    insert into _nt
    select f.owner_id, 'hallazgo',
           left(case when f.due_on < current_date then 'Hallazgo vencido: ' else 'Hallazgo por vencer: ' end || f.code || ' · ' || f.title, 300),
           'Fecha límite ' || to_char(f.due_on, 'YYYY-MM-DD'),
           '/hallazgos/' || f.id,
           'hallazgo:' || f.id || ':' || case when f.due_on < current_date then 'vencido' else 'por_vencer' end
      from public.findings f
     where f.organization_id = p_org and f.owner_id is not null and f.status not in ('cerrado', 'anulado')
       and f.due_on is not null and f.due_on <= v_soon;
    -- Hallazgo nuevo asignado
    insert into _nt
    select f.owner_id, 'hallazgo', left('Te asignaron el hallazgo ' || f.code || ' · ' || f.title, 300),
           'Registra la corrección, la causa raíz y las acciones.', '/hallazgos/' || f.id, 'hallazgo:' || f.id || ':asignado'
      from public.findings f
     where f.organization_id = p_org and f.owner_id is not null and f.status = 'abierto';
  end if;

  -- Verificación de eficacia pendiente
  if 'verificacion' = any(s.kinds) then
    insert into _nt
    select u, 'verificacion', left('Verifica la eficacia de ' || f.code || ' · ' || f.title, 300),
           'Las acciones del hallazgo están terminadas.', '/hallazgos/' || f.id,
           'verificar:' || f.id || ':' || f.reopen_count
      from public.findings f
      cross join lateral app.users_with_permission(p_org, 'findings.verify') u
     where f.organization_id = p_org and f.status = 'por_verificar' and u is distinct from f.owner_id;
  end if;

  -- Documentos en flujo: revisar y aprobar
  if 'documento' = any(s.kinds) then
    insert into _nt
    select u, 'documento',
           left(case v.status when 'en_revision' then 'Documento por revisar: ' when 'revisado' then 'Documento por aprobar: '
                else 'Documento por publicar: ' end || d.code || ' · ' || d.title, 300),
           'Versión ' || v.version_no, '/documentos/' || d.id, 'docver:' || v.id || ':' || v.status
      from public.document_versions v
      join public.documents d on d.id = v.document_id
      cross join lateral app.users_with_permission(p_org, case v.status when 'en_revision' then 'documents.write' else 'documents.approve' end) u
     where v.organization_id = p_org and v.status in ('en_revision', 'revisado', 'aprobado')
       and u is distinct from case v.status when 'en_revision' then v.created_by when 'revisado' then v.reviewed_by end;
  end if;

  -- Revisión periódica de documentos (responsable)
  if 'revision_documento' = any(s.kinds) then
    insert into _nt
    select d.owner_id, 'revision_documento', left('Revisión periódica: ' || d.code || ' · ' || d.title, 300),
           'Revisar antes del ' || to_char(d.next_review_on, 'YYYY-MM-DD'), '/documentos/' || d.id,
           'docrev:' || d.id || ':' || d.next_review_on
      from public.documents d
     where d.organization_id = p_org and d.active and d.owner_id is not null and d.next_review_on <= v_soon;
  end if;

  -- Políticas publicadas por aceptar (todas las personas activas)
  if 'politica' = any(s.kinds) then
    insert into _nt
    select p.id, 'politica', left('Lee y acepta la política ' || d.code || ' · ' || d.title, 300),
           'Versión ' || v.version_no, '/politicas', 'politica:' || v.id
      from public.document_versions v
      join public.documents d on d.id = v.document_id
      join public.profiles p on p.organization_id = p_org and p.active
     where v.organization_id = p_org and v.status = 'publicado' and d.requires_acknowledgment and d.active
       and not exists (select 1 from public.policy_acknowledgments k where k.document_version_id = v.id and k.user_id = p.id);
  end if;

  -- Terceros: evaluación próxima o vencida
  if 'tercero' = any(s.kinds) then
    insert into _nt
    select t.owner_id, 'tercero', left('Evaluación de tercero ' || case when t.next_review_on < current_date then 'vencida: ' else 'próxima: ' end || t.name, 300),
           'Fecha ' || to_char(t.next_review_on, 'YYYY-MM-DD'), '/terceros/' || t.id,
           'tercero:' || t.id || ':' || t.next_review_on || ':' || case when t.next_review_on < current_date then 'v' else 'p' end
      from public.third_parties t
     where t.organization_id = p_org and t.status = 'activo' and t.owner_id is not null and t.next_review_on <= v_soon;
  end if;

  -- Contratos por vencer (60 días) o vencidos
  if 'contrato' = any(s.kinds) then
    insert into _nt
    select t.owner_id, 'contrato', left('Contrato ' || case when c.end_on < current_date then 'vencido: ' else 'por vencer: ' end || t.name || coalesce(' · ' || c.number, ''), 300),
           'Fin del contrato ' || to_char(c.end_on, 'YYYY-MM-DD'), '/terceros/' || t.id,
           'contrato:' || c.id || ':' || c.end_on || ':' || case when c.end_on < current_date then 'v' else 'p' end
      from public.third_party_contracts c
      join public.third_parties t on t.id = c.party_id
     where c.organization_id = p_org and c.active and t.status = 'activo' and t.owner_id is not null
       and c.end_on <= greatest(v_soon, current_date + 60) and c.end_on >= current_date - 30;
  end if;

  -- Auditorías próximas (equipo auditor)
  if 'auditoria' = any(s.kinds) then
    insert into _nt
    select m.profile_id, 'auditoria', left('Auditoría próxima: ' || a.code || ' · ' || a.title, 300),
           'Inicia el ' || to_char(a.planned_start, 'YYYY-MM-DD'), '/auditorias/' || a.id, 'auditoria:' || a.id || ':' || a.planned_start
      from public.audits a
      join public.audit_team m on m.audit_id = a.id and m.profile_id is not null
     where a.organization_id = p_org and a.status = 'planificada' and a.planned_start between current_date and v_soon;
  end if;

  -- Avisos de otros módulos (se amplía en migraciones posteriores)
  perform app.notifications_extra(p_org, s.kinds, v_soon);

  insert into public.notifications (organization_id, user_id, kind, title, body, link, dedupe_key, email_status)
  select distinct on (x.user_id, x.dedupe_key) p_org, x.user_id, x.kind, x.title, x.body, x.link, x.dedupe_key, v_mail
    from _nt x
    join public.profiles p on p.id = x.user_id and p.organization_id = p_org and p.active
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics k = row_count;
  n := n + k;
  return n;
end;
$$;
revoke execute on function app.notifications_generate(uuid) from public, anon;

-- Todas las organizaciones (tarea diaria)
create or replace function app.notifications_generate_all()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
  n int := 0;
begin
  for o in select id from public.organizations loop
    n := n + app.notifications_generate(o.id);
  end loop;
  -- Limpieza: leídas de más de 180 días
  delete from public.notifications where read_at < now() - interval '180 days';
  return n;
end;
$$;
revoke execute on function app.notifications_generate_all() from public, anon;

-- Ejecutar ahora (quien configura las notificaciones)
create or replace function public.notifications_run()
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.current_org_id() is null or not app.has_permission('notifications.configure') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return app.notifications_generate(app.current_org_id());
end;
$$;
revoke execute on function public.notifications_run() from public, anon;
grant execute on function public.notifications_run() to authenticated;

-- Marcar como leídas (propias)
create or replace function public.notifications_mark_read(p_ids uuid[] default null)
returns int
language sql
security invoker
set search_path = ''
as $$
  with u as (
    update public.notifications set read_at = now()
     where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
    returning 1)
  select count(*)::int from u
$$;
revoke execute on function public.notifications_mark_read(uuid[]) from public, anon;
grant execute on function public.notifications_mark_read(uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- Seguridad
-- ---------------------------------------------------------------------
alter table public.soa_decisions enable row level security;
revoke all on public.soa_decisions from anon;
revoke truncate on public.soa_decisions from authenticated;
create policy soa_decisions_select on public.soa_decisions for select to authenticated
  using (organization_id = (select app.current_org_id()) and ((select app.has_permission('reports.read')) or (select app.has_permission('controls.read'))));
create policy soa_decisions_write on public.soa_decisions for all to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('controls.write')))
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('controls.write')));
create trigger soa_decisions_audit after insert or update or delete on public.soa_decisions
  for each row execute function app.audit_trigger();
create trigger soa_decisions_touch before update on public.soa_decisions
  for each row execute function app.touch_updated_at();

alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from anon;
revoke truncate, delete on public.notification_settings from authenticated;
create policy notification_settings_select on public.notification_settings for select to authenticated
  using (organization_id = (select app.current_org_id()));
create policy notification_settings_insert on public.notification_settings for insert to authenticated
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('notifications.configure')));
create policy notification_settings_update on public.notification_settings for update to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('notifications.configure')))
  with check (organization_id = (select app.current_org_id()));
create trigger notification_settings_audit after insert or update or delete on public.notification_settings
  for each row execute function app.audit_trigger();
create trigger notification_settings_touch before update on public.notification_settings
  for each row execute function app.touch_updated_at();

-- Bandeja: cada persona ve y marca solo las suyas; se crean solo desde la base
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_own_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and organization_id = (select app.current_org_id()));
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and organization_id = (select app.current_org_id()))
  with check (user_id = (select auth.uid()));

-- Configuración inicial para las organizaciones existentes
insert into public.notification_settings (organization_id) select id from public.organizations on conflict do nothing;

-- Tarea diaria 6:05 a. m. de Colombia (11:05 UTC) si pg_cron está disponible
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'grc-notificaciones';
    perform cron.schedule('grc-notificaciones', '5 11 * * *', 'select app.notifications_generate_all()');
  end if;
exception when others then
  raise notice 'pg_cron no disponible: %', sqlerrm;
end $$;
