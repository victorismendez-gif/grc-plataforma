"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail, str } from "@/lib/forms";
import { oneOf, optDate, optInt, optText, optUuid } from "@/lib/forms-parse";
import { keysOf } from "@/lib/labels";
import { AUDIT_METHOD, AUDIT_STATUS, AUDIT_TYPE, ITEM_RESULT, TEAM_ROLE } from "@/lib/auditing";

const BASE = "/auditorias";

// --- Programa anual -----------------------------------------------------
export async function saveProgram(formData: FormData) {
  const ctx = await requirePermission("audits.lead");
  const id = optUuid(formData, "id");
  const year = optInt(formData, "year", 2000, 2100);
  if (!year) fail(BASE, "Indica el año del programa.");
  const path = `${BASE}?anio=${year}`;
  const record = {
    year,
    title: str(formData, "title").replace(/\s+/g, " ").slice(0, 200) || `Programa de auditoría ${year}`,
    objectives: optText(formData, "objectives", 4000),
    scope: optText(formData, "scope", 4000),
    criteria: optText(formData, "criteria", 2000),
    risks: optText(formData, "risks", 4000),
    resources: optText(formData, "resources", 2000),
  };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("audit_programs").update(record).eq("id", id)
    : await supabase.from("audit_programs").insert({ ...record, organization_id: ctx.organization.id });
  if (error) fail(path, error.code === "23505" ? `Ya existe el programa ${year}.` : dbMessage(error, "No se pudo guardar el programa."));
  done(path, id ? "Programa actualizado." : `Programa ${year} creado.`);
}

export async function approveProgram(formData: FormData) {
  await requirePermission("audits.lead");
  const id = optUuid(formData, "id");
  const year = str(formData, "year");
  const path = `${BASE}?anio=${year}`;
  if (!id) fail(path, "Programa no válido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("audit_program_approve", { p_id: id });
  if (error) fail(path, dbMessage(error, "No se pudo aprobar el programa."));
  done(path, "Programa aprobado.");
}

// --- Auditoría ----------------------------------------------------------
export async function saveAudit(formData: FormData) {
  const ctx = await requirePermission("audits.lead");
  const id = optUuid(formData, "id");
  const path = id ? `${BASE}/${id}` : BASE;
  const title = str(formData, "title").replace(/\s+/g, " ").slice(0, 200);
  if (title.length < 3) fail(path, "Escribe el nombre de la auditoría.");
  const start = optDate(formData, "planned_start");
  const end = optDate(formData, "planned_end");
  if (start && end && end < start) fail(path, "La fecha de fin es anterior a la de inicio.");
  const record = {
    title,
    program_id: optUuid(formData, "program_id"),
    audit_type: oneOf(formData, "audit_type", keysOf(AUDIT_TYPE), "interna"),
    method: oneOf(formData, "method", keysOf(AUDIT_METHOD), "presencial"),
    objective: optText(formData, "objective", 4000),
    scope: optText(formData, "scope", 4000),
    criteria: optText(formData, "criteria", 2000),
    third_party_id: optUuid(formData, "third_party_id"),
    planned_start: start,
    planned_end: end,
  };
  const supabase = await createClient();
  let auditId = id;
  if (id) {
    const { error } = await supabase.from("audits").update(record).eq("id", id);
    if (error) fail(path, dbMessage(error, "No se pudo guardar la auditoría."));
  } else {
    const { data, error } = await supabase.from("audits").insert({ ...record, organization_id: ctx.organization.id }).select("id").single();
    if (error || !data) fail(path, dbMessage(error, "No se pudo crear la auditoría."));
    auditId = data.id as string;
  }
  // Normas (criterios) y procesos auditados
  const sync = async (table: "audit_frameworks" | "audit_processes", col: "framework_id" | "process_id", field: string) => {
    if (!formData.has(`${field}_present`)) return;
    const ids = formData.getAll(field).map(String).filter(Boolean);
    const { error: e1 } = await supabase.from(table).delete().eq("audit_id", auditId!)
      .not(col, "in", `(${ids.join(",") || "00000000-0000-0000-0000-000000000000"})`);
    if (e1) fail(`${BASE}/${auditId}`, dbMessage(e1, "No se pudieron actualizar los criterios."));
    if (ids.length) {
      const { error: e2 } = await supabase.from(table).upsert(
        ids.map((v) => ({ organization_id: ctx.organization.id, audit_id: auditId!, [col]: v })),
        { onConflict: `audit_id,${col}`, ignoreDuplicates: true },
      );
      if (e2) fail(`${BASE}/${auditId}`, dbMessage(e2, "No se pudieron actualizar los criterios."));
    }
  };
  await sync("audit_frameworks", "framework_id", "framework_ids");
  await sync("audit_processes", "process_id", "process_ids");
  revalidatePath(BASE);
  if (!id) redirect(`${BASE}/${auditId}?ok=${encodeURIComponent("Auditoría creada. Define el equipo y genera la lista de verificación.")}`);
  done(path, "Auditoría actualizada.");
}

export async function saveReport(formData: FormData) {
  await requirePermission("audits.lead");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Auditoría no válida.");
  const supabase = await createClient();
  const { error } = await supabase.from("audits")
    .update({ conclusion: optText(formData, "conclusion", 8000), strengths: optText(formData, "strengths", 4000) }).eq("id", id);
  if (error) fail(`${BASE}/${id}`, dbMessage(error, "No se pudo guardar el informe."));
  done(`${BASE}/${id}#informe`, "Conclusiones guardadas.");
}

export async function setAuditStatus(formData: FormData) {
  await requirePermission("audits.lead");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Auditoría no válida.");
  const status = oneOf(formData, "status", keysOf(AUDIT_STATUS), "planificada");
  const supabase = await createClient();
  const { error } = await supabase.rpc("audit_set_status", { p_id: id, p_status: status });
  if (error) fail(`${BASE}/${id}`, dbMessage(error, "No se pudo cambiar el estado."));
  revalidatePath(BASE);
  done(`${BASE}/${id}`, `Auditoría en estado «${AUDIT_STATUS[status]}».`);
}

export async function deleteAudit(formData: FormData) {
  await requirePermission("audits.lead");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Auditoría no válida.");
  const supabase = await createClient();
  const { error } = await supabase.from("audits").delete().eq("id", id);
  if (error) fail(`${BASE}/${id}`, dbMessage(error, "No se pudo eliminar la auditoría."));
  revalidatePath(BASE);
  done(BASE, "Auditoría eliminada.");
}

// --- Equipo -------------------------------------------------------------
export async function addMember(formData: FormData) {
  const ctx = await requirePermission("audits.lead");
  const audit = optUuid(formData, "audit_id");
  if (!audit) fail(BASE, "Auditoría no válida.");
  const path = `${BASE}/${audit}`;
  const profile = optUuid(formData, "profile_id");
  const text = optText(formData, "member_text", 120);
  if (!profile && !text) fail(path, "Elige un usuario o escribe el nombre del auditor externo.");
  const supabase = await createClient();
  const { error } = await supabase.from("audit_team").insert({
    organization_id: ctx.organization.id, audit_id: audit, profile_id: profile, member_text: profile ? null : text,
    role: oneOf(formData, "role", keysOf(TEAM_ROLE), "auditor"),
  });
  if (error) fail(path, error.code === "23505" ? "Esa persona ya está en el equipo o ya hay un auditor líder." : dbMessage(error, "No se pudo agregar."));
  done(path, "Equipo actualizado.");
}

export async function removeMember(formData: FormData) {
  await requirePermission("audits.lead");
  const audit = optUuid(formData, "audit_id");
  const id = optUuid(formData, "id");
  if (!audit || !id) fail(BASE, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("audit_team").delete().eq("id", id);
  if (error) fail(`${BASE}/${audit}`, dbMessage(error, "No se pudo quitar."));
  done(`${BASE}/${audit}`, "Equipo actualizado.");
}

// --- Lista de verificación ---------------------------------------------
export async function generateItems(formData: FormData) {
  await requirePermission("audits.read");
  const audit = optUuid(formData, "audit_id");
  if (!audit) fail(BASE, "Auditoría no válida.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("audit_generate_items", { p_audit: audit });
  if (error) fail(`${BASE}/${audit}`, dbMessage(error, "No se pudo generar la lista."));
  done(`${BASE}/${audit}#lista`, Number(data) ? `${data} punto(s) agregados a la lista de verificación.` : "La lista ya tiene todos los requisitos de las normas elegidas.");
}

export async function addItem(formData: FormData) {
  const ctx = await requirePermission("audits.read");
  const audit = optUuid(formData, "audit_id");
  if (!audit) fail(BASE, "Auditoría no válida.");
  const topic = str(formData, "topic").replace(/\s+/g, " ").slice(0, 1000);
  if (topic.length < 2) fail(`${BASE}/${audit}#lista`, "Escribe qué se va a verificar.");
  const clause = optText(formData, "clause", 30);
  const supabase = await createClient();
  const { error } = await supabase.from("audit_items").insert({
    organization_id: ctx.organization.id, audit_id: audit, clause, topic, process_id: optUuid(formData, "process_id"),
    sort_key: `zz ${clause ?? ""} ${Date.now()}`,
  });
  if (error) fail(`${BASE}/${audit}#lista`, dbMessage(error, "No se pudo agregar el punto."));
  done(`${BASE}/${audit}#lista`, "Punto agregado.");
}

/** Guarda resultados y evidencias de toda la lista en un solo envío. */
export async function saveItems(formData: FormData) {
  const ctx = await requirePermission("audits.read");
  const audit = optUuid(formData, "audit_id");
  if (!audit) fail(BASE, "Auditoría no válida.");
  const path = `${BASE}/${audit}#lista`;
  const supabase = await createClient();
  const { data: items, error: e1 } = await supabase.from("audit_items").select("id, result, evidence, process_id").eq("audit_id", audit).limit(3000);
  if (e1) fail(path, dbMessage(e1, "No se pudo leer la lista."));
  const valid = new Set(Object.keys(ITEM_RESULT));
  let n = 0;
  for (const it of items ?? []) {
    if (!formData.has(`r_${it.id}`)) continue;
    const raw = str(formData, `r_${it.id}`);
    const result = valid.has(raw) ? raw : null;
    const evidence = optText(formData, `e_${it.id}`, 4000);
    if (result === it.result && evidence === it.evidence) continue;
    const { error } = await supabase.from("audit_items").update({ result, evidence, auditor_id: ctx.userId }).eq("id", it.id);
    if (error) fail(path, dbMessage(error, "No se pudieron guardar los resultados."));
    n++;
  }
  done(path, n ? `${n} punto(s) actualizados.` : "Sin cambios.");
}

export async function deleteItem(formData: FormData) {
  await requirePermission("audits.lead");
  const audit = optUuid(formData, "audit_id");
  const id = optUuid(formData, "id");
  if (!audit || !id) fail(BASE, "Dato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("audit_items").delete().eq("id", id);
  if (error) fail(`${BASE}/${audit}#lista`, dbMessage(error, "No se pudo quitar el punto."));
  done(`${BASE}/${audit}#lista`, "Punto quitado.");
}

export async function raiseFindings(formData: FormData) {
  await requirePermission("findings.write");
  const audit = optUuid(formData, "audit_id");
  if (!audit) fail(BASE, "Auditoría no válida.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("audit_raise_findings", { p_audit: audit });
  if (error) fail(`${BASE}/${audit}`, dbMessage(error, "No se pudieron registrar los hallazgos."));
  revalidatePath("/hallazgos");
  done(`${BASE}/${audit}#hallazgos`, Number(data) ? `${data} hallazgo(s) registrados. Revisa su tipo y asigna responsables.` : "Todos los resultados ya tienen hallazgo.");
}
