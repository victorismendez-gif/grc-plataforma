-- Fase 5: terceros, contratos, evaluaciones y plan de seguimiento.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

insert into auth.users (id, email, aud, role) values
  ('d5000000-0000-4000-8000-000000000001', 'admin@tpa.test', 'authenticated', 'authenticated'),
  ('d5000000-0000-4000-8000-000000000002', 'otro@tpb.test', 'authenticated', 'authenticated');
select app.bootstrap_organization('Tpa SA', 'tpa', 'd5000000-0000-4000-8000-000000000001', 'Admin');
select app.bootstrap_organization('Tpb SA', 'tpb', 'd5000000-0000-4000-8000-000000000002', 'Otro');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d5000000-0000-4000-8000-000000000001","aal":"aal2","email":"admin@tpa.test"}', true);

-- Registro
insert into public.third_parties (organization_id, name, tax_id, criticality, data_access, compliance, risk_level)
values (app.current_org_id(), 'Nube Andina SAS', ' 900 123 456-7 ', 5, 'personal', 99, 'bajo');
select is((select code from public.third_parties), 'TER-0001', 'Código legible TER-0001');
select is((select tax_id from public.third_parties), '900123456-7', 'Normaliza el NIT');
select is((select compliance from public.third_parties), null::numeric, 'El cumplimiento no se escribe a mano');
select throws_ok($$ insert into public.third_parties (organization_id, name, tax_id) values (app.current_org_id(), 'Duplicado', '900123456-7') $$,
                 '23505', null, 'NIT único por organización');

-- Preguntas base y evaluación
select is(public.third_party_questions_seed(), 16, 'Carga las 16 preguntas base');
select is(public.third_party_questions_seed(), 0, 'No duplica preguntas');
select lives_ok($$ select public.third_party_assessment_create((select id from public.third_parties)) $$, 'Crea la evaluación');
select is((select count(*)::int from public.third_party_answers), 16, 'Criticidad 5: todas las preguntas aplican');
select is((select code from public.third_party_assessments), 'EVT-' || to_char(current_date, 'YYYY') || '-01', 'Código de evaluación');
select throws_ok($$ select public.third_party_assessment_create((select id from public.third_parties)) $$,
                 '23514', null, 'Solo una evaluación en curso por tercero');
select throws_ok($$ select public.third_party_assessment_close((select id from public.third_party_assessments)) $$,
                 '23514', null, 'No cierra con preguntas sin responder');

update public.third_party_answers set answer = 'cumple';
update public.third_party_answers set answer = 'no_cumple', comment = 'Sin plan de continuidad' where code = 'P11';
update public.third_party_answers set answer = 'parcial' where code = 'P06';
update public.third_party_answers set answer = 'no_aplica' where code = 'P14';
update public.third_party_answers set question = 'cambiada' where code = 'P01';
select is((select question from public.third_party_answers where code = 'P01') <> 'cambiada', true, 'La pregunta queda congelada');

-- pesos: total aplicable 24 (sin P14); P11 pierde 2 y P06 pierde 1 ⇒ 21/24 = 87.5 %
select is((public.third_party_assessment_close((select id from public.third_party_assessments), 'Revisado') ->> 'cumplimiento')::numeric,
          87.50, 'Cumplimiento ponderado');
select is((select risk_level from public.third_parties), 'alto', 'Riesgo: criticidad 5 × brecha 2 ⇒ alto');
select is((select next_review_on from public.third_parties), (current_date + interval '6 months')::date, 'Criticidad 5 ⇒ revisión en 6 meses');
select is((select compliance from public.third_parties), 87.50, 'El tercero recibe el resultado');
select throws_ok($$ update public.third_party_answers set answer = 'cumple' where code = 'P11' $$,
                 '23514', null, 'Evaluación cerrada no cambia');
select throws_ok($$ delete from public.third_party_assessments $$, '23514', null, 'Evaluación cerrada no se elimina');

-- Plan de seguimiento
select is(public.third_party_generate_plan((select id from public.third_party_assessments)), 2, 'Una actividad por brecha');
select is(public.third_party_generate_plan((select id from public.third_party_assessments)), 0, 'No duplica actividades');
select is((select priority || '/' || (due_on - start_on) from public.actions limit 1), 'alta/30', 'Prioridad y plazo según criticidad');

-- Carga desde Excel
select is((public.third_party_import('[
  {"line":2,"name":"Nube Andina SAS","tax_id":"900123456-7","service":"Hosting","contract_number":"C-1","contract_object":"Alojamiento","start_on":"2026-01-01","end_on":"2026-12-31"},
  {"line":3,"name":"Mensajería Ya","criticality":"2","kind":"proveedor"},
  {"line":4,"name":"","criticality":"9"}
]'::jsonb, false) -> 'errores' ->> 0), 'Fila 4: falta el nombre del tercero.', 'Vista previa con errores');
select lives_ok($$ select public.third_party_import('[
  {"line":2,"name":"Nube Andina SAS","tax_id":"900123456-7","service":"Hosting","contract_number":"C-1","contract_object":"Alojamiento","start_on":"2026-01-01","end_on":"2026-12-31"},
  {"line":3,"name":"Mensajería Ya","criticality":"2","kind":"proveedor","process":"Compras"}
]'::jsonb, true) $$, 'Carga terceros y contratos');
select is((select count(*)::int || '/' || (select count(*) from public.third_party_contracts) from public.third_parties), '2/1',
          'Actualiza por NIT, crea el nuevo y su contrato');

select * from finish();
rollback;
