-- Continuidad: BIA, dependencias, planes, pruebas, indicadores y avisos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(35);

insert into auth.users (id, email, aud, role) values
  ('d8000000-0000-4000-8000-000000000001', 'admin@cna.test', 'authenticated', 'authenticated'),
  ('d8000000-0000-4000-8000-000000000002', 'resp@cna.test', 'authenticated', 'authenticated'),
  ('d8000000-0000-4000-8000-000000000003', 'otro@cnb.test', 'authenticated', 'authenticated');
select app.bootstrap_organization('Cna SA', 'cna', 'd8000000-0000-4000-8000-000000000001', 'Admin');
select app.bootstrap_organization('Cnb SA', 'cnb', 'd8000000-0000-4000-8000-000000000003', 'Otro');
insert into public.profiles (id, organization_id, email, full_name)
select 'd8000000-0000-4000-8000-000000000002', id, 'resp@cna.test', 'Responsable' from public.organizations where slug = 'cna';
insert into public.user_roles (organization_id, user_id, role_id)
select r.organization_id, 'd8000000-0000-4000-8000-000000000002', r.id from public.roles r join public.organizations o on o.id = r.organization_id
 where o.slug = 'cna' and r.code = 'responsable_area';

select ok(exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                   where r.code = 'responsable_area' and rp.permission_code = 'continuity.write'), 'Responsable de área diligencia el BIA');
select ok(not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                       where r.code = 'responsable_area' and rp.permission_code = 'continuity.approve'), 'Responsable de área no aprueba');

insert into public.processes (organization_id, name, criticality) select id, x.n, x.c from public.organizations, (values ('Pagos', 5), ('Tecnología', 4), ('Nómina', 2)) x(n, c) where slug = 'cna';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d8000000-0000-4000-8000-000000000002","aal":"aal2","email":"resp@cna.test"}', true);

insert into public.bia_analyses (organization_id, title, status) values (app.current_org_id(), 'BIA 2027', 'aprobado');
select is((select code || '/' || status from public.bia_analyses), 'BIA-' || to_char(current_date, 'YYYY') || '-01/borrador', 'Código y estado inicial forzado');
insert into public.bia_processes (organization_id, analysis_id, process_id, owner_id)
select app.current_org_id(), a.id, p.id, auth.uid() from public.bia_analyses a, public.processes p where p.name in ('Pagos', 'Tecnología');
select is((select count(*)::int from public.bia_processes where status = 'pendiente'), 2, 'Procesos pendientes al agregarlos');
select throws_ok($$ update public.bia_processes set mtpd_hours = 4, rto_hours = 8 where process_id = (select id from public.processes where name = 'Pagos') $$,
                 '23514', null, 'El RTO no puede superar el MTPD');
update public.bia_processes set impact_financial = 5, impact_operational = 4, impact_legal = 3, impact_reputational = 4, impact_customer = 5,
       mtpd_hours = 8, rto_hours = 4, rpo_hours = 1, status = 'validado'
 where process_id = (select id from public.processes where name = 'Pagos');
select is((select status || '/' || max_impact || '/' || tier from public.bia_processes where process_id = (select id from public.processes where name = 'Pagos')),
          'diligenciado/5/1', 'Diligenciado (no se valida a mano), impacto máximo y nivel 1');
update public.bia_processes set impact_financial = 3, impact_operational = 5, impact_legal = 2, impact_reputational = 2, impact_customer = 3,
       mtpd_hours = 72, rto_hours = 48, rpo_hours = 24
 where process_id = (select id from public.processes where name = 'Tecnología');
select is((select tier from public.bia_processes where process_id = (select id from public.processes where name = 'Tecnología')), 3::smallint, 'RTO 48 h ⇒ nivel 3');

-- Dependencias: Pagos depende de Tecnología (RTO 48 > 4) y de un tercero sin cláusula de continuidad
reset role;
insert into public.third_parties (organization_id, name) select id, 'Procesador SA' from public.organizations where slug = 'cna';
set local role authenticated;
insert into public.bia_dependencies (organization_id, entry_id, kind, process_id)
select app.current_org_id(), b.id, 'proceso', (select id from public.processes where name = 'Tecnología')
  from public.bia_processes b where b.process_id = (select id from public.processes where name = 'Pagos');
insert into public.bia_dependencies (organization_id, entry_id, kind, third_party_id)
select app.current_org_id(), b.id, 'tercero', (select id from public.third_parties)
  from public.bia_processes b where b.process_id = (select id from public.processes where name = 'Pagos');
select throws_ok($$ insert into public.bia_dependencies (organization_id, entry_id, kind) select app.current_org_id(), id, 'otro' from public.bia_processes limit 1 $$,
                 '23514', null, 'Dependencia «otro» exige nombre');
select is((select count(*)::int from public.bia_dependency_gaps where gap is not null), 2, 'Dos brechas de dependencias');
reset role;
insert into public.third_party_contracts (organization_id, party_id, object, clauses)
select organization_id, id, 'Procesamiento de pagos', '{"continuidad": true}' from public.third_parties;
set local role authenticated;
select is((select count(*)::int from public.bia_dependency_gaps where gap is not null), 1, 'Contrato con cláusula de continuidad cierra la brecha');

-- Validación y aprobación (quien aprueba)
select throws_ok($$ select public.bia_validate_process((select id from public.bia_processes limit 1)) $$, '42501', null, 'El responsable no valida');
select set_config('request.jwt.claims', '{"sub":"d8000000-0000-4000-8000-000000000001","aal":"aal2","email":"admin@cna.test"}', true);
select lives_ok($$ select public.bia_validate_process(id) from public.bia_processes where process_id = (select id from public.processes where name = 'Pagos') $$, 'Valida Pagos');
select throws_ok($$ select public.bia_approve((select id from public.bia_analyses)) $$, '23514', null, 'Faltan procesos por validar');
select lives_ok($$ select public.bia_validate_process(id) from public.bia_processes where status = 'diligenciado' $$, 'Valida Tecnología');
select lives_ok($$ select public.bia_approve((select id from public.bia_analyses)) $$, 'Aprueba el BIA');
select is((select status || '/' || (next_review_on = (current_date + interval '12 months')::date) from public.bia_analyses), 'aprobado/true', 'Aprobado con revisión a 12 meses');

-- Indicadores
select is((public.continuity_summary() ->> 'criticos')::int, 1, 'Un proceso crítico (nivel 1-2)');
select is((public.continuity_summary() ->> 'criticos_sin_plan')::int, 1, 'Sin plan aprobado');
select is((public.continuity_summary() ->> 'brechas_dependencias')::int, 1, 'Brecha de dependencia');

-- Editar un BIA aprobado lo devuelve a borrador
update public.bia_processes set workaround = 'Pagos manuales' where process_id = (select id from public.processes where name = 'Pagos');
select is((select status from public.bia_analyses), 'borrador', 'Cambio en BIA aprobado ⇒ borrador');
select is((select status from public.bia_processes where process_id = (select id from public.processes where name = 'Pagos')), 'diligenciado', 'El proceso cambiado pierde la validación');
select lives_ok($$ select public.bia_validate_process(id) from public.bia_processes where status = 'diligenciado' $$, 'Revalida');
select lives_ok($$ select public.bia_approve((select id from public.bia_analyses)) $$, 'Reaprueba');
select ok(public.bia_new_version((select id from public.bia_analyses), 'BIA 2028') is not null, 'Nueva versión');
select is((select count(*)::int from public.bia_processes) || '/' || (select count(*) from public.bia_dependencies), '4/4', 'Copia procesos y dependencias');

-- Plan de continuidad
insert into public.continuity_plans (organization_id, title, owner_id, next_review_on) values (app.current_org_id(), 'Continuidad de pagos', auth.uid(), current_date + 3);
insert into public.continuity_plan_processes (organization_id, plan_id, process_id)
select app.current_org_id(), p.id, pr.id from public.continuity_plans p, public.processes pr where pr.name = 'Pagos';
select throws_ok($$ select public.continuity_plan_approve((select id from public.continuity_plans)) $$, '23514', null, 'Exige líder');
insert into public.continuity_plan_contacts (organization_id, plan_id, role, profile_id) select app.current_org_id(), id, 'lider', auth.uid() from public.continuity_plans;
insert into public.continuity_plan_steps (organization_id, plan_id, phase, action)
select app.current_org_id(), p.id, x.ph, x.a from public.continuity_plans p, (values ('activacion', 'Declarar la contingencia'), ('recuperacion', 'Activar el sitio alterno')) x(ph, a);
update public.continuity_plans set activation_criteria = 'Caída del sistema de pagos por más de 1 hora';
select lives_ok($$ select public.continuity_plan_approve((select id from public.continuity_plans)) $$, 'Aprueba el plan');
select is((select code || '/' || status from public.continuity_plans), 'BCP-001/aprobado', 'Plan aprobado');
select is((public.continuity_summary() ->> 'planes_sin_prueba_12m')::int, 1, 'Plan aprobado sin prueba');

-- Prueba
insert into public.continuity_exercises (organization_id, plan_id, scenario, planned_on, rto_target_hours)
select app.current_org_id(), id, 'Caída del centro de datos', current_date - 1, 4 from public.continuity_plans;
select throws_ok($$ update public.continuity_exercises set status = 'ejecutada' $$, '23514', null, 'Ejecutada exige fecha y resultado');
update public.continuity_exercises set status = 'ejecutada', executed_on = current_date, result = 'con_observaciones', rto_achieved_hours = 6;
select is((public.continuity_summary() ->> 'rto_incumplido_12m')::int || '/' || (public.continuity_summary() ->> 'planes_sin_prueba_12m'), '1/0', 'RTO incumplido y plan probado');
insert into public.findings (organization_id, source, finding_type, title, exercise_id)
select app.current_org_id(), 'continuidad', 'nc_menor', 'RTO superado en la prueba', id from public.continuity_exercises;
select is((select source from public.findings), 'continuidad', 'Hallazgo de la prueba');

-- Avisos
insert into public.continuity_exercises (organization_id, plan_id, scenario, planned_on)
select app.current_org_id(), id, 'Ataque de ransomware', current_date + 2 from public.continuity_plans;
select ok(public.notifications_run() >= 1, 'Genera avisos de continuidad');
select ok(exists (select 1 from public.notifications where kind = 'continuidad'), 'Aviso de prueba próxima');

select set_config('request.jwt.claims', '{"sub":"d8000000-0000-4000-8000-000000000003","aal":"aal2","email":"otro@cnb.test"}', true);
select is((select count(*)::int from public.bia_processes) + (select count(*)::int from public.continuity_plans), 0, 'Aislamiento entre organizaciones');

select * from finish();
rollback;
