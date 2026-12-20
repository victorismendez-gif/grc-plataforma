"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail, str } from "@/lib/forms";
import { oneOf, optDate, optText, optUuid } from "@/lib/forms-parse";
import { keysOf } from "@/lib/labels";
import { resolveProcess, resolveResponsible } from "@/lib/resolve";
import { FINDING_SOURCE, FINDING_TYPE, ISHIKAWA, ROOT_CAUSE_METHOD, type AnalysisEntry } from "@/lib/auditing";

const BASE = "/hallazgos";

export async function saveFinding(formData: FormData) {
  const ctx = await requirePermission("findings.write");
  const id = optUuid(formData, "id");
  const path = id ? `${BASE}/${id}` : BASE;
  const title = str(formData, "title").replace(/\s+/g, " ").slice(0, 300);
  if (title.length < 3) fail(path, "Escribe el hallazgo.");
  const owner = await resolveResponsible(str(formData, "owner"));
  const proc = await resolveProcess(str(formData, "process"));
  if (proc.error) fail(path, proc.error);
  const record = {
    title,
    finding_type: oneOf(formData, "finding_type", keysOf(FINDING_TYPE), "nc_menor"),
    description: optText(formData, "description", 4000),
    criterion: optText(formData, "criterion", 1000),
    evidence: optText(formData, "evidence", 4000),
    process_id: proc.id,
    owner_id: owner.id,
    owner_text: owner.text,
    due_on: optDate(formData, "due_on"),
    ...(id ? {} : {
      source: oneOf(formData, "source", keysOf(FINDING_SOURCE).filter((s) => s !== "auditoria" && s !== "continuidad"), "otro"),
      detected_on: optDate(formData, "detected_on") ?? undefined,
    }),
  };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("findings").update(record).eq("id", id);
    if (error) fail(path, dbMessage(error, "No se pudo guardar el hallazgo."));
    revalidatePath(BASE);
    done(path, "Hallazgo actualizado.");
  }
  const { data, error } = await supabase.from("findings").insert({ ...record, organization_id: ctx.organization.id }).select("id, code").single();
  if (error || !data) fail(path, dbMessage(error, "No se pudo registrar el hallazgo."));
  revalidatePath(BASE);
  redirect(`${BASE}/${data.id}?ok=${encodeURIComponent(`Hallazgo ${data.code} registrado.`)}`);
}

export async function saveAnalysis(formData: FormData) {
  await requirePermission("findings.write");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Hallazgo no válido.");
  const path = `${BASE}/${id}#analisis`;
  const method = str(formData, "root_cause_method");
  const analysis: AnalysisEntry[] = [];
  if (method === "cinco_porques") {
    for (let k = 1; k <= 5; k++) {
      const t = optText(formData, `why_${k}`, 1000);
      if (t) analysis.push({ label: `¿Por qué? ${k}`, text: t });
    }
  } else if (method === "ishikawa") {
    ISHIKAWA.forEach((c, k) => {
      const t = optText(formData, `ish_${k}`, 1000);
      if (t) analysis.push({ label: c, text: t });
    });
  }
  const supabase = await createClient();
  const { error } = await supabase.from("findings").update({
    correction: optText(formData, "correction", 4000),
    root_cause_method: method in ROOT_CAUSE_METHOD ? method : null,
    analysis,
    root_cause: optText(formData, "root_cause", 4000),
    similar_check: optText(formData, "similar_check", 2000),
  }).eq("id", id);
  if (error) fail(path, dbMessage(error, "No se pudo guardar el análisis."));
  done(path, "Análisis guardado.");
}

export async function addFindingAction(formData: FormData) {
  await requirePermission("findings.write");
  const id = optUuid(formData, "finding_id");
  if (!id) fail(BASE, "Hallazgo no válido.");
  const path = `${BASE}/${id}#acciones`;
  const owner = await resolveResponsible(str(formData, "owner"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("finding_add_action", {
    p_finding: id,
    p_title: str(formData, "title").slice(0, 280),
    p_description: optText(formData, "description", 4000),
    p_owner_id: owner.id,
    p_owner_text: owner.text,
    p_due: optDate(formData, "due_on"),
  });
  if (error) fail(path, dbMessage(error, "No se pudo agregar la acción."));
  revalidatePath("/plan");
  done(path, "Acción agregada al «Plan de acciones correctivas».");
}

export async function closeFinding(formData: FormData) {
  await requirePermission("findings.read");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Hallazgo no válido.");
  const path = `${BASE}/${id}#cierre`;
  const eff = str(formData, "effective");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finding_close", {
    p_id: id, p_effective: eff === "si" ? true : eff === "no" ? false : null, p_notes: str(formData, "notes").slice(0, 4000),
  });
  if (error) fail(path, dbMessage(error, "No se pudo cerrar el hallazgo."));
  revalidatePath(BASE);
  done(path, data === "cerrado" ? "Hallazgo cerrado." : "Acciones no eficaces: el hallazgo vuelve a tratamiento. Define una nueva acción.");
}

export async function cancelFinding(formData: FormData) {
  await requirePermission("findings.verify");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Hallazgo no válido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("finding_cancel", { p_id: id, p_reason: str(formData, "reason") });
  if (error) fail(`${BASE}/${id}`, dbMessage(error, "No se pudo anular."));
  revalidatePath(BASE);
  done(`${BASE}/${id}`, "Hallazgo anulado.");
}

export async function deleteFinding(formData: FormData) {
  await requirePermission("findings.write");
  const id = optUuid(formData, "id");
  if (!id) fail(BASE, "Hallazgo no válido.");
  const supabase = await createClient();
  const { error } = await supabase.from("findings").delete().eq("id", id);
  if (error) fail(`${BASE}/${id}`, dbMessage(error, "No se pudo eliminar."));
  revalidatePath(BASE);
  done(BASE, "Hallazgo eliminado.");
}
