-- Fase 7: tablero, pendientes, aplicabilidad y notificaciones.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(18);

insert into auth.users (id, email, aud, role) values
  ('d7000000-0000-4000-8000-000000000001', 'admin@tba.test', 'authenticated', 'authenticated'),
  ('d7000000-0000-4000-8000-000000000002', 'resp@tba.test', 'authenticated', 'authenticated'),
  ('d7000000-0000-4000-8000-000000000003', 'otro@tbb.test', 'authenticated', 'authenticated');
select app.bootstrap_organization('Tba SA', 'tba', 'd7000000-0000-4000-8000-000000000001', 'Admin');
select app.bootstrap_organization('Tbb SA', 'tbb', 'd7000000-0000-4000-8000-000000000003', 'Otro');
insert into public.profiles (id, organization_id, email, full_name)
select 'd7000000-0000-4000-8000-000000000002', id, 'resp@tba.test', 'Responsable' from public.organizations where slug = 'tba';
insert into public.user_roles (organization_id, user_id, role_id)
select r.organization_id, 'd7000000-0000-4000-8000-000000000002', r.id from public.roles r join public.organizations o on o.id = r.organization_id
 where o.slug = 'tba' and r.code = 'consulta';

-- Datos: plan con actividad vencida del responsable y otra lejana
insert into public.action_plans (organization_id, title) select id, 'Plan general' from public.organizations where slug = 'tba';
insert into public.actions (organization_id, plan_id, title, owner_id, due_on)
select p.organization_id, p.id, x.t, 'd7000000-0000-4000-8000-000000000002', x.d
  from public.action_plans p, (values ('Actividad vencida', current_date - 2), ('Actividad lejana', current_date + 90)) x(t, d);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d7000000-0000-4000-8000-000000000001","aal":"aal2","email":"admin@tba.test"}', true);

select ok(public.dashboard_summary() ? 'riesgos' and public.dashboard_summary() ? 'hallazgos', 'El administrador ve todos los bloques');
select is((public.dashboard_summary() -> 'acciones' ->> 'vencidas')::int, 1, 'Cuenta actividades vencidas');
select is((public.dashboard_summary() -> 'acciones' ->> 'abiertas')::int, 2, 'Cuenta actividades abiertas');
select is(jsonb_array_length(public.my_pending() -> 'acciones'), 0, 'El administrador no tiene actividades propias');

-- Generación de notificaciones
select is(public.notifications_run(), 1, 'Una notificación: la actividad vencida');
select is(public.notifications_run(), 0, 'No se repite');
update public.notification_settings set days_before = 60;
select is((select days_before from public.notification_settings), 60::smallint, 'Configura la anticipación');
select is((select count(*)::int from public.notifications), 0, 'El administrador no ve notificaciones ajenas');

-- Política publicada por aceptar ⇒ notificación a cada persona
reset role;
insert into public.documents (organization_id, code, title, doc_type, requires_acknowledgment)
select id, 'POL-01', 'Política de seguridad', 'politica', true from public.organizations where slug = 'tba';
insert into public.document_versions (organization_id, document_id, version_no, status)
select organization_id, id, 1, 'publicado' from public.documents where code = 'POL-01';
set local role authenticated;
select is(public.notifications_run(), 2, 'Política por aceptar para las dos personas');

select set_config('request.jwt.claims', '{"sub":"d7000000-0000-4000-8000-000000000002","aal":"aal2","email":"resp@tba.test"}', true);
select is((select count(*)::int from public.notifications), 2, 'El responsable ve sus dos notificaciones');
select is(jsonb_array_length(public.my_pending() -> 'acciones'), 2, 'Pendientes: sus dos actividades');
select is(jsonb_array_length(public.my_pending() -> 'politicas'), 1, 'Pendientes: la política por aceptar');
select ok(public.dashboard_summary() ? 'acciones', 'Consulta ve los indicadores que puede leer');
select throws_ok($$ select public.notifications_run() $$, '42501', null, 'Sin permiso de configurar no ejecuta');
select throws_ok($$ update public.notifications set title = 'x' $$, '42501', null, 'Solo puede cambiar la fecha de lectura');
select is(public.notifications_mark_read(), 2, 'Marca todas como leídas');
select throws_ok($$ insert into public.soa_decisions (organization_id, requirement_id) values (app.current_org_id(), gen_random_uuid()) $$,
                 '42501', null, 'Consulta no decide la aplicabilidad');

select set_config('request.jwt.claims', '{"sub":"d7000000-0000-4000-8000-000000000003","aal":"aal2","email":"otro@tbb.test"}', true);
select is((public.dashboard_summary() -> 'acciones' ->> 'abiertas')::int, 0, 'Aislamiento entre organizaciones');

select * from finish();
rollback;
