-- Listado maestro: columnas «Criticidad» (1 a 5) y «Clasificación» (en el mapa de procesos)
-- para cargar ambas de forma masiva junto con los procesos.

-- Carga del listado maestro ------------------------------------------------
-- p_rows: [{line, code, name, typology, parent, version, owner, area, valid_from, criticality, classification}]
-- criticality (1–5) y classification (estrategico|misional|apoyo|evaluacion) aplican solo a procesos;
-- si vienen vacías no cambian lo registrado en la plataforma.
-- Los códigos repetidos: queda la última fila. Se ejecuta como definer porque
-- son miles de filas; verifica organización y permisos al inicio.
create or replace function public.process_master_import(p_rows jsonb, p_apply boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.current_org_id();
  v_errors   jsonb := '[]'::jsonb;
  v_warn     jsonb := '[]'::jsonb;
  v_res      jsonb;
  n          int;
  i          int := 0;
begin
  if v_org is null or not (app.has_permission('assets.write') and app.has_permission('documents.write')) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 10000 then
    raise exception 'El archivo debe tener entre 1 y 10.000 filas' using errcode = '22023';
  end if;

  drop table if exists pg_temp._m;
  create temp table _m on commit drop as
  select distinct on (code) *
    from (
      select (x ->> 'line')::int as line,
             regexp_replace(trim(x ->> 'code'), '\s+', '', 'g') as code,
             left(regexp_replace(trim(coalesce(x ->> 'name', '')), '\s+', ' ', 'g'), 250) as name,
             app.master_typology(x ->> 'typology') as kind,
             nullif(regexp_replace(trim(coalesce(x ->> 'parent', '')), '\s+', '', 'g'), '') as parent,
             nullif(left(trim(coalesce(x ->> 'version', '')), 20), '') as version,
             nullif(left(regexp_replace(trim(coalesce(x ->> 'owner', '')), '\s+', ' ', 'g'), 120), '') as owner,
             nullif(left(regexp_replace(trim(coalesce(x ->> 'area', '')), '\s+', ' ', 'g'), 160), '') as area,
             case when (x ->> 'valid_from') ~ '^\d{4}-\d{2}-\d{2}' then left(x ->> 'valid_from', 10)::date end as valid_from,
             x ->> 'typology' as typology_raw,
             x ->> 'criticality' as criticality_raw,
             x ->> 'classification' as classification_raw,
             case when (x ->> 'criticality') ~ '^[1-5]$' then (x ->> 'criticality')::smallint end as criticality,
             case when x ->> 'classification' in ('estrategico', 'misional', 'apoyo', 'evaluacion') then x ->> 'classification' end as classification,
             ord
        from jsonb_array_elements(p_rows) with ordinality as t(x, ord)
    ) s
   where coalesce(code, '') <> ''
   order by code, ord desc;

  -- Validaciones
  select v_errors || coalesce(jsonb_agg(format('Fila %s: el nombre debe tener al menos 2 caracteres.', line) order by line), '[]')
    into v_errors from (select line from _m where length(name) < 2 limit 50) e;
  select v_errors || coalesce(jsonb_agg(format('Fila %s: el código %s supera 60 caracteres.', line, left(code, 70)) order by line), '[]')
    into v_errors from (select line, code from _m where length(code) > 60 limit 50) e;
  select v_errors || coalesce(jsonb_agg(format('Fila %s: tipología «%s» no reconocida.', line, coalesce(typology_raw, '')) order by line), '[]')
    into v_errors from (select line, typology_raw from _m where kind is null limit 50) e;

  select v_errors || coalesce(jsonb_agg(format('Fila %s: la criticidad de %s va de 1 a 5.', line, code) order by line), '[]')
    into v_errors from (select line, code from _m where coalesce(criticality_raw, '') <> '' and criticality is null limit 50) e;
  select v_errors || coalesce(jsonb_agg(format('Fila %s: clasificación «%s» no válida (Estratégico, Misional, Apoyo o Evaluación).', line, classification_raw) order by line), '[]')
    into v_errors from (select line, classification_raw from _m where coalesce(classification_raw, '') <> '' and classification is null limit 50) e;

  -- Códigos ya usados por el otro tipo de registro (proceso ↔ documento)
  select v_errors || coalesce(jsonb_agg(format('Fila %s: %s ya existe como documento y en el archivo es un proceso.', line, code) order by line), '[]')
    into v_errors from (select m.line, m.code from _m m join public.documents d on d.organization_id = v_org and d.code = m.code
                         where m.kind like 'P:%' limit 50) e;
  select v_errors || coalesce(jsonb_agg(format('Fila %s: %s ya existe como proceso y en el archivo es un documento.', line, code) order by line), '[]')
    into v_errors from (select m.line, m.code from _m m join public.processes p on p.organization_id = v_org and p.code = m.code
                         where m.kind not like 'P:%' limit 50) e;

  -- Padres que no aparecen ni en el archivo ni en la plataforma (aviso, no error)
  select coalesce(jsonb_agg(format('%s (padre %s)', code, parent) order by code), '[]') into v_warn
    from (select m.code, m.parent from _m m
           where m.parent is not null and m.parent <> m.code
             and not exists (select 1 from _m x where x.code = m.parent)
             and not exists (select 1 from public.processes p where p.organization_id = v_org and p.code = m.parent)
             and not exists (select 1 from public.documents d where d.organization_id = v_org and d.code = m.parent)) w;

  v_res := jsonb_build_object(
    'procesos_nuevos',      (select count(*) from _m m where m.kind like 'P:%' and not exists (select 1 from public.processes p where p.organization_id = v_org and p.code = m.code)),
    'procesos_existentes',  (select count(*) from _m m where m.kind like 'P:%' and exists (select 1 from public.processes p where p.organization_id = v_org and p.code = m.code)),
    'documentos_nuevos',    (select count(*) from _m m where m.kind not like 'P:%' and not exists (select 1 from public.documents d where d.organization_id = v_org and d.code = m.code)),
    'documentos_existentes',(select count(*) from _m m where m.kind not like 'P:%' and exists (select 1 from public.documents d where d.organization_id = v_org and d.code = m.code)),
    'con_criticidad',       (select count(*) from _m m where m.kind like 'P:%' and m.criticality is not null),
    'con_clasificacion',    (select count(*) from _m m where m.kind like 'P:%' and m.classification is not null),
    'sin_padre',            jsonb_array_length(v_warn),
    'avisos',               (select coalesce(jsonb_agg(w), '[]') from (select w from jsonb_array_elements(v_warn) w limit 100) s),
    'errores',              (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(v_errors) e limit 200) s));

  if not p_apply or jsonb_array_length(v_errors) > 0 then
    if p_apply then
      raise exception 'El archivo tiene errores; no se aplicó ningún cambio' using errcode = '22023';
    end if;
    return v_res;
  end if;

  -- 1. Procesos
  insert into public.processes (organization_id, code, name, typology, version, owner_text, lead_area, valid_from, active,
                                criticality, process_type)
  select v_org, m.code, left(m.name, 160), substr(m.kind, 3), m.version, m.owner, m.area, m.valid_from, true,
         m.criticality, m.classification
    from _m m where m.kind like 'P:%'
  on conflict (organization_id, code) do update
     set name = excluded.name, typology = excluded.typology, version = excluded.version,
         owner_text = case when public.processes.owner_id is null then excluded.owner_text else public.processes.owner_text end,
         lead_area = excluded.lead_area, valid_from = excluded.valid_from, active = true,
         criticality = coalesce(excluded.criticality, public.processes.criticality),
         process_type = coalesce(excluded.process_type, public.processes.process_type)
   where (public.processes.name, public.processes.typology, public.processes.version, public.processes.lead_area,
          public.processes.valid_from, public.processes.active, public.processes.owner_text,
          public.processes.criticality, public.processes.process_type)
         is distinct from (excluded.name, excluded.typology, excluded.version, excluded.lead_area,
                           excluded.valid_from, true,
                           case when public.processes.owner_id is null then excluded.owner_text else public.processes.owner_text end,
                           coalesce(excluded.criticality, public.processes.criticality),
                           coalesce(excluded.process_type, public.processes.process_type));

  -- 2. Documentos
  insert into public.documents (organization_id, code, title, doc_type, version_label, owner_text, lead_area, valid_from, active)
  select v_org, m.code, m.name, m.kind, m.version, m.owner, m.area, m.valid_from, true
    from _m m where m.kind not like 'P:%'
  on conflict (organization_id, code) do update
     set title = excluded.title, doc_type = excluded.doc_type, version_label = excluded.version_label,
         owner_text = case when public.documents.owner_id is null then excluded.owner_text else public.documents.owner_text end,
         lead_area = excluded.lead_area, valid_from = excluded.valid_from, active = true
   where (public.documents.title, public.documents.doc_type, public.documents.version_label, public.documents.lead_area,
          public.documents.valid_from, public.documents.active, public.documents.owner_text)
         is distinct from (excluded.title, excluded.doc_type, excluded.version_label, excluded.lead_area,
                           excluded.valid_from, true,
                           case when public.documents.owner_id is null then excluded.owner_text else public.documents.owner_text end);

  -- 3. Padres de los procesos (solo otro proceso; sin ciclos)
  update public.processes c set parent_id = p.id
    from _m m join public.processes p on p.organization_id = v_org and p.code = m.parent
   where m.kind like 'P:%' and m.parent is not null and m.parent <> m.code
     and c.organization_id = v_org and c.code = m.code
     and c.parent_id is distinct from p.id
     and not exists (
       with recursive up as (
         select x.id, x.parent_id from public.processes x where x.id = p.id
         union
         select x.id, x.parent_id from public.processes x join up on x.id = up.parent_id
       ) select 1 from up where up.id = c.id);

  -- 4. Documentos cuyo padre es un proceso
  update public.documents d set process_id = p.id, parent_id = null
    from _m m join public.processes p on p.organization_id = v_org and p.code = m.parent
   where m.kind not like 'P:%' and d.organization_id = v_org and d.code = m.code
     and (d.process_id, d.parent_id) is distinct from (p.id, null::uuid);

  -- 5. Documentos cuyo padre es otro documento
  update public.documents d set parent_id = pd.id
    from _m m join public.documents pd on pd.organization_id = v_org and pd.code = m.parent
   where m.kind not like 'P:%' and m.parent <> m.code
     and d.organization_id = v_org and d.code = m.code
     and d.parent_id is distinct from pd.id
     and not exists (
       with recursive up as (
         select x.id, x.parent_id from public.documents x where x.id = pd.id
         union
         select x.id, x.parent_id from public.documents x join up on x.id = up.parent_id
       ) select 1 from up where up.id = d.id);

  -- 6. Cada documento hereda el proceso de su cadena de padres
  loop
    update public.documents d set process_id = pd.process_id
      from public.documents pd
     where d.organization_id = v_org and d.parent_id = pd.id
       and pd.process_id is not null and d.process_id is distinct from pd.process_id;
    get diagnostics n = row_count;
    i := i + 1;
    exit when n = 0 or i > 10;
  end loop;

  return v_res;
end;
$$;
revoke execute on function public.process_master_import(jsonb, boolean) from public, anon;
grant execute on function public.process_master_import(jsonb, boolean) to authenticated;
