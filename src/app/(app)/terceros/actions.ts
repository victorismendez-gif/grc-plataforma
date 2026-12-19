"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail, str } from "@/lib/forms";
import { oneOf, optDate, optInt, optText, optUuid } from "@/lib/forms-parse";
import { keysOf } from "@/lib/labels";
import { resolveProcess, resolveResponsible } from "@/lib/resolve";
import {
  mapTpRows, TP_ACCESS_TYPE, TP_ANSWER, TP_CLAUSES, TP_DATA_ACCESS, TP_DOMAIN, TP_KIND, TP_STATUS,
} from "@/lib/third-party";

const BASE = "/terceros";

export async function saveParty(formData: FormData) {
  const ctx = await requirePermission("third_parties.write");
  const id = optUuid(formData, "id");
  const path = id ? `${BASE}/${id}` : BASE;
  const name = str(formData, "name").replace(/\s+/g, " ").slice(0, 200);
  if (name.length < 2) fail(path, "El nombre del tercero debe tener al menos 2 caracteres.");
  const email = optText(formData, "contact_email", 200);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(path, "El correo de contacto no es válido.");
  const owner = await resolveResponsible(str(formData, "owner"));
  const proc = await resolveProcess(str(formData, "process"));
  if (proc.error) fail(path, proc.error);
  const record = {
    name,
    tax_id: optText(formData, "tax_id", 30),
    kind: oneOf(formData, "kind", keysOf(TP_KIND), "proveedor"),
    service: optText(formData, "service", 1000),
    category: optText(formData, "category", 120),
    criticality: optInt(formData, "criticality", 1, 5),
    data_access: oneOf(formData, "data_access", keysOf(TP_DATA_ACCESS), "ninguna"),
    access_type: oneOf(formData, "access_type", keysOf(TP_ACCESS_TYPE), "ninguno"),
    status: oneOf(formData, "status", keysOf(TP_STATUS), "activo"),
    owner_id: owner.id,
    owner_text: owner.text,
    process_id: proc.id,
    contact_name: optText(formData, "contact_name", 120),
    contact_email: email,
    contact_phone: optText(formData, "contact_phone", 40),
    country: optText(formData, "country", 80),
    next_review_on: optDate(formData, "next_review_on"),
    notes: optText(formData, "notes", 4000),
  };
  const supabase = await createClient();
  const nitMsg = (e: { code?: string; message?: string }) =>
    e.code === "23505" ? "Ya existe un tercero con ese NIT." : dbMessage(e, "No se pudo guardar el tercero.");
  if (id) {
    const { error } = await supabase.from("third_parties").update(record).eq("id", id);
    if (error) fail(path, nitMsg(error));
    revalidatePath(BASE);
    done(path, "Tercero actualizado.");
  }
  const { data, error } = await supabase.from("third_parties").insert({ ...record, organization_id: ctx.organization.id }).select("id, code").single();
  if (error || !data) fail(path, nitMsg(error ?? {}));
  revalidatePath(BASE);
  redirect(`${BASE}/${data.id}?ok=${encodeURIComponent(`Tercero ${data.code} creado. Registra su contrato y evalúalo.`)}`);
}

export async function deleteParty(formData: FormData) {
  await requirePermission("third_parties.write");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Tercero no válido.");
  if (str(formData, "confirm").trim().toUpperCase() !== "ELIMINAR") fail(`${BASE}/${id}`, "Escribe ELIMINAR para confirmar.");
  const supabase = await createClient();
  const { error } = await supabase.from("third_parties").delete().eq("id", id);
  if (error) fail(`${BASE}/${id}`, dbMessage(error, "No se pudo eliminar el tercero."));
  revalidatePath(BASE);
  done(BASE, "Tercero eliminado. Sus contratos y evaluaciones quedan en la trazabilidad.");
}

export async function saveContract(formData: FormData) {
  const ctx = await requirePermission("third_parties.write");
  const party = optUuid(formData, "party_id");
  if (!party) fail(BASE, "Tercero no válido.");
  const path = `${BASE}/${party}`;
  const id = optUuid(formData, "id");
  const object = str(formData, "object").replace(/\s+/g, " ").slice(0, 500);
  if (object.length < 2) fail(path, "Escribe el objeto del contrato.");
  const start = optDate(formData, "start_on");
  const end = optDate(formData, "end_on");
  if (start && end && end < start) fail(path, "La fecha de fin es anterior a la de inicio.");
  const clauses: Record<string, boolean> = {};
  for (const k of Object.keys(TP_CLAUSES)) clauses[k] = formData.get(`clause_${k}`) === "on";
  const record = {
    number: optText(formData, "number", 60),
    object,
    start_on: start,
    end_on: end,
    clauses,
    document_id: optUuid(formData, "document_id"),
    notes: optText(formData, "notes", 2000),
    active: formData.get("active") !== "false",
  };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("third_party_contracts").update(record).eq("id", id)
    : await supabase.from("third_party_contracts").insert({ ...record, organization_id: ctx.organization.id, party_id: party });
  if (error) fail(path, dbMessage(error, "No se pudo guardar el contrato."));
  revalidatePath(BASE);
  done(path, id ? "Contrato actualizado." : "Contrato registrado.");
}

export async function deleteContract(formData: FormData) {
  await requirePermission("third_parties.write");
  const party = optUuid(formData, "party_id");
  const id = optUuid(formData, "id");
  if (!party || !id) fail(BASE, "Contrato no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("third_party_contracts").delete().eq("id", id);
  if (error) fail(`${BASE}/${party}`, dbMessage(error, "No se pudo eliminar el contrato."));
  revalidatePath(BASE);
  done(`${BASE}/${party}`, "Contrato eliminado.");
}

// --- Evaluaciones -----------------------------------------------------
export async function startAssessment(formData: FormData) {
  await requirePermission("third_parties.write");
  const party = optUuid(formData, "party_id");
  if (!party) fail(BASE, "Tercero no válido.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("third_party_assessment_create", { p_party: party });
  if (error || !data) fail(`${BASE}/${party}`, dbMessage(error, "No se pudo crear la evaluación."));
  redirect(`${BASE}/evaluaciones/${data as string}?ok=${encodeURIComponent("Evaluación creada. Responde cada pregunta con la evidencia del tercero.")}`);
}

/** Guarda las respuestas; si close=1, además cierra y calcula el resultado. */
export async function saveAnswers(formData: FormData) {
  await requirePermission("third_parties.write");
  const id = optUuid(formData, "assessment_id");
  if (!id) fail(BASE, "Evaluación no válida.");
  const path = `${BASE}/evaluaciones/${id}`;
  const supabase = await createClient();
  const { data: answers, error: e1 } = await supabase.from("third_party_answers").select("id, answer, comment").eq("assessment_id", id).limit(500);
  if (e1) fail(path, dbMessage(e1, "No se pudo leer la evaluación."));
  const valid = new Set(Object.keys(TP_ANSWER));
  for (const a of answers ?? []) {
    const raw = str(formData, `a_${a.id}`);
    const answer = valid.has(raw) ? raw : null;
    const comment = optText(formData, `c_${a.id}`, 2000);
    if (answer === a.answer && comment === a.comment) continue;
    const { error } = await supabase.from("third_party_answers").update({ answer, comment }).eq("id", a.id);
    if (error) fail(path, dbMessage(error, "No se pudieron guardar las respuestas."));
  }
  const summary = optText(formData, "summary", 4000);
  const assessed = optDate(formData, "assessed_on");
  await supabase.from("third_party_assessments").update({ summary, ...(assessed ? { assessed_on: assessed } : {}) }).eq("id", id);
  if (str(formData, "close") === "1") {
    const { data, error } = await supabase.rpc("third_party_assessment_close", { p_id: id, p_summary: summary });
    if (error) fail(path, dbMessage(error, "No se pudo cerrar la evaluación."));
    const r = data as { cumplimiento: number; riesgo: string; proxima_revision: string };
    revalidatePath(BASE);
    done(path, `Evaluación cerrada: cumplimiento ${r.cumplimiento} %, riesgo ${r.riesgo}. Próxima evaluación: ${r.proxima_revision}.`);
  }
  done(path, "Respuestas guardadas.");
}

export async function generatePlan(formData: FormData) {
  await requirePermission("plans.write");
  const id = optUuid(formData, "assessment_id");
  if (!id) fail(BASE, "Evaluación no válida.");
  const path = `${BASE}/evaluaciones/${id}`;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("third_party_generate_plan", { p_assessment: id });
  if (error) fail(path, dbMessage(error, "No se pudo generar el plan."));
  const n = Number(data ?? 0);
  revalidatePath("/plan");
  done(path, n ? `${n} actividad(es) agregadas al «Plan de seguimiento a terceros».` : "Las brechas de esta evaluación ya están en el plan.");
}

export async function deleteAssessment(formData: FormData) {
  await requirePermission("third_parties.write");
  const id = optUuid(formData, "assessment_id");
  const party = optUuid(formData, "party_id");
  if (!id || !party) fail(BASE, "Evaluación no válida.");
  const supabase = await createClient();
  const { error } = await supabase.from("third_party_assessments").delete().eq("id", id);
  if (error) fail(`${BASE}/evaluaciones/${id}`, dbMessage(error, "No se pudo eliminar la evaluación."));
  done(`${BASE}/${party}`, "Evaluación en curso eliminada.");
}

// --- Banco de preguntas -----------------------------------------------
const QPATH = `${BASE}/preguntas`;

export async function saveQuestion(formData: FormData) {
  const ctx = await requirePermission("third_parties.write");
  const id = optUuid(formData, "id");
  const question = str(formData, "question").replace(/\s+/g, " ").slice(0, 500);
  if (question.length < 5) fail(QPATH, "Escribe la pregunta.");
  const code = str(formData, "code").replace(/\s+/g, "").toUpperCase().slice(0, 20);
  if (!code) fail(QPATH, "Escribe el código de la pregunta.");
  const record = {
    code,
    question,
    domain: oneOf(formData, "domain", keysOf(TP_DOMAIN), "seguridad"),
    guidance: optText(formData, "guidance", 1000),
    weight: optInt(formData, "weight", 1, 3) ?? 1,
    min_criticality: optInt(formData, "min_criticality", 1, 5) ?? 1,
    sort_order: optInt(formData, "sort_order", 0, 100000) ?? 0,
    active: formData.get("active") === "on",
  };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from("third_party_questions").update(record).eq("id", id)
    : await supabase.from("third_party_questions").insert({ ...record, organization_id: ctx.organization.id });
  if (error) fail(QPATH, error.code === "23505" ? `Ya existe una pregunta con el código ${code}.` : dbMessage(error, "No se pudo guardar la pregunta."));
  done(QPATH, id ? `Pregunta ${code} actualizada. Aplica a las evaluaciones nuevas.` : `Pregunta ${code} agregada.`);
}

export async function seedQuestions() {
  await requirePermission("third_parties.write");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("third_party_questions_seed");
  if (error) fail(QPATH, dbMessage(error, "No se pudieron cargar las preguntas base."));
  done(QPATH, Number(data) ? `${data} pregunta(s) base agregadas.` : "Ya tienes todas las preguntas base.");
}

// --- Carga desde Excel ------------------------------------------------
export type TpImportResult = { ok: boolean; errors?: string[]; nuevos?: number; actualizados?: number; contratos?: number };

export async function importParties(raw: Record<string, unknown>[], apply: boolean, headerLine = 1): Promise<TpImportResult> {
  await requirePermission("third_parties.write");
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5000) return { ok: false, errors: ["El archivo debe tener entre 1 y 5.000 filas."] };
  const mapped = mapTpRows(raw, headerLine);
  if (mapped.errors.length) return { ok: false, errors: mapped.errors };
  if (!mapped.rows.length) return { ok: false, errors: ["No hay filas con terceros."] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("third_party_import", { p_rows: mapped.rows, p_apply: apply });
  if (error) return { ok: false, errors: [dbMessage(error, "No se pudo cargar el archivo.")] };
  const r = data as { nuevos: number; actualizados: number; contratos: number; errores: string[] };
  if (apply) revalidatePath(BASE);
  return { ok: (r.errores ?? []).length === 0, errors: r.errores, nuevos: r.nuevos, actualizados: r.actualizados, contratos: r.contratos };
}
