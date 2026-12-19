-- Fase 6 · Auditoría (ISO 19011) y acciones correctivas (ISO/IEC 27001 10.2)
--  * Programa anual de auditoría con aprobación.
--  * Auditorías: alcance, criterios (normas), procesos, equipo, fechas y estados.
--  * Lista de verificación desde los requisitos auditables de las normas.
--  * Hallazgos (de auditoría u otras fuentes): no conformidad mayor/menor,
--    observación, oportunidad de mejora; corrección, análisis de causa raíz,
--    acciones en el «Plan de acciones correctivas» y verificación de eficacia.

-- ---------------------------------------------------------------------
-- Programa de auditoría
-- ---------------------------------------------------------------------
create table public.audit_programs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  year             int not null check (year between 2000 and 2100),
  title            text not null check (length(trim(title)) between 3 and 200),
  objectives       text check (objectives is null or length(objectives) <= 4000),
  scope            text check (scope is null or length(scope) <= 4000),
  criteria         text check (criteria is null or length(criteria) <= 2000),
  risks            text check (risks is null or length(risks) <= 4000),
  resources        text check (resources is null or length(resources) <= 2000),
  status           text not null default 'borrador' check (status in ('borrador', 'aprobado', 'cerrado')),
  approved_by      uuid,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, year),
  foreign key (organization_id, approved_by) references public.profiles(organization_id, id) on delete set null (approved_by)
);

-- ---------------------------------------------------------------------
-- Auditorías
-- ---------------------------------------------------------------------
create table public.audits (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  program_id       uuid,
  code             text not null,
  title            text not null check (length(trim(title)) between 3 and 200),
  audit_type       text not null default 'interna' check (audit_type in ('interna', 'externa', 'certificacion', 'seguimiento', 'tercero')),
  method           text not null default 'presencial' check (method in ('presencial', 'remota', 'mixta')),
  objective        text check (objective is null or length(objective) <= 4000),
  scope            text check (scope is null or length(scope) <= 4000),
  criteria         text check (criteria is null or length(criteria) <= 2000),
  third_party_id   uuid,
  planned_start    date,
  planned_end      date,
  actual_start     date,
  actual_end       date,
  status           text not null default 'planificada'
                   check (status in ('planificada', 'en_ejecucion', 'informe', 'cerrada', 'cancelada')),
  conclusion       text check (conclusion is null or length(conclusion) <= 8000),
  strengths        text check (strengths is null or length(strengths) <= 4000),
  report_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  check (planned_end is null or planned_start is null or planned_end >= planned_start),
  foreign key (organization_id, program_id) references public.audit_programs(organization_id, id) on delete set null (program_id),
  foreign key (organization_id, third_party_id) references public.third_parties(organization_id, id) on delete set null (third_party_id)
);
create index audits_program_idx on public.audits(program_id);
create index audits_status_idx on public.audits(organization_id, status, planned_start);

create table public.audit_frameworks (
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  audit_id         uuid not null,
  framework_id     uuid not null,
  primary key (audit_id, framework_id),
  foreign key (organization_id, audit_id) references public.audits(organization_id, id) on delete cascade,
  foreign key (organization_id, framework_id) references public.frameworks(organization_id, id) on delete cascade
);

create table public.audit_processes (
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  audit_id         uuid not null,
  process_id       uuid not null,
  primary key (audit_id, process_id),
  foreign key (organization_id, audit_id) references public.audits(organization_id, id) on delete cascade,
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete cascade
);
create index audit_processes_process_idx on public.audit_processes(process_id);

create table public.audit_team (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  audit_id         uuid not null,
  profile_id       uuid,
  member_text      text check (member_text is null or length(member_text) <= 120),
  role             text not null default 'auditor' check (role in ('lider', 'auditor', 'experto', 'observador')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  check (profile_id is not null or coalesce(trim(member_text), '') <> ''),
  foreign key (organization_id, audit_id) references public.audits(organization_id, id) on delete cascade,
  foreign key (organization_id, profile_id) references public.profiles(organization_id, id) on delete cascade
);
create index audit_team_audit_idx on public.audit_team(audit_id);
create unique index audit_team_profile_idx on public.audit_team(audit_id, profile_id) where profile_id is not null;
create unique index audit_team_leader_idx on public.audit_team(audit_id) where role = 'lider';

-- Lista de verificación
create table public.audit_items (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  audit_id         uuid not null,
  requirement_id   uuid,
  process_id       uuid,
  clause           text check (clause is null or length(clause) <= 30),
  topic            text not null check (length(trim(topic)) between 2 and 1000),
  result           text check (result in ('conforme', 'no_conforme', 'observacion', 'oportunidad', 'no_aplica')),
  evidence         text check (evidence is null or length(evidence) <= 4000),
  auditor_id       uuid,
  sort_key         text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, audit_id) references public.audits(organization_id, id) on delete cascade,
  foreign key (organization_id, requirement_id) references public.requirements(organization_id, id) on delete set null (requirement_id),
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete set null (process_id),
  foreign key (organization_id, auditor_id) references public.profiles(organization_id, id) on delete set null (auditor_id)
);
create index audit_items_audit_idx on public.audit_items(audit_id, sort_key);
create unique index audit_items_req_idx on public.audit_items(audit_id, requirement_id) where requirement_id is not null;

-- ---------------------------------------------------------------------
-- Hallazgos
-- ---------------------------------------------------------------------
create table public.findings (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  code                text not null,
  audit_id            uuid,
  item_id             uuid,
  source              text not null default 'auditoria'
                      check (source in ('auditoria', 'incidente', 'revision_direccion', 'autoevaluacion', 'queja', 'tercero', 'otro')),
  finding_type        text not null default 'nc_menor' check (finding_type in ('nc_mayor', 'nc_menor', 'observacion', 'oportunidad')),
  title               text not null check (length(trim(title)) between 3 and 300),
  description         text check (description is null or length(description) <= 4000),
  criterion           text check (criterion is null or length(criterion) <= 1000),
  evidence            text check (evidence is null or length(evidence) <= 4000),
  requirement_id      uuid,
  process_id          uuid,
  owner_id            uuid,
  owner_text          text check (owner_text is null or length(owner_text) <= 120),
  detected_on         date not null default current_date,
  due_on              date,
  status              text not null default 'abierto'
                      check (status in ('abierto', 'en_tratamiento', 'por_verificar', 'cerrado', 'anulado')),
  correction          text check (correction is null or length(correction) <= 4000),
  root_cause_method   text check (root_cause_method in ('cinco_porques', 'ishikawa', 'lluvia_ideas', 'otro')),
  analysis            jsonb not null default '[]'::jsonb check (jsonb_typeof(analysis) = 'array'),
  root_cause          text check (root_cause is null or length(root_cause) <= 4000),
  similar_check       text check (similar_check is null or length(similar_check) <= 2000),
  verified_by         uuid,
  verified_at         timestamptz,
  effective           boolean,
  verification_notes  text check (verification_notes is null or length(verification_notes) <= 8000),
  closed_at           timestamptz,
  reopen_count        int not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, audit_id) references public.audits(organization_id, id) on delete set null (audit_id),
  foreign key (organization_id, item_id) references public.audit_items(organization_id, id) on delete set null (item_id),
  foreign key (organization_id, requirement_id) references public.requirements(organization_id, id) on delete set null (requirement_id),
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete set null (process_id),
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id) on delete set null (owner_id),
  foreign key (organization_id, verified_by) references public.profiles(organization_id, id) on delete set null (verified_by)
);
create index findings_audit_idx on public.findings(audit_id);
create index findings_status_idx on public.findings(organization_id, status);
create unique index findings_item_idx on public.findings(item_id) where item_id is not null;

alter table public.actions add column finding_id uuid;
alter table public.actions
  add constraint actions_finding_fkey foreign key (organization_id, finding_id)
      references public.findings(organization_id, id) on delete set null (finding_id);
create index actions_finding_idx on public.actions(finding_id);

-- ---------------------------------------------------------------------
-- Códigos: AUD-AAAA-NN y HAL-AAAA-NNN
-- ---------------------------------------------------------------------
create or replace function app.audit_codes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year text := to_char(current_date, 'YYYY');
  v_pre  text := case tg_table_name when 'audits' then 'AUD' else 'HAL' end;
  v_pad  int  := case tg_table_name when 'audits' then 2 else 3 end;
  v_n    int;
begin
  if coalesce(new.code, '') = '' then
    execute format('select coalesce(max(substring(code from %L)::int), 0) + 1 from public.%I where organization_id = $1 and code like $2',
                   '^' || v_pre || '-\d{4}-(\d+)$', tg_table_name)
      into v_n using new.organization_id, v_pre || '-' || v_year || '-%';
    new.code := v_pre || '-' || v_year || '-' || lpad(v_n::text, v_pad, '0');
  end if;
  return new;
end;
$$;
revoke execute on function app.audit_codes() from public, anon;
create trigger audits_code before insert on public.audits for each row execute function app.audit_codes();
create trigger findings_code before insert on public.findings for each row execute function app.audit_codes();

-- ---------------------------------------------------------------------
-- Reglas de estado (los campos de estado solo cambian por las funciones)
-- ---------------------------------------------------------------------
create or replace function app.audits_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.audit_sys', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.status := 'planificada'; new.report_at := null; new.actual_start := null; new.actual_end := null;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status in ('informe', 'cerrada') then
      raise exception 'Una auditoría con informe no se puede eliminar; cancélala' using errcode = '23514';
    end if;
    return old;
  end if;
  if old.status in ('cerrada', 'cancelada') then
    raise exception 'La auditoría está % y ya no cambia', old.status using errcode = '23514';
  end if;
  new.status := old.status; new.report_at := old.report_at; new.actual_start := old.actual_start;
  new.actual_end := old.actual_end; new.code := old.code;
  return new;
end;
$$;
revoke execute on function app.audits_guard() from public, anon;
create trigger audits_guard before insert or update or delete on public.audits
  for each row execute function app.audits_guard();

-- Lo que depende de la auditoría (equipo, normas, procesos, lista) no cambia cuando está cerrada
create or replace function app.audit_children_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status from public.audits where id = coalesce(new.audit_id, old.audit_id);
  if v_status in ('cerrada', 'cancelada') and coalesce(current_setting('app.audit_sys', true), '') <> 'on' then
    raise exception 'La auditoría está % y ya no cambia', v_status using errcode = '23514';
  end if;
  if tg_table_name = 'audit_items' and tg_op = 'UPDATE' then
    new.audit_id := old.audit_id;
  end if;
  return coalesce(new, old);
end;
$$;
revoke execute on function app.audit_children_guard() from public, anon;
create trigger audit_frameworks_guard before insert or update or delete on public.audit_frameworks
  for each row execute function app.audit_children_guard();
create trigger audit_processes_guard before insert or update or delete on public.audit_processes
  for each row execute function app.audit_children_guard();
create trigger audit_team_guard before insert or update or delete on public.audit_team
  for each row execute function app.audit_children_guard();
create trigger audit_items_guard before insert or update or delete on public.audit_items
  for each row execute function app.audit_children_guard();

create or replace function app.findings_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.audit_sys', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.status := 'abierto'; new.verified_by := null; new.verified_at := null; new.effective := null;
    new.verification_notes := null; new.closed_at := null; new.reopen_count := 0;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'abierto' or exists (select 1 from public.actions a where a.finding_id = old.id) then
      raise exception 'Solo se elimina un hallazgo abierto y sin acciones; si no procede, anúlalo' using errcode = '23514';
    end if;
    return old;
  end if;
  if old.status in ('cerrado', 'anulado') then
    raise exception 'El hallazgo está % y ya no cambia', old.status using errcode = '23514';
  end if;
  new.status := old.status; new.verified_by := old.verified_by; new.verified_at := old.verified_at;
  new.effective := old.effective; new.verification_notes := old.verification_notes; new.closed_at := old.closed_at;
  new.reopen_count := old.reopen_count; new.code := old.code;
  return new;
end;
$$;
revoke execute on function app.findings_guard() from public, anon;
create trigger findings_guard before insert or update or delete on public.findings
  for each row execute function app.findings_guard();

-- Estado del hallazgo según sus acciones:
--   sin acciones ⇒ abierto · acciones pendientes ⇒ en tratamiento
--   todas terminadas o canceladas (y alguna posterior a la última verificación) ⇒ por verificar
create or replace function app.finding_refresh(p_finding uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f        record;
  v_total  int;
  v_open   int;
  v_new    int;
  v_status text;
begin
  select id, status, verified_at into f from public.findings where id = p_finding;
  if f.id is null or f.status in ('cerrado', 'anulado') then
    return;
  end if;
  select count(*), count(*) filter (where status not in ('terminada', 'cancelada')),
         count(*) filter (where f.verified_at is null or created_at > f.verified_at)
    into v_total, v_open, v_new
    from public.actions where finding_id = p_finding;
  v_status := case when v_total = 0 then 'abierto'
                   when v_open > 0 or v_new = 0 then 'en_tratamiento'
                   else 'por_verificar' end;
  if v_status <> f.status then
    perform set_config('app.audit_sys', 'on', true);
    update public.findings set status = v_status where id = p_finding;
    perform set_config('app.audit_sys', 'off', true);
  end if;
end;
$$;
revoke execute on function app.finding_refresh(uuid) from public, anon;

create or replace function app.actions_finding_refresh()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.finding_id is not null then
    perform app.finding_refresh(old.finding_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.finding_id is not null then
    perform app.finding_refresh(new.finding_id);
  end if;
  return null;
end;
$$;
revoke execute on function app.actions_finding_refresh() from public, anon;
create trigger actions_finding_refresh after insert or update of status, finding_id or delete on public.actions
  for each row execute function app.actions_finding_refresh();

-- ---------------------------------------------------------------------
-- Funciones de la auditoría
-- ---------------------------------------------------------------------
-- Cambia el estado: planificada → en_ejecucion → informe → cerrada; cancelada desde cualquiera abierta
create or replace function public.audit_set_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_org_id();
  a         public.audits;
  v_pending int;
  v_items   int;
begin
  if v_org is null or not app.has_permission('audits.lead') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into a from public.audits where id = p_id and organization_id = v_org;
  if a.id is null then
    raise exception 'Auditoría no encontrada' using errcode = 'P0002';
  end if;
  if a.status in ('cerrada', 'cancelada') then
    raise exception 'La auditoría está % y ya no cambia', a.status using errcode = '23514';
  end if;
  if not ((a.status = 'planificada' and p_status = 'en_ejecucion')
       or (a.status = 'en_ejecucion' and p_status in ('informe', 'planificada'))
       or (a.status = 'informe' and p_status in ('cerrada', 'en_ejecucion'))
       or p_status = 'cancelada') then
    raise exception 'No se puede pasar de % a %', a.status, p_status using errcode = '23514';
  end if;
  if p_status = 'en_ejecucion' and a.status = 'planificada'
     and not exists (select 1 from public.audit_team where audit_id = p_id and role = 'lider') then
    raise exception 'Asigna el auditor líder antes de iniciar la ejecución' using errcode = '23514';
  end if;
  if p_status = 'informe' then
    select count(*), count(*) filter (where result is null) into v_items, v_pending from public.audit_items where audit_id = p_id;
    if v_items = 0 then
      raise exception 'La lista de verificación está vacía' using errcode = '23514';
    end if;
    if v_pending > 0 then
      raise exception 'Faltan % punto(s) de la lista de verificación por calificar', v_pending using errcode = '23514';
    end if;
  end if;
  if p_status = 'cerrada' then
    if coalesce(trim(a.conclusion), '') = '' then
      raise exception 'Escribe la conclusión del informe antes de cerrar' using errcode = '23514';
    end if;
    if exists (select 1 from public.audit_items i where i.audit_id = p_id
                and i.result in ('no_conforme', 'observacion', 'oportunidad')
                and not exists (select 1 from public.findings f where f.item_id = i.id)) then
      raise exception 'Hay resultados sin hallazgo registrado; usa «Registrar hallazgos»' using errcode = '23514';
    end if;
  end if;
  perform set_config('app.audit_sys', 'on', true);
  update public.audits
     set status = p_status,
         actual_start = case when p_status = 'en_ejecucion' then coalesce(actual_start, current_date) else actual_start end,
         actual_end = case when p_status = 'informe' then current_date when p_status = 'en_ejecucion' then null else actual_end end,
         report_at = case when p_status = 'cerrada' then now() else report_at end
   where id = p_id;
  perform set_config('app.audit_sys', 'off', true);
end;
$$;
revoke execute on function public.audit_set_status(uuid, text) from public, anon;
grant execute on function public.audit_set_status(uuid, text) to authenticated;

-- Lista de verificación: requisitos auditables (sin subrequisitos) de las normas de la auditoría
create or replace function public.audit_generate_items(p_audit uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  n     int;
begin
  if v_org is null or not (app.has_permission('audits.lead') or app.has_permission('audits.write')) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.audits where id = p_audit and organization_id = v_org and status in ('planificada', 'en_ejecucion')) then
    raise exception 'La auditoría no existe o ya no está en preparación o ejecución' using errcode = '23514';
  end if;
  if not exists (select 1 from public.audit_frameworks where audit_id = p_audit) then
    raise exception 'Elige al menos una norma como criterio de la auditoría' using errcode = '23514';
  end if;
  insert into public.audit_items (organization_id, audit_id, requirement_id, clause, topic, sort_key)
  select v_org, p_audit, r.id, r.clause, left(r.title || coalesce(E'\n' || nullif(r.evidence_guidance, ''), ''), 1000),
         f.code || ' ' || r.sort_key
    from public.audit_frameworks af
    join public.frameworks f on f.id = af.framework_id
    join public.requirements r on r.framework_id = af.framework_id
   where af.audit_id = p_audit and r.is_auditable
     and not exists (select 1 from public.requirements c where c.parent_id = r.id)
     and not exists (select 1 from public.audit_items i where i.audit_id = p_audit and i.requirement_id = r.id);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.audit_generate_items(uuid) from public, anon;
grant execute on function public.audit_generate_items(uuid) to authenticated;

-- Resultados con hallazgo ⇒ hallazgos (no conforme ⇒ NC menor; el líder puede pasarla a mayor)
create or replace function public.audit_raise_findings(p_audit uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  n     int;
begin
  if v_org is null or not app.has_permission('findings.write') or not app.has_permission('audits.read') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.audits where id = p_audit and organization_id = v_org and status in ('en_ejecucion', 'informe')) then
    raise exception 'Los hallazgos se registran durante la ejecución o el informe' using errcode = '23514';
  end if;
  insert into public.findings (organization_id, audit_id, item_id, source, finding_type, title, criterion, evidence,
                               requirement_id, process_id, detected_on)
  select v_org, p_audit, i.id, 'auditoria',
         case i.result when 'no_conforme' then 'nc_menor' when 'observacion' then 'observacion' else 'oportunidad' end,
         left(coalesce(i.clause || ' · ', '') || split_part(i.topic, E'\n', 1), 300),
         left(coalesce(fw.code || ' ' || r.clause || ' · ' || r.title, i.clause), 1000),
         i.evidence, i.requirement_id, i.process_id, current_date
    from public.audit_items i
    left join public.requirements r on r.id = i.requirement_id
    left join public.frameworks fw on fw.id = r.framework_id
   where i.audit_id = p_audit and i.result in ('no_conforme', 'observacion', 'oportunidad')
     and not exists (select 1 from public.findings f where f.item_id = i.id)
   order by i.sort_key;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.audit_raise_findings(uuid) from public, anon;
grant execute on function public.audit_raise_findings(uuid) to authenticated;

-- Aprobar el programa anual (quien lidera auditorías)
create or replace function public.audit_program_approve(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not app.has_permission('audits.lead') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.audit_programs set status = 'aprobado', approved_by = auth.uid(), approved_at = now()
   where id = p_id and organization_id = app.current_org_id() and status = 'borrador';
  if not found then
    raise exception 'El programa no existe o ya fue aprobado' using errcode = '23514';
  end if;
end;
$$;
revoke execute on function public.audit_program_approve(uuid) from public, anon;
grant execute on function public.audit_program_approve(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Funciones del hallazgo
-- ---------------------------------------------------------------------
-- Acción correctiva (o de mejora) en el «Plan de acciones correctivas»
create or replace function public.finding_add_action(p_finding uuid, p_title text, p_description text default null,
                                                     p_owner_id uuid default null, p_owner_text text default null,
                                                     p_due date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_org_id();
  f      public.findings;
  v_plan uuid;
  v_id   uuid;
begin
  if v_org is null or not app.has_permission('findings.write') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into f from public.findings where id = p_finding and organization_id = v_org;
  if f.id is null then
    raise exception 'Hallazgo no encontrado' using errcode = 'P0002';
  end if;
  if f.status in ('cerrado', 'anulado') then
    raise exception 'El hallazgo está % y ya no recibe acciones', f.status using errcode = '23514';
  end if;
  if f.finding_type in ('nc_mayor', 'nc_menor') and coalesce(trim(f.root_cause), '') = '' then
    raise exception 'Registra el análisis de causa raíz antes de definir la acción correctiva' using errcode = '23514';
  end if;
  if length(trim(coalesce(p_title, ''))) < 3 then
    raise exception 'Describe la acción' using errcode = '22023';
  end if;
  select id into v_plan from public.action_plans where organization_id = v_org and origin = 'auditoria' and status = 'abierto'
   order by created_at limit 1;
  if v_plan is null then
    insert into public.action_plans (organization_id, title, origin, description)
    values (v_org, 'Plan de acciones correctivas', 'auditoria',
            'Acciones para eliminar la causa de las no conformidades y atender observaciones y oportunidades de mejora.')
    returning id into v_plan;
  end if;
  insert into public.actions (organization_id, plan_id, finding_id, requirement_id, process_id, title, description,
                              owner_id, owner_text, priority, start_on, due_on, created_at)
  values (v_org, v_plan, f.id, f.requirement_id, f.process_id, left(f.code || ' · ' || trim(p_title), 300),
          left(p_description, 4000),
          coalesce(p_owner_id, case when p_owner_text is null then f.owner_id end),
          case when p_owner_id is null then coalesce(nullif(left(trim(coalesce(p_owner_text, '')), 120), ''), case when f.owner_id is null then f.owner_text end) end,
          case f.finding_type when 'nc_mayor' then 'alta' when 'nc_menor' then 'media' else 'baja' end,
          current_date,
          coalesce(p_due, f.due_on, current_date + case f.finding_type when 'nc_mayor' then 30 when 'nc_menor' then 60 else 90 end),
          clock_timestamp())
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.finding_add_action(uuid, text, text, uuid, text, date) from public, anon;
grant execute on function public.finding_add_action(uuid, text, text, uuid, text, date) to authenticated;

-- Cierre:
--  * No conformidad: verificación de eficacia por quien tiene findings.verify y no es el
--    responsable; requiere acciones terminadas. Si no fue eficaz, vuelve a tratamiento.
--  * Observación / oportunidad: se cierra como atendida (findings.write).
create or replace function public.finding_close(p_id uuid, p_effective boolean, p_notes text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_org_id();
  f       public.findings;
  v_note  text := nullif(trim(coalesce(p_notes, '')), '');
  v_stamp text := to_char(now() at time zone 'America/Bogota', 'YYYY-MM-DD');
  v_new   text;
begin
  if v_org is null then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into f from public.findings where id = p_id and organization_id = v_org;
  if f.id is null then
    raise exception 'Hallazgo no encontrado' using errcode = 'P0002';
  end if;
  if f.status in ('cerrado', 'anulado') then
    raise exception 'El hallazgo ya está %', f.status using errcode = '23514';
  end if;
  if v_note is null then
    raise exception 'Escribe la evidencia de la verificación o del cierre' using errcode = '22023';
  end if;
  perform set_config('app.audit_sys', 'on', true);
  if f.finding_type in ('nc_mayor', 'nc_menor') then
    if not app.has_permission('findings.verify') then
      perform set_config('app.audit_sys', 'off', true);
      raise exception 'Sin permiso para verificar la eficacia' using errcode = '42501';
    end if;
    if f.owner_id = auth.uid() then
      perform set_config('app.audit_sys', 'off', true);
      raise exception 'La eficacia la verifica una persona distinta del responsable del hallazgo' using errcode = '23514';
    end if;
    if f.status <> 'por_verificar' then
      perform set_config('app.audit_sys', 'off', true);
      raise exception 'Para verificar, el hallazgo necesita acciones y todas terminadas' using errcode = '23514';
    end if;
    if p_effective is null then
      perform set_config('app.audit_sys', 'off', true);
      raise exception 'Indica si las acciones fueron eficaces' using errcode = '22023';
    end if;
    v_new := case when p_effective then 'cerrado' else 'en_tratamiento' end;
    update public.findings
       set status = v_new, effective = p_effective, verified_by = auth.uid(), verified_at = clock_timestamp(),
           closed_at = case when p_effective then now() end,
           reopen_count = reopen_count + case when p_effective then 0 else 1 end,
           verification_notes = left(concat_ws(E'\n', verification_notes,
                                v_stamp || ' · ' || case when p_effective then 'Eficaz' else 'No eficaz' end || ': ' || v_note), 8000)
     where id = p_id;
  else
    if not app.has_permission('findings.write') then
      perform set_config('app.audit_sys', 'off', true);
      raise exception 'Sin permiso' using errcode = '42501';
    end if;
    v_new := 'cerrado';
    update public.findings
       set status = 'cerrado', verified_by = auth.uid(), verified_at = now(), closed_at = now(),
           verification_notes = left(concat_ws(E'\n', verification_notes, v_stamp || ' · Atendida: ' || v_note), 8000)
     where id = p_id;
  end if;
  perform set_config('app.audit_sys', 'off', true);
  return v_new;
end;
$$;
revoke execute on function public.finding_close(uuid, boolean, text) from public, anon;
grant execute on function public.finding_close(uuid, boolean, text) to authenticated;

-- Anular (registrado por error o duplicado)
create or replace function public.finding_cancel(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.current_org_id() is null or not app.has_permission('findings.verify') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Explica por qué se anula' using errcode = '22023';
  end if;
  perform set_config('app.audit_sys', 'on', true);
  update public.findings
     set status = 'anulado', closed_at = now(), verified_by = auth.uid(), verified_at = now(),
         verification_notes = left(concat_ws(E'\n', verification_notes,
                              to_char(now() at time zone 'America/Bogota', 'YYYY-MM-DD') || ' · Anulado: ' || trim(p_reason)), 8000)
   where id = p_id and organization_id = app.current_org_id() and status not in ('cerrado', 'anulado');
  if not found then
    perform set_config('app.audit_sys', 'off', true);
    raise exception 'El hallazgo no existe o ya está cerrado' using errcode = '23514';
  end if;
  perform set_config('app.audit_sys', 'off', true);
end;
$$;
revoke execute on function public.finding_cancel(uuid, text) from public, anon;
grant execute on function public.finding_cancel(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Seguridad, auditoría y fechas de actualización
-- ---------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in select * from (values
      ('audit_programs',   'audits.read',   'audits.lead',    'audits.lead',    'audits.lead',    true),
      ('audits',           'audits.read',   'audits.lead',    'audits.lead',    'audits.lead',    true),
      ('audit_frameworks', 'audits.read',   'audits.lead',    'audits.lead',    'audits.lead',    false),
      ('audit_processes',  'audits.read',   'audits.lead',    'audits.lead',    'audits.lead',    false),
      ('audit_team',       'audits.read',   'audits.lead',    'audits.lead',    'audits.lead',    true),
      ('audit_items',      'audits.read',   'audits.write',   'audits.write',   'audits.lead',    true),
      ('findings',         'findings.read', 'findings.write', 'findings.write', 'findings.write', true)
    ) as v(tbl, rd, ins, upd, del, touch) loop
    execute format('alter table public.%I enable row level security', t.tbl);
    execute format('revoke all on public.%I from anon', t.tbl);
    execute format('revoke truncate on public.%I from authenticated', t.tbl);
    execute format($p$create policy %I on public.%I for select to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission(%L)))$p$,
                   t.tbl || '_select', t.tbl, t.rd);
    execute format($p$create policy %I on public.%I for insert to authenticated
                     with check (organization_id = (select app.current_org_id()) and (select app.has_permission(%L)))$p$,
                   t.tbl || '_insert', t.tbl, t.ins);
    execute format($p$create policy %I on public.%I for update to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission(%L)))
                     with check (organization_id = (select app.current_org_id()))$p$,
                   t.tbl || '_update', t.tbl, t.upd);
    execute format($p$create policy %I on public.%I for delete to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission(%L)))$p$,
                   t.tbl || '_delete', t.tbl, t.del);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()',
                   t.tbl || '_audit', t.tbl);
    if t.touch then
      execute format('create trigger %I before update on public.%I for each row execute function app.touch_updated_at()',
                     t.tbl || '_touch', t.tbl);
    end if;
  end loop;
end $$;

-- El auditor líder también califica la lista de verificación
create policy audit_items_lead_write on public.audit_items for all to authenticated
  using (organization_id = (select app.current_org_id()) and (select app.has_permission('audits.lead')))
  with check (organization_id = (select app.current_org_id()) and (select app.has_permission('audits.lead')));
