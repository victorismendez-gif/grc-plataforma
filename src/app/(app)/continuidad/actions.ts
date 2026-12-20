"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail, str } from "@/lib/forms";
import { oneOf, optDate, optInt, optText, optUuid } from "@/lib/forms-parse";
import { keysOf } from "@/lib/labels";
import { resolveResponsible } from "@/lib/resolve";
import {
  CONTACT_ROLE, DEPENDENCY_KIND, EXERCISE_RESULT, EXERCISE_STATUS, EXERCISE_TYPE, IMPACTS, parseHours, PLAN_PHASE, PLAN_TYPE, timeErrors,
} from "@/lib/continuity";
import { FINDING_TYPE } from "@/lib/auditing";

const BASE = "/continuidad";
const uuid = (v: string) => /^[0-9a-f-]{36}$/.test(v);

// ---------------------------------------------------------------------
// BIA
// ---------------------------------------------------------------------
export async function saveBia(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  const path = id ? `${BASE}/bia/${id}` : `${BASE}/bia`;
  const title = str(formData, "title").replace(/\s+/g, " ").slice(0, 200);
  if (title.length < 3) fail(path, "Escribe el nombre del BIA.");
  const record = { title, scope: optText(formData, "scope", 4000), notes: optText(formData, "notes", 4000) };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("bia_analyses").update(record).eq("id", id);
    if (error) fail(path, dbMessage(error, "No se pudo guardar el BIA."));
    done(path, "BIA actualizado.");
  }
  const { data, error } = await supabase.from("bia_analyses").insert({ ...record, organization_id: ctx.organization.id }).select("id, code").single();
  if (error || !data) fail(path, dbMessage(error, "No se pudo crear el BIA."));
  redirect(`${BASE}/bia/${data.id}?ok=${encodeURIComponent(`BIA ${data.code} creado. Agrega los procesos que se van a analizar.`)}`);
}

export async function addBiaProcesses(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const analysis = optUuid(formData, "analysis_id");
  if (!analysis) fail(`${BASE}/bia`, "BIA no válido.");
  const path = `${BASE}/bia/${analysis}`;
  const supabase = await createClient();
  let ids = formData.getAll("process_ids").map(String).filter(uuid);
  const preset = str(formData, "preset");
  if (preset === "criticos" || preset === "todos") {
    let q = supabase.from("processes").select("id, owner_id").eq("active", true).neq("typology", "subproceso");
    if (preset === "criticos") q = q.gte("criticality", 4);
    const { data } = await q.limit(2000);
    ids = (data ?? []).map((p) => p.id as string);
  }
  if (!ids.length) fail(path, preset === "criticos" ? "No hay procesos con criticidad 4 o 5. Califica la criticidad en Procesos." : "Elige al menos un proceso.");
  const { data: procs } = await supabase.from("processes").select("id, owner_id, owner_text").in("id", ids);
  const { error, count } = await supabase.from("bia_processes").upsert(
    (procs ?? []).map((p) => ({
      organization_id: ctx.organization.id, analysis_id: analysis, process_id: p.id as string,
      owner_id: (p.owner_id as string | null) ?? null, owner_text: (p.owner_id ? null : (p.owner_text as string | null)) ?? null,
    })),
    { onConflict: "analysis_id,process_id", ignoreDuplicates: true, count: "exact" },
  );
  if (error) fail(path, dbMessage(error, "No se pudieron agregar los procesos."));
  done(path, `${count ?? ids.length} proceso(s) agregados al BIA.`);
}

export async function removeBiaProcess(formData: FormData) {
  await requirePermission("continuity.write");
  const analysis = optUuid(formData, "analysis_id");
  const id = optUuid(formData, "id");
  if (!analysis || !id) fail(`${BASE}/bia`, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("bia_processes").delete().eq("id", id);
  if (error) fail(`${BASE}/bia/${analysis}`, dbMessage(error, "No se pudo quitar el proceso."));
  done(`${BASE}/bia/${analysis}`, "Proceso quitado del BIA.");
}

export async function saveBiaProcess(formData: FormData) {
  await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/bia`, "Proceso del BIA no válido.");
  const path = `${BASE}/bia/proceso/${id}`;
  const times = { mtpd: parseHours(formData.get("mtpd_hours")), rto: parseHours(formData.get("rto_hours")), rpo: parseHours(formData.get("rpo_hours")) };
  const errs = timeErrors(times);
  if (errs.length) fail(path, errs.join(" "));
  const owner = await resolveResponsible(str(formData, "owner"));
  const impacts = Object.fromEntries(IMPACTS.map((i) => [i.key, optInt(formData, i.key, 1, 5)]));
  const supabase = await createClient();
  const { error } = await supabase.from("bia_processes").update({
    ...impacts,
    owner_id: owner.id, owner_text: owner.text,
    critical_activities: optText(formData, "critical_activities", 4000),
    impact_notes: optText(formData, "impact_notes", 4000),
    mtpd_hours: times.mtpd, rto_hours: times.rto, rpo_hours: times.rpo,
    mbco: optText(formData, "mbco", 2000),
    peak_periods: optText(formData, "peak_periods", 1000),
    min_staff: optInt(formData, "min_staff", 0, 100000),
    workaround: optText(formData, "workaround", 4000),
  }).eq("id", id);
  if (error) fail(path, dbMessage(error, "No se pudo guardar el análisis del proceso."));
  revalidatePath(BASE);
  done(path, "Análisis guardado.");
}

export async function validateBiaProcess(formData: FormData) {
  await requirePermission("continuity.approve");
  const id = optUuid(formData, "id");
  const back = str(formData, "back") || `${BASE}/bia/proceso/${id}`;
  if (!id) fail(`${BASE}/bia`, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("bia_validate_process", { p_id: id });
  if (error) fail(back, dbMessage(error, "No se pudo validar."));
  done(back, "Proceso validado.");
}

export async function addDependency(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const entry = optUuid(formData, "entry_id");
  if (!entry) fail(`${BASE}/bia`, "Dato no válido.");
  const path = `${BASE}/bia/proceso/${entry}#dependencias`;
  const kind = oneOf(formData, "kind", keysOf(DEPENDENCY_KIND), "otro");
  const ref = optUuid(formData, `ref_${kind}`);
  const processId = kind === "proceso" ? ref : null;
  const name = optText(formData, "name", 200);
  if ((kind === "proceso" || kind === "tipo_activo" || kind === "activo" || kind === "tercero") && !ref) fail(path, "Elige de qué depende.");
  if ((kind === "personal" || kind === "otro") && !name) fail(path, "Escribe el nombre del recurso.");
  const supabase = await createClient();
  const { error } = await supabase.from("bia_dependencies").insert({
    organization_id: ctx.organization.id, entry_id: entry, kind,
    process_id: processId,
    asset_type_id: kind === "tipo_activo" ? ref : null,
    asset_id: kind === "activo" ? ref : null,
    third_party_id: kind === "tercero" ? ref : null,
    name,
    required_rto_hours: parseHours(formData.get("required_rto_hours")) || null,
    notes: optText(formData, "notes", 1000),
  });
  if (error) fail(path, dbMessage(error, "No se pudo agregar la dependencia."));
  done(path, "Dependencia agregada.");
}

export async function removeDependency(formData: FormData) {
  await requirePermission("continuity.write");
  const entry = optUuid(formData, "entry_id");
  const id = optUuid(formData, "id");
  if (!entry || !id) fail(`${BASE}/bia`, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("bia_dependencies").delete().eq("id", id);
  if (error) fail(`${BASE}/bia/proceso/${entry}#dependencias`, dbMessage(error, "No se pudo quitar."));
  done(`${BASE}/bia/proceso/${entry}#dependencias`, "Dependencia quitada.");
}

export async function approveBia(formData: FormData) {
  await requirePermission("continuity.approve");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/bia`, "BIA no válido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("bia_approve", { p_id: id, p_months: optInt(formData, "months", 1, 36) ?? 12 });
  if (error) fail(`${BASE}/bia/${id}`, dbMessage(error, "No se pudo aprobar el BIA."));
  revalidatePath(BASE);
  done(`${BASE}/bia/${id}`, "BIA aprobado. Es la versión vigente.");
}

export async function newBiaVersion(formData: FormData) {
  await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/bia`, "BIA no válido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bia_new_version", { p_id: id, p_title: optText(formData, "title", 200) });
  if (error || !data) fail(`${BASE}/bia/${id}`, dbMessage(error, "No se pudo crear la nueva versión."));
  redirect(`${BASE}/bia/${data as string}?ok=${encodeURIComponent("Nueva versión creada con los datos de la anterior. Actualízala y apruébala.")}`);
}

export async function deleteBia(formData: FormData) {
  await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/bia`, "BIA no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("bia_analyses").delete().eq("id", id);
  if (error) fail(`${BASE}/bia/${id}`, dbMessage(error, "No se pudo eliminar."));
  done(`${BASE}/bia`, "BIA en borrador eliminado.");
}

// ---------------------------------------------------------------------
// Planes
// ---------------------------------------------------------------------
export async function savePlan(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  const path = id ? `${BASE}/planes/${id}` : `${BASE}/planes`;
  const title = str(formData, "title").replace(/\s+/g, " ").slice(0, 200);
  if (title.length < 3) fail(path, "Escribe el nombre del plan.");
  const owner = await resolveResponsible(str(formData, "owner"));
  const record = {
    title,
    plan_type: oneOf(formData, "plan_type", keysOf(PLAN_TYPE), "bcp"),
    objective: optText(formData, "objective", 4000),
    scope: optText(formData, "scope", 4000),
    activation_criteria: optText(formData, "activation_criteria", 4000),
    strategy: optText(formData, "strategy", 8000),
    owner_id: owner.id, owner_text: owner.text,
    version_label: (str(formData, "version_label").trim() || "1.0").slice(0, 20),
    next_review_on: optDate(formData, "next_review_on"),
    document_id: optUuid(formData, "document_id"),
  };
  const supabase = await createClient();
  let planId = id;
  if (id) {
    const { error } = await supabase.from("continuity_plans").update(record).eq("id", id);
    if (error) fail(path, dbMessage(error, "No se pudo guardar el plan."));
  } else {
    const { data, error } = await supabase.from("continuity_plans").insert({ ...record, organization_id: ctx.organization.id }).select("id").single();
    if (error || !data) fail(path, dbMessage(error, "No se pudo crear el plan."));
    planId = data.id as string;
  }
  if (formData.has("process_ids_present")) {
    const ids = formData.getAll("process_ids").map(String).filter(uuid);
    const { error: e1 } = await supabase.from("continuity_plan_processes").delete().eq("plan_id", planId!)
      .not("process_id", "in", `(${ids.join(",") || "00000000-0000-0000-0000-000000000000"})`);
    if (e1) fail(`${BASE}/planes/${planId}`, dbMessage(e1, "No se pudieron actualizar los procesos."));
    if (ids.length) {
      const { error: e2 } = await supabase.from("continuity_plan_processes").upsert(
        ids.map((p) => ({ organization_id: ctx.organization.id, plan_id: planId!, process_id: p })),
        { onConflict: "plan_id,process_id", ignoreDuplicates: true },
      );
      if (e2) fail(`${BASE}/planes/${planId}`, dbMessage(e2, "No se pudieron actualizar los procesos."));
    }
  }
  revalidatePath(BASE);
  if (!id) redirect(`${BASE}/planes/${planId}?ok=${encodeURIComponent("Plan creado. Agrega el árbol de contactos y los pasos por fase.")}`);
  done(path, "Plan guardado. Si estaba aprobado, vuelve a borrador hasta una nueva aprobación.");
}

export async function addStep(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const plan = optUuid(formData, "plan_id");
  if (!plan) fail(`${BASE}/planes`, "Plan no válido.");
  const path = `${BASE}/planes/${plan}#pasos`;
  const action = str(formData, "action").trim().slice(0, 2000);
  if (action.length < 3) fail(path, "Describe la acción.");
  const supabase = await createClient();
  const { error } = await supabase.from("continuity_plan_steps").insert({
    organization_id: ctx.organization.id, plan_id: plan, action,
    phase: oneOf(formData, "phase", keysOf(PLAN_PHASE), "respuesta"),
    sort_order: optInt(formData, "sort_order", 0, 10000) ?? Date.now() % 10000,
    responsible: optText(formData, "responsible", 200),
    target_hours: parseHours(formData.get("target_hours")),
    resources: optText(formData, "resources", 1000),
  });
  if (error) fail(path, dbMessage(error, "No se pudo agregar el paso."));
  done(path, "Paso agregado.");
}

export async function removeStep(formData: FormData) {
  await requirePermission("continuity.write");
  const plan = optUuid(formData, "plan_id");
  const id = optUuid(formData, "id");
  if (!plan || !id) fail(`${BASE}/planes`, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("continuity_plan_steps").delete().eq("id", id);
  if (error) fail(`${BASE}/planes/${plan}#pasos`, dbMessage(error, "No se pudo quitar el paso."));
  done(`${BASE}/planes/${plan}#pasos`, "Paso quitado.");
}

export async function addContact(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const plan = optUuid(formData, "plan_id");
  if (!plan) fail(`${BASE}/planes`, "Plan no válido.");
  const path = `${BASE}/planes/${plan}#contactos`;
  const profile = optUuid(formData, "profile_id");
  const name = optText(formData, "name", 120);
  if (!profile && !name) fail(path, "Elige un usuario o escribe el nombre del contacto.");
  const email = optText(formData, "email", 200);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(path, "El correo no es válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("continuity_plan_contacts").insert({
    organization_id: ctx.organization.id, plan_id: plan, profile_id: profile, name: profile ? null : name,
    role: oneOf(formData, "role", keysOf(CONTACT_ROLE), "equipo"),
    responsibility: optText(formData, "responsibility", 500),
    phone: optText(formData, "phone", 40), email,
  });
  if (error) fail(path, dbMessage(error, "No se pudo agregar el contacto."));
  done(path, "Contacto agregado.");
}

export async function removeContact(formData: FormData) {
  await requirePermission("continuity.write");
  const plan = optUuid(formData, "plan_id");
  const id = optUuid(formData, "id");
  if (!plan || !id) fail(`${BASE}/planes`, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("continuity_plan_contacts").delete().eq("id", id);
  if (error) fail(`${BASE}/planes/${plan}#contactos`, dbMessage(error, "No se pudo quitar."));
  done(`${BASE}/planes/${plan}#contactos`, "Contacto quitado.");
}

export async function approvePlan(formData: FormData) {
  await requirePermission("continuity.approve");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/planes`, "Plan no válido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("continuity_plan_approve", { p_id: id, p_months: optInt(formData, "months", 1, 36) ?? 12 });
  if (error) fail(`${BASE}/planes/${id}`, dbMessage(error, "No se pudo aprobar el plan."));
  revalidatePath(BASE);
  done(`${BASE}/planes/${id}`, "Plan aprobado.");
}

export async function retirePlan(formData: FormData) {
  await requirePermission("continuity.approve");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/planes`, "Plan no válido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("continuity_plan_retire", { p_id: id });
  if (error) fail(`${BASE}/planes/${id}`, dbMessage(error, "No se pudo retirar el plan."));
  revalidatePath(BASE);
  done(`${BASE}/planes/${id}`, "Plan marcado como obsoleto.");
}

export async function deletePlan(formData: FormData) {
  await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  if (!id) fail(`${BASE}/planes`, "Plan no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("continuity_plans").delete().eq("id", id);
  if (error) fail(`${BASE}/planes/${id}`, dbMessage(error, "No se pudo eliminar."));
  done(`${BASE}/planes`, "Plan en borrador eliminado.");
}

// ---------------------------------------------------------------------
// Pruebas
// ---------------------------------------------------------------------
export async function saveExercise(formData: FormData) {
  const ctx = await requirePermission("continuity.write");
  const id = optUuid(formData, "id");
  const path = id ? `${BASE}/pruebas/${id}` : `${BASE}/pruebas`;
  const plan = optUuid(formData, "plan_id");
  const scenario = str(formData, "scenario").trim().slice(0, 2000);
  if (!id && !plan) fail(path, "Elige el plan que se va a probar.");
  if (scenario.length < 3) fail(path, "Describe el escenario de la prueba.");
  const planned = optDate(formData, "planned_on");
  if (!planned) fail(path, "Indica la fecha planeada.");
  const status = oneOf(formData, "status", keysOf(EXERCISE_STATUS), "planificada");
  const result = str(formData, "result");
  const executed = optDate(formData, "executed_on");
  if (status === "ejecutada" && (!executed || !(result in EXERCISE_RESULT))) fail(path, "Para registrarla como ejecutada indica la fecha real y el resultado.");
  const record = {
    exercise_type: oneOf(formData, "exercise_type", keysOf(EXERCISE_TYPE), "escritorio"),
    scenario, objectives: optText(formData, "objectives", 4000), planned_on: planned,
    status, executed_on: executed, result: result in EXERCISE_RESULT ? result : null,
    rto_target_hours: parseHours(formData.get("rto_target_hours")) || null,
    rto_achieved_hours: parseHours(formData.get("rto_achieved_hours")),
    participants: optText(formData, "participants", 2000), lessons: optText(formData, "lessons", 8000),
  };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("continuity_exercises").update(record).eq("id", id);
    if (error) fail(path, dbMessage(error, "No se pudo guardar la prueba."));
    revalidatePath(BASE);
    done(path, "Prueba actualizada.");
  }
  const { data, error } = await supabase.from("continuity_exercises").insert({ ...record, organization_id: ctx.organization.id, plan_id: plan }).select("id, code").single();
  if (error || !data) fail(path, dbMessage(error, "No se pudo programar la prueba."));
  revalidatePath(BASE);
  redirect(`${BASE}/pruebas/${data.id}?ok=${encodeURIComponent(`Prueba ${data.code} programada.`)}`);
}

export async function exerciseFinding(formData: FormData) {
  const ctx = await requirePermission("findings.write");
  const exercise = optUuid(formData, "exercise_id");
  if (!exercise) fail(`${BASE}/pruebas`, "Prueba no válida.");
  const path = `${BASE}/pruebas/${exercise}#hallazgos`;
  const title = str(formData, "title").replace(/\s+/g, " ").slice(0, 300);
  if (title.length < 3) fail(path, "Describe el hallazgo.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("findings").insert({
    organization_id: ctx.organization.id, source: "continuidad", exercise_id: exercise, title,
    finding_type: oneOf(formData, "finding_type", keysOf(FINDING_TYPE), "oportunidad"),
    description: optText(formData, "description", 4000),
  }).select("id, code").single();
  if (error || !data) fail(path, dbMessage(error, "No se pudo registrar el hallazgo."));
  revalidatePath("/hallazgos");
  done(path, `Hallazgo ${data.code} registrado. Trátalo en Hallazgos.`);
}
