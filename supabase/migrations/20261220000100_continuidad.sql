-- Continuidad del negocio (ISO 22301; ISO/IEC 27001:2022 5.29 y 5.30)
--  * BIA: análisis de impacto por proceso (impactos 1–5 por categoría, MTPD, RTO, RPO,
--    nivel mínimo de servicio, alternativas) y dependencias con verificación de brechas.
--  * Planes de continuidad (BCP, DRP, crisis, comunicaciones): procesos cubiertos,
--    estrategia, pasos por fase, árbol de contactos, aprobación y revisión.
--  * Pruebas de los planes con resultado, RTO logrado y hallazgos.
--  * Indicadores (continuity_summary) y avisos en las notificaciones.

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
insert into public.permissions (code, module, description, sort_order) values
  ('continuity.read',    'Continuidad', 'Consultar el BIA, los planes de continuidad y sus pruebas', 170),
  ('continuity.write',   'Continuidad', 'Elaborar el BIA, los planes de continuidad y registrar pruebas', 171),
  ('continuity.approve', 'Continuidad', 'Aprobar el BIA y los planes de continuidad', 172);

-- Roles existentes
insert into public.role_permissions (organization_id, role_id, permission_code)
select r.organization_id, r.id, p.code
  from public.roles r
  join public.permissions p on p.code like 'continuity.%'
 where (r.code in ('administrador', 'lider_sistema'))
    or (r.code in ('auditor', 'consulta') and p.code = 'continuity.read')
    or (r.code = 'responsable_area' and p.code in ('continuity.read', 'continuity.write'))
on conflict do nothing;

-- Roles de las organizaciones nuevas: el responsable de área también diligencia el BIA
create or replace function app.seed_system_roles(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role uuid;
begin
  insert into public.roles (organization_id, code, name, description, is_system)
  values (p_org, 'administrador', 'Administrador', 'Configura la plataforma, usuarios y roles', true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_code)
  select p_org, v_role, code from public.permissions;

  insert into public.roles (organization_id, code, name, description, is_system)
  values (p_org, 'lider_sistema', 'Líder de sistema', 'Implementa y mantiene los sistemas de gestión', true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_code)
  select p_org, v_role, code from public.permissions
   where code not in ('org.manage','users.manage','roles.manage','audits.lead','assets.self');

  insert into public.roles (organization_id, code, name, description, is_system)
  values (p_org, 'auditor', 'Auditor', 'Planea, ejecuta y reporta auditorías', true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_code)
  select p_org, v_role, code from public.permissions
   where code like '%.read'
      or code in ('audits.write','findings.write','reports.export');

  insert into public.roles (organization_id, code, name, description, is_system)
  values (p_org, 'responsable_area', 'Responsable de área', 'Ejecuta tareas del plan y cierra hallazgos', true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_code)
  select p_org, v_role, code from public.permissions
   where (code like '%.read' and code <> 'audit_log.read')
      or code in ('assets.write','documents.write','risks.write','plans.write','findings.write','gap.write','continuity.write');

  insert into public.roles (organization_id, code, name, description, is_system)
  values (p_org, 'consulta', 'Consulta', 'Solo lectura', true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_code)
  select p_org, v_role, code from public.permissions
   where code like '%.read' and code <> 'audit_log.read';

  insert into public.roles (organization_id, code, name, description, is_system)
  values (p_org, 'empleado', 'Empleado', 'Ve y actualiza los equipos que tiene asignados', true)
  returning id into v_role;
  insert into public.role_permissions (organization_id, role_id, permission_code)
  values (p_org, v_role, 'assets.self');
end;
$$;

-- ---------------------------------------------------------------------
-- BIA
-- ---------------------------------------------------------------------
create table public.bia_analyses (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  code             text not null,
  title            text not null check (length(trim(title)) between 3 and 200),
  scope            text check (scope is null or length(scope) <= 4000),
  notes            text check (notes is null or length(notes) <= 4000),
  status           text not null default 'borrador' check (status in ('borrador', 'aprobado', 'obsoleto')),
  approved_by      uuid,
  approved_at      timestamptz,
  next_review_on   date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, approved_by) references public.profiles(organization_id, id) on delete set null (approved_by)
);
create unique index bia_analyses_one_approved on public.bia_analyses(organization_id) where status = 'aprobado';

create table public.bia_processes (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations(id) on delete cascade,
  analysis_id          uuid not null,
  process_id           uuid not null,
  owner_id             uuid,
  owner_text           text check (owner_text is null or length(owner_text) <= 120),
  critical_activities  text check (critical_activities is null or length(critical_activities) <= 4000),
  impact_financial     smallint check (impact_financial between 1 and 5),
  impact_operational   smallint check (impact_operational between 1 and 5),
  impact_legal         smallint check (impact_legal between 1 and 5),
  impact_reputational  smallint check (impact_reputational between 1 and 5),
  impact_customer      smallint check (impact_customer between 1 and 5),
  impact_notes         text check (impact_notes is null or length(impact_notes) <= 4000),
  mtpd_hours           numeric(7, 1) check (mtpd_hours > 0 and mtpd_hours <= 8760),
  rto_hours            numeric(7, 1) check (rto_hours > 0 and rto_hours <= 8760),
  rpo_hours            numeric(7, 1) check (rpo_hours >= 0 and rpo_hours <= 8760),
  mbco                 text check (mbco is null or length(mbco) <= 2000),
  peak_periods         text check (peak_periods is null or length(peak_periods) <= 1000),
  min_staff            int check (min_staff between 0 and 100000),
  workaround           text check (workaround is null or length(workaround) <= 4000),
  status               text not null default 'pendiente' check (status in ('pendiente', 'diligenciado', 'validado')),
  validated_by         uuid,
  validated_at         timestamptz,
  max_impact           smallint generated always as (greatest(impact_financial, impact_operational, impact_legal,
                                                                impact_reputational, impact_customer)) stored,
  tier                 smallint generated always as (case when rto_hours is null then null when rto_hours <= 4 then 1
                                                          when rto_hours <= 24 then 2 when rto_hours <= 72 then 3 else 4 end) stored,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, id),
  unique (analysis_id, process_id),
  check (rto_hours is null or mtpd_hours is null or rto_hours <= mtpd_hours),
  check (status = 'pendiente' or (rto_hours is not null and mtpd_hours is not null and rpo_hours is not null
                                  and impact_financial is not null and impact_operational is not null and impact_legal is not null
                                  and impact_reputational is not null and impact_customer is not null)),
  foreign key (organization_id, analysis_id) references public.bia_analyses(organization_id, id) on delete cascade,
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete cascade,
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id) on delete set null (owner_id),
  foreign key (organization_id, validated_by) references public.profiles(organization_id, id) on delete set null (validated_by)
);
create index bia_processes_process_idx on public.bia_processes(process_id);

create table public.bia_dependencies (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  entry_id            uuid not null,
  kind                text not null check (kind in ('proceso', 'tipo_activo', 'activo', 'tercero', 'personal', 'otro')),
  process_id          uuid,
  asset_type_id       uuid,
  asset_id            uuid,
  third_party_id      uuid,
  name                text check (name is null or length(name) <= 200),
  required_rto_hours  numeric(7, 1) check (required_rto_hours > 0 and required_rto_hours <= 8760),
  notes               text check (notes is null or length(notes) <= 1000),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  check (case kind when 'proceso' then process_id is not null when 'tipo_activo' then asset_type_id is not null
                   when 'activo' then asset_id is not null when 'tercero' then third_party_id is not null
                   else coalesce(trim(name), '') <> '' end),
  foreign key (organization_id, entry_id) references public.bia_processes(organization_id, id) on delete cascade,
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete cascade,
  foreign key (organization_id, asset_type_id) references public.catalog_items(organization_id, id) on delete cascade,
  foreign key (organization_id, asset_id) references public.assets(organization_id, id) on delete cascade,
  foreign key (organization_id, third_party_id) references public.third_parties(organization_id, id) on delete cascade
);
create index bia_dependencies_entry_idx on public.bia_dependencies(entry_id);

-- ---------------------------------------------------------------------
-- Planes de continuidad
-- ---------------------------------------------------------------------
create table public.continuity_plans (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations(id) on delete cascade,
  code                 text not null,
  title                text not null check (length(trim(title)) between 3 and 200),
  plan_type            text not null default 'bcp' check (plan_type in ('bcp', 'drp', 'crisis', 'comunicaciones', 'otro')),
  objective            text check (objective is null or length(objective) <= 4000),
  scope                text check (scope is null or length(scope) <= 4000),
  activation_criteria  text check (activation_criteria is null or length(activation_criteria) <= 4000),
  strategy             text check (strategy is null or length(strategy) <= 8000),
  owner_id             uuid,
  owner_text           text check (owner_text is null or length(owner_text) <= 120),
  version_label        text not null default '1.0' check (length(version_label) between 1 and 20),
  status               text not null default 'borrador' check (status in ('borrador', 'aprobado', 'obsoleto')),
  approved_by          uuid,
  approved_at          timestamptz,
  next_review_on       date,
  document_id          uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id) on delete set null (owner_id),
  foreign key (organization_id, approved_by) references public.profiles(organization_id, id) on delete set null (approved_by),
  foreign key (organization_id, document_id) references public.documents(organization_id, id) on delete set null (document_id)
);

create table public.continuity_plan_processes (
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  plan_id          uuid not null,
  process_id       uuid not null,
  primary key (plan_id, process_id),
  foreign key (organization_id, plan_id) references public.continuity_plans(organization_id, id) on delete cascade,
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete cascade
);
create index continuity_plan_processes_process_idx on public.continuity_plan_processes(process_id);

create table public.continuity_plan_steps (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  plan_id          uuid not null,
  phase            text not null check (phase in ('activacion', 'respuesta', 'recuperacion', 'restauracion', 'retorno')),
  sort_order       int not null default 0,
  action           text not null check (length(trim(action)) between 3 and 2000),
  responsible      text check (responsible is null or length(responsible) <= 200),
  target_hours     numeric(7, 1) check (target_hours >= 0 and target_hours <= 8760),
  resources        text check (resources is null or length(resources) <= 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, plan_id) references public.continuity_plans(organization_id, id) on delete cascade
);
create index continuity_plan_steps_plan_idx on public.continuity_plan_steps(plan_id, phase, sort_order);

create table public.continuity_plan_contacts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  plan_id          uuid not null,
  role             text not null default 'equipo' check (role in ('lider', 'suplente', 'equipo', 'proveedor', 'autoridad', 'otro')),
  profile_id       uuid,
  name             text check (name is null or length(name) <= 120),
  responsibility   text check (responsibility is null or length(responsibility) <= 500),
  phone            text check (phone is null or length(phone) <= 40),
  email            text check (email is null or length(email) <= 200),
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  check (profile_id is not null or coalesce(trim(name), '') <> ''),
  foreign key (organization_id, plan_id) references public.continuity_plans(organization_id, id) on delete cascade,
  foreign key (organization_id, profile_id) references public.profiles(organization_id, id) on delete cascade
);
create index continuity_plan_contacts_plan_idx on public.continuity_plan_contacts(plan_id);

-- ---------------------------------------------------------------------
-- Pruebas
-- ---------------------------------------------------------------------
create table public.continuity_exercises (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  plan_id             uuid not null,
  code                text not null,
  exercise_type       text not null default 'escritorio' check (exercise_type in ('escritorio', 'simulacion', 'funcional', 'completa')),
  scenario            text not null check (length(trim(scenario)) between 3 and 2000),
  objectives          text check (objectives is null or length(objectives) <= 4000),
  planned_on          date not null,
  executed_on         date,
  status              text not null default 'planificada' check (status in ('planificada', 'ejecutada', 'cancelada')),
  result              text check (result in ('exitosa', 'con_observaciones', 'fallida')),
  rto_target_hours    numeric(7, 1) check (rto_target_hours > 0),
  rto_achieved_hours  numeric(7, 1) check (rto_achieved_hours >= 0),
  participants        text check (participants is null or length(participants) <= 2000),
  lessons             text check (lessons is null or length(lessons) <= 8000),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  check (status <> 'ejecutada' or (executed_on is not null and result is not null)),
  foreign key (organization_id, plan_id) references public.continuity_plans(organization_id, id) on delete cascade
);
create index continuity_exercises_plan_idx on public.continuity_exercises(plan_id, planned_on);

-- Hallazgos de las pruebas
alter table public.findings drop constraint findings_source_check;
alter table public.findings add constraint findings_source_check
  check (source in ('auditoria', 'incidente', 'revision_direccion', 'autoevaluacion', 'queja', 'tercero', 'continuidad', 'otro'));
alter table public.findings add column exercise_id uuid;
alter table public.findings add constraint findings_exercise_fkey foreign key (organization_id, exercise_id)
  references public.continuity_exercises(organization_id, id) on delete set null (exercise_id);
create index findings_exercise_idx on public.findings(exercise_id);

-- ---------------------------------------------------------------------
-- Códigos: BIA-AAAA-NN · BCP-NNN · PRU-AAAA-NN
-- ---------------------------------------------------------------------
create or replace function app.continuity_codes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year text := to_char(current_date, 'YYYY');
  v_n    int;
begin
  if coalesce(new.code, '') <> '' then
    return new;
  end if;
  if tg_table_name = 'bia_analyses' then
    select coalesce(max(substring(code from '^BIA-\d{4}-(\d+)$')::int), 0) + 1 into v_n
      from public.bia_analyses where organization_id = new.organization_id and code like 'BIA-' || v_year || '-%';
    new.code := 'BIA-' || v_year || '-' || lpad(v_n::text, 2, '0');
  elsif tg_table_name = 'continuity_plans' then
    select coalesce(max(substring(code from '^BCP-(\d+)$')::int), 0) + 1 into v_n
      from public.continuity_plans where organization_id = new.organization_id;
    new.code := 'BCP-' || lpad(v_n::text, 3, '0');
  else
    select coalesce(max(substring(code from '^PRU-\d{4}-(\d+)$')::int), 0) + 1 into v_n
      from public.continuity_exercises where organization_id = new.organization_id and code like 'PRU-' || v_year || '-%';
    new.code := 'PRU-' || v_year || '-' || lpad(v_n::text, 2, '0');
  end if;
  return new;
end;
$$;
revoke execute on function app.continuity_codes() from public, anon;
create trigger bia_analyses_code before insert on public.bia_analyses for each row execute function app.continuity_codes();
create trigger continuity_plans_code before insert on public.continuity_plans for each row execute function app.continuity_codes();
create trigger continuity_exercises_code before insert on public.continuity_exercises for each row execute function app.continuity_codes();

-- ---------------------------------------------------------------------
-- Estados: la aprobación solo por función; un cambio de contenido en algo
-- aprobado lo devuelve a borrador (requiere nueva aprobación).
-- ---------------------------------------------------------------------
create or replace function app.continuity_approval_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.continuity_sys', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'borrador'; new.approved_by := null; new.approved_at := null;
    return new;
  end if;
  if old.status = 'obsoleto' then
    raise exception 'Este documento está obsoleto y ya no cambia' using errcode = '23514';
  end if;
  new.code := old.code;
  if old.status = 'aprobado' then
    new.status := 'borrador'; new.approved_by := null; new.approved_at := null;
  else
    new.status := old.status; new.approved_by := old.approved_by; new.approved_at := old.approved_at;
  end if;
  return new;
end;
$$;
revoke execute on function app.continuity_approval_guard() from public, anon;
create trigger bia_analyses_guard before insert or update on public.bia_analyses
  for each row execute function app.continuity_approval_guard();
create trigger continuity_plans_guard before insert or update on public.continuity_plans
  for each row execute function app.continuity_approval_guard();

-- Cambios en el detalle (procesos del BIA, dependencias, pasos, contactos, procesos del plan)
create or replace function app.continuity_child_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent uuid;
  v_status text;
begin
  if coalesce(current_setting('app.continuity_sys', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_table_name in ('bia_processes') then
    v_parent := coalesce(new.analysis_id, old.analysis_id);
    select status into v_status from public.bia_analyses where id = v_parent;
  elsif tg_table_name = 'bia_dependencies' then
    select b.analysis_id, a.status into v_parent, v_status
      from public.bia_processes b join public.bia_analyses a on a.id = b.analysis_id
     where b.id = coalesce(new.entry_id, old.entry_id);
  else
    v_parent := coalesce(new.plan_id, old.plan_id);
    select status into v_status from public.continuity_plans where id = v_parent;
  end if;
  if v_status = 'obsoleto' and tg_op <> 'DELETE' then
    raise exception 'Este documento está obsoleto y ya no cambia' using errcode = '23514';
  end if;
  if v_status = 'aprobado' then
    if tg_table_name in ('bia_processes', 'bia_dependencies') then
      update public.bia_analyses set updated_at = now() where id = v_parent;
    else
      update public.continuity_plans set updated_at = now() where id = v_parent;
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
revoke execute on function app.continuity_child_change() from public, anon;
create trigger bia_processes_change before insert or update or delete on public.bia_processes
  for each row execute function app.continuity_child_change();
create trigger bia_dependencies_change before insert or update or delete on public.bia_dependencies
  for each row execute function app.continuity_child_change();
create trigger continuity_plan_processes_change before insert or update or delete on public.continuity_plan_processes
  for each row execute function app.continuity_child_change();
create trigger continuity_plan_steps_change before insert or update or delete on public.continuity_plan_steps
  for each row execute function app.continuity_child_change();
create trigger continuity_plan_contacts_change before insert or update or delete on public.continuity_plan_contacts
  for each row execute function app.continuity_child_change();

-- La validación de un proceso del BIA solo por función
create or replace function app.bia_processes_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.continuity_sys', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.analysis_id := old.analysis_id; new.process_id := old.process_id;
  end if;
  -- Diligenciado cuando tiene impactos y tiempos; cualquier cambio quita la validación
  new.status := case when new.rto_hours is not null and new.mtpd_hours is not null and new.rpo_hours is not null
                          and new.impact_financial is not null and new.impact_operational is not null and new.impact_legal is not null
                          and new.impact_reputational is not null and new.impact_customer is not null
                     then 'diligenciado' else 'pendiente' end;
  new.validated_by := null; new.validated_at := null;
  return new;
end;
$$;
revoke execute on function app.bia_processes_guard() from public, anon;
create trigger bia_processes_guard before insert or update on public.bia_processes
  for each row execute function app.bia_processes_guard();

-- ---------------------------------------------------------------------
-- Funciones
-- ---------------------------------------------------------------------
-- Validar un proceso del BIA (otra persona distinta del responsable que lo diligenció)
create or replace function public.bia_validate_process(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bia_processes;
begin
  if app.current_org_id() is null or not app.has_permission('continuity.approve') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into b from public.bia_processes where id = p_id and organization_id = app.current_org_id();
  if b.id is null then
    raise exception 'Proceso del BIA no encontrado' using errcode = 'P0002';
  end if;
  if b.status = 'pendiente' then
    raise exception 'Completa impactos, MTPD, RTO y RPO antes de validar' using errcode = '23514';
  end if;
  perform set_config('app.continuity_sys', 'on', true);
  update public.bia_processes set status = 'validado', validated_by = auth.uid(), validated_at = now() where id = p_id;
  perform set_config('app.continuity_sys', 'off', true);
end;
$$;
revoke execute on function public.bia_validate_process(uuid) from public, anon;
grant execute on function public.bia_validate_process(uuid) to authenticated;

-- Aprobar el BIA: todos los procesos validados; el BIA aprobado anterior queda obsoleto
create or replace function public.bia_approve(p_id uuid, p_months int default 12)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_org_id();
  a       public.bia_analyses;
  v_total int;
  v_ok    int;
begin
  if v_org is null or not app.has_permission('continuity.approve') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into a from public.bia_analyses where id = p_id and organization_id = v_org;
  if a.id is null then
    raise exception 'BIA no encontrado' using errcode = 'P0002';
  end if;
  if a.status <> 'borrador' then
    raise exception 'Solo se aprueba un BIA en borrador' using errcode = '23514';
  end if;
  select count(*), count(*) filter (where status = 'validado') into v_total, v_ok from public.bia_processes where analysis_id = p_id;
  if v_total = 0 then
    raise exception 'El BIA no tiene procesos' using errcode = '23514';
  end if;
  if v_ok < v_total then
    raise exception 'Faltan % proceso(s) por validar', v_total - v_ok using errcode = '23514';
  end if;
  perform set_config('app.continuity_sys', 'on', true);
  update public.bia_analyses set status = 'obsoleto' where organization_id = v_org and status = 'aprobado';
  update public.bia_analyses
     set status = 'aprobado', approved_by = auth.uid(), approved_at = now(),
         next_review_on = current_date + make_interval(months => greatest(1, least(coalesce(p_months, 12), 36)))
   where id = p_id;
  perform set_config('app.continuity_sys', 'off', true);
end;
$$;
revoke execute on function public.bia_approve(uuid, int) from public, anon;
grant execute on function public.bia_approve(uuid, int) to authenticated;

-- Nueva versión de un BIA (copia procesos y dependencias en un borrador)
create or replace function public.bia_new_version(p_id uuid, p_title text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  a     public.bia_analyses;
  v_new uuid;
begin
  if v_org is null or not app.has_permission('continuity.write') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into a from public.bia_analyses where id = p_id and organization_id = v_org;
  if a.id is null then
    raise exception 'BIA no encontrado' using errcode = 'P0002';
  end if;
  insert into public.bia_analyses (organization_id, title, scope, notes)
  values (v_org, coalesce(nullif(trim(coalesce(p_title, '')), ''), a.title), a.scope, a.notes)
  returning id into v_new;
  create temp table _bmap (old_id uuid, new_id uuid) on commit drop;
  with src as (
    select b.*, gen_random_uuid() as nid from public.bia_processes b where b.analysis_id = p_id
  ), ins as (
    insert into public.bia_processes (id, organization_id, analysis_id, process_id, owner_id, owner_text, critical_activities,
                                      impact_financial, impact_operational, impact_legal, impact_reputational, impact_customer,
                                      impact_notes, mtpd_hours, rto_hours, rpo_hours, mbco, peak_periods, min_staff, workaround)
    select nid, v_org, v_new, process_id, owner_id, owner_text, critical_activities,
           impact_financial, impact_operational, impact_legal, impact_reputational, impact_customer,
           impact_notes, mtpd_hours, rto_hours, rpo_hours, mbco, peak_periods, min_staff, workaround
      from src
    returning id
  )
  insert into _bmap select s.id, s.nid from src s;
  insert into public.bia_dependencies (organization_id, entry_id, kind, process_id, asset_type_id, asset_id, third_party_id,
                                       name, required_rto_hours, notes)
  select v_org, m.new_id, d.kind, d.process_id, d.asset_type_id, d.asset_id, d.third_party_id, d.name, d.required_rto_hours, d.notes
    from public.bia_dependencies d join _bmap m on m.old_id = d.entry_id;
  return v_new;
end;
$$;
revoke execute on function public.bia_new_version(uuid, text) from public, anon;
grant execute on function public.bia_new_version(uuid, text) to authenticated;

-- Aprobar un plan: líder y al menos un paso de activación y uno de recuperación
create or replace function public.continuity_plan_approve(p_id uuid, p_months int default 12)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  p     public.continuity_plans;
begin
  if v_org is null or not app.has_permission('continuity.approve') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into p from public.continuity_plans where id = p_id and organization_id = v_org;
  if p.id is null then
    raise exception 'Plan no encontrado' using errcode = 'P0002';
  end if;
  if p.status <> 'borrador' then
    raise exception 'Solo se aprueba un plan en borrador' using errcode = '23514';
  end if;
  if not exists (select 1 from public.continuity_plan_contacts where plan_id = p_id and role = 'lider') then
    raise exception 'Asigna el líder del plan en el árbol de contactos' using errcode = '23514';
  end if;
  if not exists (select 1 from public.continuity_plan_steps where plan_id = p_id and phase = 'activacion')
     or not exists (select 1 from public.continuity_plan_steps where plan_id = p_id and phase in ('recuperacion', 'respuesta')) then
    raise exception 'El plan necesita pasos de activación y de respuesta o recuperación' using errcode = '23514';
  end if;
  if coalesce(trim(p.activation_criteria), '') = '' then
    raise exception 'Escribe los criterios de activación del plan' using errcode = '23514';
  end if;
  perform set_config('app.continuity_sys', 'on', true);
  update public.continuity_plans
     set status = 'aprobado', approved_by = auth.uid(), approved_at = now(),
         next_review_on = current_date + make_interval(months => greatest(1, least(coalesce(p_months, 12), 36)))
   where id = p_id;
  perform set_config('app.continuity_sys', 'off', true);
end;
$$;
revoke execute on function public.continuity_plan_approve(uuid, int) from public, anon;
grant execute on function public.continuity_plan_approve(uuid, int) to authenticated;

create or replace function public.continuity_plan_retire(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.current_org_id() is null or not app.has_permission('continuity.approve') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  perform set_config('app.continuity_sys', 'on', true);
  update public.continuity_plans set status = 'obsoleto' where id = p_id and organization_id = app.current_org_id() and status <> 'obsoleto';
  if not found then
    perform set_config('app.continuity_sys', 'off', true);
    raise exception 'Plan no encontrado o ya obsoleto' using errcode = '23514';
  end if;
  perform set_config('app.continuity_sys', 'off', true);
end;
$$;
revoke execute on function public.continuity_plan_retire(uuid) from public, anon;
grant execute on function public.continuity_plan_retire(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Brechas de dependencias del BIA vigente (o del borrador más reciente):
--  * proceso del que depende con RTO mayor al requerido
--  * tercero sin contrato vigente con cláusula de continuidad
-- ---------------------------------------------------------------------
create or replace function public.bia_current_id()
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select id from public.bia_analyses where organization_id = app.current_org_id() and status <> 'obsoleto'
   order by (status = 'aprobado') desc, created_at desc limit 1
$$;
revoke execute on function public.bia_current_id() from public, anon;
grant execute on function public.bia_current_id() to authenticated;

create or replace view public.bia_dependency_gaps
with (security_invoker = true) as
select d.id as dependency_id, d.organization_id, b.analysis_id, b.id as entry_id, b.process_id, d.kind,
       coalesce(d.required_rto_hours, b.rto_hours) as required_rto_hours,
       case d.kind
         when 'proceso' then (select x.rto_hours from public.bia_processes x where x.analysis_id = b.analysis_id and x.process_id = d.process_id)
       end as dependency_rto_hours,
       case
         when d.kind = 'proceso' and not exists (select 1 from public.bia_processes x where x.analysis_id = b.analysis_id and x.process_id = d.process_id)
           then 'El proceso del que depende no está en el BIA'
         when d.kind = 'proceso' and (select x.rto_hours from public.bia_processes x where x.analysis_id = b.analysis_id and x.process_id = d.process_id)
                                     > coalesce(d.required_rto_hours, b.rto_hours)
           then 'El proceso del que depende se recupera después del tiempo requerido'
         when d.kind = 'tercero' and not exists (select 1 from public.third_party_contracts c where c.party_id = d.third_party_id and c.active
                                                   and (c.end_on is null or c.end_on >= current_date)
                                                   and coalesce((c.clauses ->> 'continuidad')::boolean, false))
           then 'El tercero no tiene contrato vigente con cláusula de continuidad'
       end as gap
  from public.bia_dependencies d
  join public.bia_processes b on b.id = d.entry_id;

-- ---------------------------------------------------------------------
-- Indicadores de continuidad
-- ---------------------------------------------------------------------
create or replace function public.continuity_summary()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_org  uuid := app.current_org_id();
  v_bia  public.bia_analyses;
  v_out  jsonb;
begin
  if v_org is null or not app.has_permission('continuity.read') then
    return null;
  end if;
  select * into v_bia from public.bia_analyses where id = public.bia_current_id();
  select jsonb_build_object(
    'bia', case when v_bia.id is null then null else jsonb_build_object(
      'id', v_bia.id, 'codigo', v_bia.code, 'estado', v_bia.status, 'aprobado', v_bia.approved_at,
      'proxima_revision', v_bia.next_review_on, 'revision_vencida', v_bia.next_review_on < current_date) end,
    'procesos_bia', (select count(*) from public.bia_processes where analysis_id = v_bia.id),
    'procesos_pendientes', (select count(*) from public.bia_processes where analysis_id = v_bia.id and status = 'pendiente'),
    'procesos_validados', (select count(*) from public.bia_processes where analysis_id = v_bia.id and status = 'validado'),
    'por_nivel', coalesce((select jsonb_object_agg(tier, n) from (
        select tier, count(*) n from public.bia_processes where analysis_id = v_bia.id and tier is not null group by 1) s), '{}'::jsonb),
    'criticos', (select count(*) from public.bia_processes where analysis_id = v_bia.id and tier <= 2),
    'criticos_sin_plan', (select count(*) from public.bia_processes b
                           where b.analysis_id = v_bia.id and b.tier <= 2
                             and not exists (select 1 from public.continuity_plan_processes pp
                                              join public.continuity_plans p on p.id = pp.plan_id
                                             where pp.process_id = b.process_id and p.status = 'aprobado')),
    'brechas_dependencias', (select count(*) from public.bia_dependency_gaps g where g.analysis_id = v_bia.id and g.gap is not null),
    'procesos_maestro_criticos_sin_bia', (select count(*) from public.processes pr
                                           where pr.organization_id = v_org and pr.active and pr.criticality >= 4
                                             and not exists (select 1 from public.bia_processes b where b.analysis_id = v_bia.id and b.process_id = pr.id)),
    'planes', (select count(*) from public.continuity_plans where status <> 'obsoleto'),
    'planes_aprobados', (select count(*) from public.continuity_plans where status = 'aprobado'),
    'planes_revision_vencida', (select count(*) from public.continuity_plans where status = 'aprobado' and next_review_on < current_date),
    'planes_sin_prueba_12m', (select count(*) from public.continuity_plans p where p.status = 'aprobado'
                                and not exists (select 1 from public.continuity_exercises e where e.plan_id = p.id and e.status = 'ejecutada'
                                                  and e.executed_on >= current_date - interval '12 months')),
    'pruebas_anio', (select count(*) from public.continuity_exercises where status <> 'cancelada'
                       and extract(year from planned_on) = extract(year from current_date)),
    'pruebas_ejecutadas_anio', (select count(*) from public.continuity_exercises where status = 'ejecutada'
                                  and extract(year from executed_on) = extract(year from current_date)),
    'pruebas_atrasadas', (select count(*) from public.continuity_exercises where status = 'planificada' and planned_on < current_date),
    'pruebas_fallidas_12m', (select count(*) from public.continuity_exercises where status = 'ejecutada' and result = 'fallida'
                               and executed_on >= current_date - interval '12 months'),
    'rto_incumplido_12m', (select count(*) from public.continuity_exercises where status = 'ejecutada'
                             and rto_achieved_hours > rto_target_hours and executed_on >= current_date - interval '12 months')
  ) into v_out;
  return v_out;
end;
$$;
revoke execute on function public.continuity_summary() from public, anon;
grant execute on function public.continuity_summary() to authenticated;

-- ---------------------------------------------------------------------
-- Notificaciones de continuidad
-- ---------------------------------------------------------------------
alter table public.notification_settings drop constraint notification_settings_kinds_check;
alter table public.notification_settings add constraint notification_settings_kinds_check
  check (kinds <@ array['accion', 'hallazgo', 'verificacion', 'documento', 'politica', 'revision_documento', 'tercero',
                        'contrato', 'auditoria', 'continuidad']);
alter table public.notification_settings alter column kinds set default
  array['accion', 'hallazgo', 'verificacion', 'documento', 'politica', 'revision_documento', 'tercero', 'contrato', 'auditoria', 'continuidad'];
update public.notification_settings set kinds = kinds || array['continuidad'] where not ('continuidad' = any(kinds));

create or replace function app.notifications_extra(p_org uuid, p_kinds text[], p_soon date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not ('continuidad' = any(p_kinds)) then
    return;
  end if;
  -- Revisión de planes aprobados (responsable)
  insert into _nt
  select p.owner_id, 'continuidad', left('Revisión del plan de continuidad ' || p.code || ' · ' || p.title, 300),
         'Revisar antes del ' || to_char(p.next_review_on, 'YYYY-MM-DD'), '/continuidad/planes/' || p.id,
         'bcp_revision:' || p.id || ':' || p.next_review_on
    from public.continuity_plans p
   where p.organization_id = p_org and p.status = 'aprobado' and p.owner_id is not null and p.next_review_on <= p_soon;
  -- Pruebas próximas o atrasadas (responsable del plan)
  insert into _nt
  select p.owner_id, 'continuidad',
         left(case when e.planned_on < current_date then 'Prueba de continuidad atrasada: ' else 'Prueba de continuidad próxima: ' end
              || e.code || ' · ' || p.title, 300),
         'Programada para el ' || to_char(e.planned_on, 'YYYY-MM-DD'), '/continuidad/pruebas/' || e.id,
         'prueba:' || e.id || ':' || e.planned_on || ':' || case when e.planned_on < current_date then 'v' else 'p' end
    from public.continuity_exercises e join public.continuity_plans p on p.id = e.plan_id
   where e.organization_id = p_org and e.status = 'planificada' and p.owner_id is not null and e.planned_on <= p_soon;
  -- Revisión del BIA aprobado (quien aprueba)
  insert into _nt
  select u, 'continuidad', left('Revisión del BIA ' || a.code || ' · ' || a.title, 300),
         'Revisar antes del ' || to_char(a.next_review_on, 'YYYY-MM-DD'), '/continuidad/bia/' || a.id,
         'bia_revision:' || a.id || ':' || a.next_review_on
    from public.bia_analyses a
    cross join lateral app.users_with_permission(p_org, 'continuity.approve') u
   where a.organization_id = p_org and a.status = 'aprobado' and a.next_review_on <= p_soon;
  -- Procesos del BIA por diligenciar (responsable del proceso en el BIA)
  insert into _nt
  select b.owner_id, 'continuidad', left('Diligencia el BIA del proceso ' || pr.name, 300),
         'Impactos, MTPD, RTO, RPO y dependencias', '/continuidad/bia/proceso/' || b.id, 'bia_pendiente:' || b.id
    from public.bia_processes b
    join public.bia_analyses a on a.id = b.analysis_id
    join public.processes pr on pr.id = b.process_id
   where b.organization_id = p_org and a.status = 'borrador' and b.status = 'pendiente' and b.owner_id is not null;
end;
$$;
revoke execute on function app.notifications_extra(uuid, text[], date) from public, anon;

-- ---------------------------------------------------------------------
-- Seguridad, auditoría y fechas de actualización
-- ---------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in select * from (values
      ('bia_analyses', true), ('bia_processes', true), ('bia_dependencies', true), ('continuity_plans', true),
      ('continuity_plan_processes', false), ('continuity_plan_steps', true), ('continuity_plan_contacts', true),
      ('continuity_exercises', true)
    ) as v(tbl, touch) loop
    execute format('alter table public.%I enable row level security', t.tbl);
    execute format('revoke all on public.%I from anon', t.tbl);
    execute format('revoke truncate on public.%I from authenticated', t.tbl);
    execute format($p$create policy %I on public.%I for select to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission('continuity.read')))$p$,
                   t.tbl || '_select', t.tbl);
    execute format($p$create policy %I on public.%I for insert to authenticated
                     with check (organization_id = (select app.current_org_id()) and (select app.has_permission('continuity.write')))$p$,
                   t.tbl || '_insert', t.tbl);
    execute format($p$create policy %I on public.%I for update to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission('continuity.write')))
                     with check (organization_id = (select app.current_org_id()))$p$,
                   t.tbl || '_update', t.tbl);
    execute format($p$create policy %I on public.%I for delete to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission('continuity.write')))$p$,
                   t.tbl || '_delete', t.tbl);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()',
                   t.tbl || '_audit', t.tbl);
    if t.touch then
      execute format('create trigger %I before update on public.%I for each row execute function app.touch_updated_at()',
                     t.tbl || '_touch', t.tbl);
    end if;
  end loop;
end $$;
-- Un BIA o un plan aprobado no se elimina (se vuelve obsoleto con uno nuevo)
create or replace function app.continuity_no_delete_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status in ('aprobado', 'obsoleto') then
    raise exception 'Un documento aprobado u obsoleto no se elimina' using errcode = '23514';
  end if;
  return old;
end;
$$;
revoke execute on function app.continuity_no_delete_approved() from public, anon;
create trigger bia_analyses_no_delete before delete on public.bia_analyses
  for each row execute function app.continuity_no_delete_approved();
create trigger continuity_plans_no_delete before delete on public.continuity_plans
  for each row execute function app.continuity_no_delete_approved();
