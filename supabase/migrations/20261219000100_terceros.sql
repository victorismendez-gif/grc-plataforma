-- Fase 5 · Gestión de terceros (proveedores, aliados, outsourcing)
--  * Registro de terceros con criticidad, acceso a la información y estado.
--  * Contratos con cláusulas de seguridad (ISO/IEC 27001 A.5.19–A.5.22).
--  * Banco de preguntas de debida diligencia y evaluaciones por cuestionario:
--    cumplimiento ponderado y nivel de riesgo según la criticidad.
--  * Brechas de la evaluación ⇒ actividades en el «Plan de seguimiento a terceros».
--  * Carga desde Excel (vista previa / aplicar).

-- ---------------------------------------------------------------------
-- Terceros
-- ---------------------------------------------------------------------
create table public.third_parties (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  code             text not null,
  name             text not null check (length(trim(name)) between 2 and 200),
  tax_id           text check (tax_id is null or length(tax_id) between 3 and 30),
  kind             text not null default 'proveedor'
                   check (kind in ('proveedor', 'aliado', 'outsourcing', 'consultor', 'cliente', 'otro')),
  service          text check (service is null or length(service) <= 1000),
  category         text check (category is null or length(category) <= 120),
  criticality      smallint check (criticality between 1 and 5),
  data_access      text not null default 'ninguna'
                   check (data_access in ('ninguna', 'publica', 'interna', 'confidencial', 'personal')),
  access_type      text not null default 'ninguno'
                   check (access_type in ('ninguno', 'logico', 'fisico', 'logico_fisico')),
  status           text not null default 'activo' check (status in ('prospecto', 'activo', 'suspendido', 'terminado')),
  owner_id         uuid,
  owner_text       text check (owner_text is null or length(owner_text) <= 120),
  process_id       uuid,
  contact_name     text check (contact_name is null or length(contact_name) <= 120),
  contact_email    text check (contact_email is null or length(contact_email) <= 200),
  contact_phone    text check (contact_phone is null or length(contact_phone) <= 40),
  country          text check (country is null or length(country) <= 80),
  risk_level       text check (risk_level in ('bajo', 'medio', 'alto', 'critico')),
  compliance       numeric(5, 2),
  last_assessed_on date,
  next_review_on   date,
  notes            text check (notes is null or length(notes) <= 4000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, owner_id) references public.profiles(organization_id, id) on delete set null (owner_id),
  foreign key (organization_id, process_id) references public.processes(organization_id, id) on delete set null (process_id)
);
create unique index third_parties_tax_idx on public.third_parties(organization_id, lower(tax_id)) where tax_id is not null;
create index third_parties_status_idx on public.third_parties(organization_id, status);

-- Código legible: TER-0001
create or replace function app.third_parties_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if coalesce(new.code, '') = '' then
    select coalesce(max(substring(code from '^TER-(\d+)$')::int), 0) + 1 into v_n
      from public.third_parties where organization_id = new.organization_id;
    new.code := 'TER-' || lpad(v_n::text, 4, '0');
  end if;
  new.tax_id := nullif(regexp_replace(trim(coalesce(new.tax_id, '')), '\s+', '', 'g'), '');
  new.contact_email := nullif(lower(trim(coalesce(new.contact_email, ''))), '');
  -- El resultado de la evaluación lo escribe solo third_party_assessment_close
  if coalesce(current_setting('app.tp_closing', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      new.compliance := null; new.risk_level := null; new.last_assessed_on := null;
    else
      new.compliance := old.compliance; new.risk_level := old.risk_level; new.last_assessed_on := old.last_assessed_on;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function app.third_parties_defaults() from public, anon;
create trigger third_parties_defaults before insert or update on public.third_parties
  for each row execute function app.third_parties_defaults();

-- ---------------------------------------------------------------------
-- Contratos y cláusulas de seguridad
-- ---------------------------------------------------------------------
create table public.third_party_contracts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  party_id         uuid not null,
  number           text check (number is null or length(number) <= 60),
  object           text not null check (length(trim(object)) between 2 and 500),
  start_on         date,
  end_on           date,
  clauses          jsonb not null default '{}'::jsonb check (jsonb_typeof(clauses) = 'object'),
  document_id      uuid,
  notes            text check (notes is null or length(notes) <= 2000),
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  check (end_on is null or start_on is null or end_on >= start_on),
  foreign key (organization_id, party_id) references public.third_parties(organization_id, id) on delete cascade,
  foreign key (organization_id, document_id) references public.documents(organization_id, id) on delete set null (document_id)
);
create index third_party_contracts_party_idx on public.third_party_contracts(party_id);
create index third_party_contracts_end_idx on public.third_party_contracts(organization_id, end_on) where active;

-- ---------------------------------------------------------------------
-- Banco de preguntas de debida diligencia
-- ---------------------------------------------------------------------
create table public.third_party_questions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  code             text not null check (length(code) between 1 and 20),
  domain           text not null check (domain in ('gobierno', 'seguridad', 'accesos', 'datos', 'continuidad',
                                                   'incidentes', 'cadena', 'cumplimiento')),
  question         text not null check (length(trim(question)) between 5 and 500),
  guidance         text check (guidance is null or length(guidance) <= 1000),
  weight           smallint not null default 1 check (weight between 1 and 3),
  min_criticality  smallint not null default 1 check (min_criticality between 1 and 5),
  active           boolean not null default true,
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code)
);

-- Preguntas base (redacción propia, alineada con ISO/IEC 27001:2022 A.5.19–A.5.23)
create or replace function app.seed_third_party_questions(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.third_party_questions (organization_id, code, domain, question, guidance, weight, min_criticality, sort_order)
  select p_org, q.code, q.domain, q.question, q.guidance, q.weight, q.min_crit, q.ord
    from (values
      ('P01', 'gobierno',     '¿Tiene una política de seguridad de la información aprobada por la dirección y comunicada?', 'Pedir la política vigente y la evidencia de divulgación.', 2, 1, 10),
      ('P02', 'gobierno',     '¿Hay un responsable de seguridad de la información designado?', 'Nombre, cargo y datos de contacto.', 1, 2, 20),
      ('P03', 'gobierno',     '¿Cuenta con una certificación vigente (ISO/IEC 27001, SOC 2 u otra) que cubra el servicio contratado?', 'Verificar alcance y fecha de vencimiento del certificado.', 2, 3, 30),
      ('P04', 'seguridad',    '¿Gestiona vulnerabilidades y aplica parches en los sistemas que soportan el servicio?', 'Último informe de análisis de vulnerabilidades o pruebas de penetración.', 2, 2, 40),
      ('P05', 'seguridad',    '¿Protege los equipos contra código malicioso y los mantiene actualizados?', NULL, 1, 1, 50),
      ('P06', 'seguridad',    '¿Cifra la información en tránsito y en reposo?', 'Protocolos y algoritmos usados; gestión de llaves.', 2, 3, 60),
      ('P07', 'accesos',      '¿Asigna accesos con mínimo privilegio, cuentas personales y autenticación de varios factores?', NULL, 2, 2, 70),
      ('P08', 'accesos',      '¿Revisa periódicamente los accesos y los retira al terminar la relación o cambiar de cargo?', 'Evidencia de la última revisión.', 1, 2, 80),
      ('P09', 'datos',        '¿Trata los datos personales conforme a la ley aplicable (en Colombia, Ley 1581 de 2012) y tiene política de tratamiento?', NULL, 2, 1, 90),
      ('P10', 'datos',        '¿Devuelve o elimina de forma segura la información al terminar el contrato?', 'Procedimiento y certificado de eliminación.', 2, 2, 100),
      ('P11', 'continuidad',  '¿Tiene planes de continuidad y recuperación probados para el servicio contratado?', 'Fecha y resultado de la última prueba.', 2, 3, 110),
      ('P12', 'continuidad',  '¿Realiza copias de seguridad y verifica su restauración?', NULL, 1, 2, 120),
      ('P13', 'incidentes',   '¿Tiene un procedimiento de gestión de incidentes y notifica al cliente en un plazo acordado?', 'Plazo de notificación comprometido.', 2, 1, 130),
      ('P14', 'cadena',       '¿Controla a sus subcontratistas con requisitos de seguridad equivalentes?', 'Lista de subcontratistas que acceden a la información.', 1, 3, 140),
      ('P15', 'cumplimiento', '¿Acepta auditorías o evaluaciones del cliente y entrega evidencias cuando se le solicitan?', NULL, 1, 2, 150),
      ('P16', 'cumplimiento', '¿Capacita a su personal en seguridad de la información y firma acuerdos de confidencialidad?', NULL, 1, 1, 160)
    ) as q(code, domain, question, guidance, weight, min_crit, ord)
  on conflict (organization_id, code) do nothing;
$$;
revoke execute on function app.seed_third_party_questions(uuid) from public, anon;

-- Restaura las preguntas base que falten (no cambia las editadas)
create or replace function public.third_party_questions_seed()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_org_id();
  v_n   int;
begin
  if v_org is null or not app.has_permission('third_parties.write') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select count(*) into v_n from public.third_party_questions where organization_id = v_org;
  perform app.seed_third_party_questions(v_org);
  return (select count(*) from public.third_party_questions where organization_id = v_org) - v_n;
end;
$$;
revoke execute on function public.third_party_questions_seed() from public, anon;
grant execute on function public.third_party_questions_seed() to authenticated;

-- ---------------------------------------------------------------------
-- Evaluaciones y respuestas
-- ---------------------------------------------------------------------
create table public.third_party_assessments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  party_id         uuid not null,
  code             text not null,
  assessed_on      date not null default current_date,
  assessor_id      uuid,
  status           text not null default 'en_curso' check (status in ('en_curso', 'cerrada')),
  criticality      smallint check (criticality between 1 and 5),
  compliance       numeric(5, 2),
  risk_level       text check (risk_level in ('bajo', 'medio', 'alto', 'critico')),
  summary          text check (summary is null or length(summary) <= 4000),
  closed_at        timestamptz,
  next_review_on   date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, party_id) references public.third_parties(organization_id, id) on delete cascade,
  foreign key (organization_id, assessor_id) references public.profiles(organization_id, id) on delete set null (assessor_id)
);
create index third_party_assessments_party_idx on public.third_party_assessments(party_id);

create table public.third_party_answers (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  assessment_id    uuid not null,
  question_id      uuid,
  code             text not null,
  domain           text not null,
  question         text not null,
  weight           smallint not null default 1 check (weight between 1 and 3),
  answer           text check (answer in ('cumple', 'parcial', 'no_cumple', 'no_aplica')),
  comment          text check (comment is null or length(comment) <= 2000),
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (assessment_id, code),
  foreign key (organization_id, assessment_id) references public.third_party_assessments(organization_id, id) on delete cascade,
  foreign key (organization_id, question_id) references public.third_party_questions(organization_id, id) on delete set null (question_id)
);
create index third_party_answers_assessment_idx on public.third_party_answers(assessment_id);

-- Código: EVT-AAAA-NN
create or replace function app.third_party_assessments_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year text := to_char(current_date, 'YYYY');
  v_n    int;
begin
  if coalesce(new.code, '') = '' then
    select coalesce(max(substring(code from '^EVT-\d{4}-(\d+)$')::int), 0) + 1 into v_n
      from public.third_party_assessments where organization_id = new.organization_id and code like 'EVT-' || v_year || '-%';
    new.code := 'EVT-' || v_year || '-' || lpad(v_n::text, 2, '0');
  end if;
  return new;
end;
$$;
revoke execute on function app.third_party_assessments_defaults() from public, anon;
create trigger third_party_assessments_defaults before insert on public.third_party_assessments
  for each row execute function app.third_party_assessments_defaults();

-- Una evaluación cerrada no cambia (ni sus respuestas)
create or replace function app.third_party_answers_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.third_party_assessments a
              where a.id = coalesce(new.assessment_id, old.assessment_id) and a.status = 'cerrada')
     and coalesce(current_setting('app.tp_closing', true), '') <> 'on' then
    raise exception 'La evaluación está cerrada; crea una nueva evaluación' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    -- La pregunta se congela al crear la evaluación
    new.code := old.code; new.domain := old.domain; new.question := old.question; new.weight := old.weight;
    new.assessment_id := old.assessment_id;
  end if;
  return coalesce(new, old);
end;
$$;
revoke execute on function app.third_party_answers_guard() from public, anon;
create trigger third_party_answers_guard before insert or update or delete on public.third_party_answers
  for each row execute function app.third_party_answers_guard();

create or replace function app.third_party_assessments_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Una evaluación cerrada es evidencia: solo se va si se elimina el tercero
    if old.status = 'cerrada' and exists (select 1 from public.third_parties where id = old.party_id) then
      raise exception 'Una evaluación cerrada no se puede eliminar' using errcode = '23514';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'cerrada' and coalesce(current_setting('app.tp_closing', true), '') <> 'on' then
    raise exception 'La evaluación está cerrada; crea una nueva evaluación' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('app.tp_closing', true), '') <> 'on' then
    -- Resultado y cierre solo por third_party_assessment_close
    new.status := old.status; new.compliance := old.compliance; new.risk_level := old.risk_level;
    new.closed_at := old.closed_at; new.next_review_on := old.next_review_on; new.criticality := old.criticality;
    new.party_id := old.party_id; new.code := old.code;
  end if;
  return new;
end;
$$;
revoke execute on function app.third_party_assessments_guard() from public, anon;
create trigger third_party_assessments_guard before update or delete on public.third_party_assessments
  for each row execute function app.third_party_assessments_guard();

-- ---------------------------------------------------------------------
-- Nivel de riesgo del tercero (matriz 5×5, como la de riesgos):
--   brecha 1..5 según cumplimiento (≥90 % 1 · ≥75 % 2 · ≥60 % 3 · ≥40 % 4 · menos 5)
--   exposición = criticidad × brecha ⇒ ≤4 bajo · ≤9 medio · ≤15 alto · >15 crítico
-- ---------------------------------------------------------------------
create or replace function app.third_party_risk(p_criticality int, p_compliance numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_compliance is null then null
    else (select case when x <= 4 then 'bajo' when x <= 9 then 'medio' when x <= 15 then 'alto' else 'critico' end
            from (select coalesce(p_criticality, 3) *
                         case when p_compliance >= 90 then 1 when p_compliance >= 75 then 2 when p_compliance >= 60 then 3
                              when p_compliance >= 40 then 4 else 5 end as x) s)
  end
$$;

-- Meses hasta la siguiente evaluación según la criticidad
create or replace function app.third_party_review_months(p_criticality int)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(p_criticality, 3) >= 5 then 6 when coalesce(p_criticality, 3) >= 3 then 12 else 24 end
$$;

-- Nueva evaluación: copia las preguntas activas que aplican a la criticidad del tercero
create or replace function public.third_party_assessment_create(p_party uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org  uuid := app.current_org_id();
  v_crit int;
  v_id   uuid;
begin
  if v_org is null or not app.has_permission('third_parties.write') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select criticality into v_crit from public.third_parties where id = p_party and organization_id = v_org;
  if not found then
    raise exception 'Tercero no encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.third_party_assessments where party_id = p_party and status = 'en_curso') then
    raise exception 'Ya hay una evaluación en curso para este tercero' using errcode = '23514';
  end if;
  if not exists (select 1 from public.third_party_questions where organization_id = v_org) then
    perform public.third_party_questions_seed();
  end if;
  insert into public.third_party_assessments (organization_id, party_id, assessor_id, criticality)
  values (v_org, p_party, auth.uid(), v_crit)
  returning id into v_id;
  insert into public.third_party_answers (organization_id, assessment_id, question_id, code, domain, question, weight, sort_order)
  select v_org, v_id, q.id, q.code, q.domain, q.question, q.weight, q.sort_order
    from public.third_party_questions q
   where q.organization_id = v_org and q.active and q.min_criticality <= coalesce(v_crit, 3);
  if not found then
    raise exception 'No hay preguntas activas que apliquen a la criticidad de este tercero' using errcode = '23514';
  end if;
  return v_id;
end;
$$;
revoke execute on function public.third_party_assessment_create(uuid) from public, anon;
grant execute on function public.third_party_assessment_create(uuid) to authenticated;

-- Cerrar: todas las preguntas respondidas; calcula cumplimiento, riesgo y próxima revisión
create or replace function public.third_party_assessment_close(p_id uuid, p_summary text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org     uuid := app.current_org_id();
  a         public.third_party_assessments;
  v_pending int;
  v_pct     numeric;
  v_risk    text;
  v_next    date;
begin
  if v_org is null or not app.has_permission('third_parties.write') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select * into a from public.third_party_assessments where id = p_id and organization_id = v_org;
  if a.id is null then
    raise exception 'Evaluación no encontrada' using errcode = 'P0002';
  end if;
  if a.status = 'cerrada' then
    raise exception 'La evaluación ya está cerrada' using errcode = '23514';
  end if;
  select count(*) filter (where answer is null),
         round(100.0 * sum(weight * case answer when 'cumple' then 1 when 'parcial' then 0.5 else 0 end)
                         filter (where answer in ('cumple', 'parcial', 'no_cumple'))
                     / nullif(sum(weight) filter (where answer in ('cumple', 'parcial', 'no_cumple')), 0), 2)
    into v_pending, v_pct
    from public.third_party_answers where assessment_id = p_id;
  if v_pending > 0 then
    raise exception 'Faltan % pregunta(s) por responder', v_pending using errcode = '23514';
  end if;
  v_pct := coalesce(v_pct, 100);
  v_risk := app.third_party_risk(a.criticality, v_pct);
  v_next := current_date + make_interval(months => app.third_party_review_months(a.criticality));
  perform set_config('app.tp_closing', 'on', true);
  update public.third_party_assessments
     set status = 'cerrada', compliance = v_pct, risk_level = v_risk, closed_at = now(), next_review_on = v_next,
         summary = coalesce(nullif(trim(coalesce(p_summary, '')), ''), summary)
   where id = p_id;
  update public.third_parties
     set compliance = v_pct, risk_level = v_risk, last_assessed_on = a.assessed_on, next_review_on = v_next
   where id = a.party_id;
  perform set_config('app.tp_closing', 'off', true);
  return jsonb_build_object('cumplimiento', v_pct, 'riesgo', v_risk, 'proxima_revision', v_next);
end;
$$;
revoke execute on function public.third_party_assessment_close(uuid, text) from public, anon;
grant execute on function public.third_party_assessment_close(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Brechas ⇒ «Plan de seguimiento a terceros»
-- ---------------------------------------------------------------------
alter table public.actions add column third_party_id uuid, add column third_party_answer_id uuid;
alter table public.actions
  add constraint actions_third_party_fkey foreign key (organization_id, third_party_id)
      references public.third_parties(organization_id, id) on delete set null (third_party_id),
  add constraint actions_third_party_answer_fkey foreign key (organization_id, third_party_answer_id)
      references public.third_party_answers(organization_id, id) on delete set null (third_party_answer_id);
create index actions_third_party_idx on public.actions(third_party_id);

create or replace function public.third_party_generate_plan(p_assessment uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org  uuid := app.current_org_id();
  v_plan uuid;
  a      record;
  n      int;
begin
  if v_org is null or not app.has_permission('plans.write') or not app.has_permission('third_parties.read') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  select ta.*, tp.name as party_name, tp.code as party_code, tp.owner_id, tp.owner_text, tp.process_id
    into a
    from public.third_party_assessments ta join public.third_parties tp on tp.id = ta.party_id
   where ta.id = p_assessment and ta.organization_id = v_org;
  if a.id is null then
    raise exception 'Evaluación no encontrada' using errcode = 'P0002';
  end if;
  select id into v_plan from public.action_plans where organization_id = v_org and origin = 'tercero' and status = 'abierto'
   order by created_at limit 1;
  if v_plan is null then
    insert into public.action_plans (organization_id, title, origin, description)
    values (v_org, 'Plan de seguimiento a terceros', 'tercero',
            'Brechas encontradas en las evaluaciones de debida diligencia de proveedores y aliados.')
    returning id into v_plan;
  end if;
  insert into public.actions (organization_id, plan_id, third_party_id, third_party_answer_id, title, description,
                              owner_id, owner_text, process_id, priority, start_on, due_on)
  select v_org, v_plan, a.party_id, x.id,
         left(a.party_code || ' · ' || a.party_name || ': ' || x.question, 300),
         left(concat_ws(E'\n', 'Evaluación ' || a.code || ' · respuesta: ' || case x.answer when 'parcial' then 'cumple parcialmente' else 'no cumple' end,
                        case when x.comment is not null then 'Comentario: ' || x.comment end), 4000),
         a.owner_id, a.owner_text, a.process_id,
         case when coalesce(a.criticality, 3) >= 4 then 'alta' when coalesce(a.criticality, 3) = 3 then 'media' else 'baja' end,
         current_date,
         current_date + case when coalesce(a.criticality, 3) >= 4 then 30 when coalesce(a.criticality, 3) = 3 then 60 else 90 end
    from public.third_party_answers x
   where x.assessment_id = a.id and x.answer in ('parcial', 'no_cumple')
     and not exists (select 1 from public.actions ac where ac.third_party_answer_id = x.id);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.third_party_generate_plan(uuid) from public, anon;
grant execute on function public.third_party_generate_plan(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Carga desde Excel: fila {line, name, tax_id, kind, service, category, criticality,
--   data_access, access_type, status, owner, process, contact_name, contact_email,
--   contact_phone, country, contract_number, contract_object, start_on, end_on}
-- Identifica al tercero por NIT y, si no hay NIT, por nombre. Celdas vacías no borran.
-- ---------------------------------------------------------------------
create or replace function public.third_party_import(p_rows jsonb, p_apply boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_org_id();
  r         jsonb;
  v_line    int := 0;
  v_errors  jsonb := '[]'::jsonb;
  v_new     int := 0;
  v_upd     int := 0;
  v_ctr     int := 0;
  v_id      uuid;
  v_owner   uuid;
  v_owner_t text;
  v_proc    uuid;
begin
  if v_org is null or not app.has_permission('third_parties.write') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 5000 then
    raise exception 'El archivo debe tener entre 1 y 5.000 filas' using errcode = '22023';
  end if;

  for r in select e from jsonb_array_elements(p_rows) e loop
    v_line := coalesce((r ->> 'line')::int, v_line + 1);
    if length(trim(coalesce(r ->> 'name', ''))) < 2 then
      v_errors := v_errors || to_jsonb(format('Fila %s: falta el nombre del tercero.', v_line));
      continue;
    end if;
    if (r ->> 'criticality') is not null and (r ->> 'criticality') !~ '^[1-5]$' then
      v_errors := v_errors || to_jsonb(format('Fila %s: la criticidad va de 1 a 5.', v_line));
      continue;
    end if;
    if coalesce(r ->> 'kind', 'proveedor') not in ('proveedor', 'aliado', 'outsourcing', 'consultor', 'cliente', 'otro')
       or coalesce(r ->> 'data_access', 'ninguna') not in ('ninguna', 'publica', 'interna', 'confidencial', 'personal')
       or coalesce(r ->> 'access_type', 'ninguno') not in ('ninguno', 'logico', 'fisico', 'logico_fisico')
       or coalesce(r ->> 'status', 'activo') not in ('prospecto', 'activo', 'suspendido', 'terminado') then
      v_errors := v_errors || to_jsonb(format('Fila %s: tipo, acceso o estado no válido.', v_line));
      continue;
    end if;
    if (r ->> 'start_on') is not null and (r ->> 'end_on') is not null and (r ->> 'end_on') < (r ->> 'start_on') then
      v_errors := v_errors || to_jsonb(format('Fila %s: el contrato termina antes de empezar.', v_line));
      continue;
    end if;

    v_id := null;
    if nullif(trim(coalesce(r ->> 'tax_id', '')), '') is not null then
      select id into v_id from public.third_parties
       where organization_id = v_org and lower(tax_id) = lower(regexp_replace(trim(r ->> 'tax_id'), '\s+', '', 'g'));
    end if;
    if v_id is null then
      select id into v_id from public.third_parties
       where organization_id = v_org and lower(name) = lower(regexp_replace(trim(r ->> 'name'), '\s+', ' ', 'g'))
         and (tax_id is null or nullif(trim(coalesce(r ->> 'tax_id', '')), '') is null)
       limit 1;
    end if;
    if v_id is null then v_new := v_new + 1; else v_upd := v_upd + 1; end if;
    if nullif(trim(coalesce(r ->> 'contract_object', r ->> 'contract_number', '')), '') is not null then v_ctr := v_ctr + 1; end if;
    if not p_apply then
      continue;
    end if;

    -- Responsable interno: usuario por nombre o correo, si no texto
    v_owner := null; v_owner_t := nullif(left(regexp_replace(trim(coalesce(r ->> 'owner', '')), '\s+', ' ', 'g'), 120), '');
    if v_owner_t is not null then
      select p.id into v_owner from public.profiles p
       where p.organization_id = v_org and p.active and (lower(p.full_name) = lower(v_owner_t) or lower(p.email) = lower(v_owner_t))
       limit 1;
      if v_owner is not null then v_owner_t := null; end if;
    end if;
    v_proc := case when nullif(trim(coalesce(r ->> 'process', '')), '') is not null then public.ensure_process(r ->> 'process') end;

    if v_id is null then
      insert into public.third_parties (organization_id, name, tax_id, kind, service, category, criticality, data_access, access_type,
                                        status, owner_id, owner_text, process_id, contact_name, contact_email, contact_phone, country)
      values (v_org, left(regexp_replace(trim(r ->> 'name'), '\s+', ' ', 'g'), 200), nullif(r ->> 'tax_id', ''),
              coalesce(r ->> 'kind', 'proveedor'), left(r ->> 'service', 1000), left(r ->> 'category', 120),
              (r ->> 'criticality')::smallint, coalesce(r ->> 'data_access', 'ninguna'), coalesce(r ->> 'access_type', 'ninguno'),
              coalesce(r ->> 'status', 'activo'), v_owner, v_owner_t, v_proc,
              left(r ->> 'contact_name', 120), left(r ->> 'contact_email', 200), left(r ->> 'contact_phone', 40), left(r ->> 'country', 80))
      returning id into v_id;
    else
      update public.third_parties
         set name = coalesce(left(regexp_replace(trim(r ->> 'name'), '\s+', ' ', 'g'), 200), name),
             tax_id = coalesce(nullif(r ->> 'tax_id', ''), tax_id),
             kind = coalesce(r ->> 'kind', kind),
             service = coalesce(left(r ->> 'service', 1000), service),
             category = coalesce(left(r ->> 'category', 120), category),
             criticality = coalesce((r ->> 'criticality')::smallint, criticality),
             data_access = coalesce(r ->> 'data_access', data_access),
             access_type = coalesce(r ->> 'access_type', access_type),
             status = coalesce(r ->> 'status', status),
             owner_id = case when v_owner is not null or v_owner_t is not null then v_owner else owner_id end,
             owner_text = case when v_owner is not null or v_owner_t is not null then v_owner_t else owner_text end,
             process_id = coalesce(v_proc, process_id),
             contact_name = coalesce(left(r ->> 'contact_name', 120), contact_name),
             contact_email = coalesce(left(r ->> 'contact_email', 200), contact_email),
             contact_phone = coalesce(left(r ->> 'contact_phone', 40), contact_phone),
             country = coalesce(left(r ->> 'country', 80), country)
       where id = v_id;
    end if;

    -- Contrato: por número dentro del tercero; si no trae número, por objeto
    if nullif(trim(coalesce(r ->> 'contract_object', r ->> 'contract_number', '')), '') is not null then
      update public.third_party_contracts
         set object = coalesce(left(r ->> 'contract_object', 500), object),
             start_on = coalesce((r ->> 'start_on')::date, start_on),
             end_on = coalesce((r ->> 'end_on')::date, end_on)
       where party_id = v_id
         and ((nullif(r ->> 'contract_number', '') is not null and number = r ->> 'contract_number')
              or (nullif(r ->> 'contract_number', '') is null and number is null and lower(object) = lower(r ->> 'contract_object')));
      if not found then
        insert into public.third_party_contracts (organization_id, party_id, number, object, start_on, end_on)
        values (v_org, v_id, nullif(left(r ->> 'contract_number', 60), ''),
                coalesce(left(r ->> 'contract_object', 500), 'Contrato ' || (r ->> 'contract_number')),
                (r ->> 'start_on')::date, (r ->> 'end_on')::date);
      end if;
    end if;
  end loop;

  if p_apply and jsonb_array_length(v_errors) > 0 then
    raise exception 'El archivo tiene errores; no se aplicó ningún cambio' using errcode = '22023';
  end if;
  return jsonb_build_object('nuevos', v_new, 'actualizados', v_upd, 'contratos', v_ctr,
                            'errores', (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(v_errors) e limit 200) s));
end;
$$;
revoke execute on function public.third_party_import(jsonb, boolean) from public, anon;
grant execute on function public.third_party_import(jsonb, boolean) to authenticated;

-- ensure_process también para quien gestiona terceros
create or replace function public.ensure_process(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_org_id();
  v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 160);
  v_id   uuid;
begin
  if v_org is null or not (app.has_permission('assets.write') or app.has_permission('controls.write')
                           or app.has_permission('documents.write') or app.has_permission('risks.write')
                           or app.has_permission('plans.write') or app.has_permission('third_parties.write')) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if length(v_name) < 2 then
    raise exception 'El nombre del proceso debe tener al menos 2 caracteres' using errcode = '22023';
  end if;
  select p.id into v_id from public.processes p
   where p.organization_id = v_org and (lower(p.name) = lower(v_name) or lower(p.code) = lower(v_name))
   order by p.active desc limit 1;
  if v_id is null then
    insert into public.processes (organization_id, name) values (v_org, v_name) returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Seguridad, auditoría y fechas de actualización
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['third_parties', 'third_party_contracts', 'third_party_questions',
                           'third_party_assessments', 'third_party_answers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate on public.%I from authenticated', t);
    execute format($p$create policy %I on public.%I for select to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission('third_parties.read')))$p$,
                   t || '_select', t);
    execute format($p$create policy %I on public.%I for insert to authenticated
                     with check (organization_id = (select app.current_org_id()) and (select app.has_permission('third_parties.write')))$p$,
                   t || '_insert', t);
    execute format($p$create policy %I on public.%I for update to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission('third_parties.write')))
                     with check (organization_id = (select app.current_org_id()))$p$,
                   t || '_update', t);
    execute format($p$create policy %I on public.%I for delete to authenticated
                     using (organization_id = (select app.current_org_id()) and (select app.has_permission('third_parties.write')))$p$,
                   t || '_delete', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_trigger()',
                   t || '_audit', t);
    execute format('create trigger %I before update on public.%I for each row execute function app.touch_updated_at()',
                   t || '_touch', t);
  end loop;
end $$;

-- Las respuestas se crean con la evaluación y no se borran sueltas
revoke delete on public.third_party_answers from authenticated;

-- Preguntas base para las organizaciones existentes
select app.seed_third_party_questions(id) from public.organizations;
