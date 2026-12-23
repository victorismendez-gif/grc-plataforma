-- Listado maestro: criticidad y clasificación de los procesos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(8);

insert into auth.users (id, email, aud, role) values
  ('d9000000-0000-4000-8000-000000000001', 'admin@mca.test', 'authenticated', 'authenticated');
select app.bootstrap_organization('Mca SA', 'mca', 'd9000000-0000-4000-8000-000000000001', 'Admin');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d9000000-0000-4000-8000-000000000001","aal":"aal2","email":"admin@mca.test"}', true);

insert into public.processes (organization_id, code, name, criticality, process_type) values (app.current_org_id(), 'PROC-02', 'Ya calificado', 2, 'apoyo');

select is((public.process_master_import('[
  {"line":2,"code":"MCPR-01","name":"Ventas","typology":"Macroproceso","criticality":"5","classification":"misional"},
  {"line":3,"code":"PROC-02","name":"Ya calificado","typology":"Proceso","parent":"MCPR-01"}
]'::jsonb, false) ->> 'con_criticidad')::int, 1, 'Vista previa cuenta la criticidad');

select lives_ok($$ select public.process_master_import('[
  {"line":2,"code":"MCPR-01","name":"Ventas","typology":"Macroproceso","criticality":"5","classification":"misional"},
  {"line":3,"code":"PROC-02","name":"Ya calificado","typology":"Proceso","parent":"MCPR-01"}
]'::jsonb, true) $$, 'Aplica');
select is((select criticality || '/' || process_type from public.processes where code = 'MCPR-01'), '5/misional', 'Proceso nuevo con criticidad y clasificación');
select is((select criticality || '/' || process_type from public.processes where code = 'PROC-02'), '2/apoyo', 'Celdas vacías no borran lo registrado');

select lives_ok($$ select public.process_master_import('[
  {"line":3,"code":"PROC-02","name":"Ya calificado","typology":"Proceso","criticality":"4","classification":"estrategico"}
]'::jsonb, true) $$, 'Actualiza la calificación');
select is((select criticality || '/' || process_type from public.processes where code = 'PROC-02'), '4/estrategico', 'Criticidad y clasificación actualizadas');

select is(jsonb_array_length(public.process_master_import('[
  {"line":2,"code":"MCPR-01","name":"Ventas","typology":"Macroproceso","criticality":"9","classification":"otra"}
]'::jsonb, false) -> 'errores'), 2, 'Valores inválidos son errores');
select throws_ok($$ select public.process_master_import('[{"line":2,"code":"MCPR-01","name":"Ventas","typology":"Macroproceso","criticality":"9"}]'::jsonb, true) $$,
                 '22023', null, 'No aplica si hay errores');

select * from finish();
rollback;
