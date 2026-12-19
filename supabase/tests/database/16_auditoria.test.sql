-- Fase 6: auditoría, hallazgos y acciones correctivas.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(30);

insert into auth.users (id, email, aud, role) values
  ('d6000000-0000-4000-8000-000000000001', 'lider@aua.test', 'authenticated', 'authenticated'),
  ('d6000000-0000-4000-8000-000000000002', 'resp@aua.test', 'authenticated', 'authenticated'),
  ('d6000000-0000-4000-8000-000000000003', 'otro@aub.test', 'authenticated', 'authenticated');
select app.bootstrap_organization('Aua SA', 'aua', 'd6000000-0000-4000-8000-000000000001', 'Líder');
select app.bootstrap_organization('Aub SA', 'aub', 'd6000000-0000-4000-8000-000000000003', 'Otro');

-- Segundo usuario de la organización con rol Responsable de área
insert into public.profiles (id, organization_id, email, full_name)
select 'd6000000-0000-4000-8000-000000000002', id, 'resp@aua.test', 'Responsable' from public.organizations where slug = 'aua';
insert into public.user_roles (organization_id, user_id, role_id)
select r.organization_id, 'd6000000-0000-4000-8000-000000000002', r.id from public.roles r join public.organizations o on o.id = r.organization_id
 where o.slug = 'aua' and r.code = 'responsable_area';

-- Norma con dos requisitos auditables hoja y un padre
insert into public.frameworks (organization_id, code, name) select id, 'ISO27001', 'ISO 27001' from public.organizations where slug = 'aua';
insert into public.requirements (organization_id, framework_id, clause, title)
select f.organization_id, f.id, x.c, x.t from public.frameworks f, (values ('5', 'Liderazgo'), ('5.1', 'Liderazgo y compromiso'), ('5.2', 'Política')) x(c, t);
update public.requirements r set parent_id = p.id from public.requirements p where p.clause = '5' and r.clause in ('5.1', '5.2');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d6000000-0000-4000-8000-000000000001","aal":"aal2","email":"lider@aua.test"}', true);

insert into public.audit_programs (organization_id, year, title) values (app.current_org_id(), 2027, 'Programa 2027');
select lives_ok($$ select public.audit_program_approve((select id from public.audit_programs)) $$, 'Aprueba el programa');
select is((select status from public.audit_programs), 'aprobado', 'Programa aprobado');

insert into public.audits (organization_id, program_id, title, status) values (app.current_org_id(), (select id from public.audit_programs), 'Auditoría interna SGSI', 'cerrada');
select is((select code || '/' || status from public.audits), 'AUD-' || to_char(current_date, 'YYYY') || '-01/planificada', 'Código y estado inicial forzado');
select throws_ok($$ select public.audit_generate_items((select id from public.audits)) $$, '23514', null, 'Sin norma no hay lista');
insert into public.audit_frameworks (organization_id, audit_id, framework_id) select app.current_org_id(), a.id, f.id from public.audits a, public.frameworks f;
select is(public.audit_generate_items((select id from public.audits)), 2, 'Lista con los requisitos hoja');
select is(public.audit_generate_items((select id from public.audits)), 0, 'No duplica la lista');
select throws_ok($$ select public.audit_set_status((select id from public.audits), 'en_ejecucion') $$, '23514', null, 'Exige auditor líder');
insert into public.audit_team (organization_id, audit_id, profile_id, role) select app.current_org_id(), id, auth.uid(), 'lider' from public.audits;
select lives_ok($$ select public.audit_set_status((select id from public.audits), 'en_ejecucion') $$, 'Inicia la ejecución');
select is((select actual_start from public.audits), current_date, 'Fecha real de inicio');
select throws_ok($$ select public.audit_set_status((select id from public.audits), 'cerrada') $$, '23514', null, 'No salta a cerrada');
update public.audits set status = 'cerrada';
select is((select status from public.audits), 'en_ejecucion', 'El estado no se edita a mano');

update public.audit_items set result = 'no_conforme', evidence = 'Política sin aprobar' where clause = '5.2';
select throws_ok($$ select public.audit_set_status((select id from public.audits), 'informe') $$, '23514', null, 'Faltan puntos por calificar');
update public.audit_items set result = 'conforme' where clause = '5.1';
select is(public.audit_raise_findings((select id from public.audits)), 1, 'Registra el hallazgo de la no conformidad');
select is((select code || '/' || finding_type || '/' || status from public.findings), 'HAL-' || to_char(current_date, 'YYYY') || '-001/nc_menor/abierto', 'Hallazgo NC menor abierto');
select lives_ok($$ select public.audit_set_status((select id from public.audits), 'informe') $$, 'Pasa a informe');
select throws_ok($$ select public.audit_set_status((select id from public.audits), 'cerrada') $$, '23514', null, 'Cerrar exige conclusión');
update public.audits set conclusion = 'El SGSI es conforme salvo la política.';
select lives_ok($$ select public.audit_set_status((select id from public.audits), 'cerrada') $$, 'Cierra la auditoría');
select throws_ok($$ update public.audit_items set result = 'conforme' $$, '23514', null, 'Auditoría cerrada no cambia');

-- Tratamiento
update public.findings set owner_id = 'd6000000-0000-4000-8000-000000000002', correction = 'Se aprobó la política';
select throws_ok($$ select public.finding_add_action((select id from public.findings), 'Revisar el procedimiento de aprobación') $$,
                 '23514', null, 'La acción correctiva exige causa raíz');
update public.findings set root_cause_method = 'cinco_porques', root_cause = 'No hay responsable de aprobar documentos';
select lives_ok($$ select public.finding_add_action((select id from public.findings), 'Asignar aprobador de documentos') $$, 'Agrega la acción');
select is((select status from public.findings), 'en_tratamiento', 'Con acción pendiente ⇒ en tratamiento');
select is((select p.title || '/' || a.priority from public.actions a join public.action_plans p on p.id = a.plan_id),
          'Plan de acciones correctivas/media', 'Acción en el plan de acciones correctivas');
update public.actions set status = 'terminada', closure_evidence = 'Acta 12', progress = 100;
select is((select status from public.findings), 'por_verificar', 'Acciones terminadas ⇒ por verificar');

-- Verificación de eficacia
select set_config('request.jwt.claims', '{"sub":"d6000000-0000-4000-8000-000000000002","aal":"aal2","email":"resp@aua.test"}', true);
select throws_ok($$ select public.finding_close((select id from public.findings), true, 'ok') $$, '42501', null, 'El responsable no verifica');
select set_config('request.jwt.claims', '{"sub":"d6000000-0000-4000-8000-000000000001","aal":"aal2","email":"lider@aua.test"}', true);
select is(public.finding_close((select id from public.findings), false, 'Siguen documentos sin aprobar'), 'en_tratamiento', 'No eficaz ⇒ vuelve a tratamiento');
select is((select status from public.findings), 'en_tratamiento', 'Requiere una acción nueva');
select lives_ok($$ select public.finding_add_action((select id from public.findings), 'Control mensual de documentos') $$, 'Nueva acción');
update public.actions set status = 'terminada', closure_evidence = 'Informe enero', progress = 100;
select is(public.finding_close((select id from public.findings), true, 'Muestra de 10 documentos aprobados'), 'cerrado', 'Eficaz ⇒ cerrado');
select throws_ok($$ update public.findings set title = 'otro' $$, '23514', null, 'Hallazgo cerrado no cambia');

select set_config('request.jwt.claims', '{"sub":"d6000000-0000-4000-8000-000000000003","aal":"aal2","email":"otro@aub.test"}', true);
select is((select count(*)::int from public.findings) + (select count(*)::int from public.audits), 0, 'Aislamiento entre organizaciones');

select * from finish();
rollback;
