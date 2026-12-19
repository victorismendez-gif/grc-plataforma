"use server";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbMessage, done, fail, str } from "@/lib/forms";
import { optText, optUuid } from "@/lib/forms-parse";

/** Guarda las decisiones de aplicabilidad que cambiaron. */
export async function saveSoa(formData: FormData) {
  const ctx = await requirePermission("controls.write");
  const fw = optUuid(formData, "framework_id");
  const path = `/reportes/aplicabilidad${fw ? `?norma=${fw}` : ""}`;
  const ids = formData.getAll("req").map(String).filter((v) => /^[0-9a-f-]{36}$/.test(v));
  const supabase = await createClient();
  const rows: { organization_id: string; requirement_id: string; applicable: boolean; justification: string | null; decided_by: string }[] = [];
  for (const id of ids) {
    const applicable = str(formData, `ap_${id}`) !== "no";
    const justification = optText(formData, `j_${id}`, 2000);
    const before = str(formData, `prev_${id}`);
    if (before === `${applicable ? "si" : "no"}|${justification ?? ""}`) continue;
    if (!applicable && !justification) fail(path, "Toda exclusión necesita justificación.");
    rows.push({ organization_id: ctx.organization.id, requirement_id: id, applicable, justification, decided_by: ctx.userId });
  }
  if (!rows.length) done(path, "Sin cambios.");
  const { error } = await supabase.from("soa_decisions").upsert(rows, { onConflict: "requirement_id" });
  if (error) fail(path, dbMessage(error, "No se pudo guardar la declaración."));
  done(path, `${rows.length} decisión(es) guardadas.`);
}
