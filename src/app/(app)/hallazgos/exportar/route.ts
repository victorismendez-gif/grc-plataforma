import { NextResponse } from "next/server";
import { getSessionState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import { FINDING_SOURCE, FINDING_STATUS, FINDING_TYPE, ROOT_CAUSE_METHOD } from "@/lib/auditing";
import { buildXlsx, STYLE, type Cell } from "@/lib/xlsx-writer";

type Row = {
  code: string; title: string; finding_type: string; source: string; status: string; detected_on: string; due_on: string | null;
  description: string | null; criterion: string | null; evidence: string | null; correction: string | null; root_cause_method: string | null;
  root_cause: string | null; owner_id: string | null; owner_text: string | null; closed_at: string | null; effective: boolean | null;
  audit: { code: string } | null; process: { name: string } | null; actions: { status: string }[];
};

const HEADERS = ["Código", "Hallazgo", "Tipo", "Origen", "Auditoría", "Proceso", "Detectado", "Fecha límite", "Responsable", "Descripción",
  "Criterio", "Evidencia", "Corrección", "Método", "Causa raíz", "Acciones (terminadas/total)", "Estado", "Eficaz", "Cerrado"];

/** GET /hallazgos/exportar → registro de hallazgos y acciones correctivas. */
export async function GET() {
  const state = await getSessionState();
  if (state.status !== "ok" || !state.ctx.can("findings.read")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("findings")
      .select("code, title, finding_type, source, status, detected_on, due_on, description, criterion, evidence, correction, root_cause_method, root_cause, owner_id, owner_text, closed_at, effective, audit:audits(code), process:processes(name), actions(status)")
      .order("code").limit(10000),
    getPeople(),
  ]);
  const person = new Map(people.map((p) => [p.id, p.label]));
  const w = (v: string | null) => (v ? { v, s: STYLE.wrap } : null);
  const rows: Cell[][] = [HEADERS.map((v) => ({ v, s: STYLE.header }))];
  for (const f of (data ?? []) as unknown as Row[]) {
    const doneN = f.actions.filter((a) => a.status === "terminada" || a.status === "cancelada").length;
    rows.push([
      { v: f.code, s: STYLE.text }, w(f.title), label(FINDING_TYPE, f.finding_type), label(FINDING_SOURCE, f.source), f.audit?.code ?? null,
      f.process?.name ?? null, f.detected_on, f.due_on, (f.owner_id ? person.get(f.owner_id) : f.owner_text) ?? null, w(f.description),
      w(f.criterion), w(f.evidence), w(f.correction), f.root_cause_method ? label(ROOT_CAUSE_METHOD, f.root_cause_method) : null, w(f.root_cause),
      f.actions.length ? `${doneN}/${f.actions.length}` : null, label(FINDING_STATUS, f.status),
      f.effective === null ? null : f.effective ? "Sí" : "No", f.closed_at ? f.closed_at.slice(0, 10) : null,
    ]);
  }
  await supabase.rpc("log_event", { p_action: "EXPORT", p_detail: { objeto: "hallazgos", filas: rows.length - 1 } });
  const bytes = buildXlsx({
    sheets: [{
      name: "Hallazgos", rows,
      columns: [12, 40, 20, 16, 14, 24, 12, 12, 24, 40, 30, 40, 36, 16, 40, 12, 14, 8, 12].map((width) => ({ width })),
      freeze: { rows: 1, cols: 2 }, autoFilter: `A1:S${Math.max(2, rows.length)}`, rowHeights: { 0: 30 }, fitWidth: true,
    }],
    brandColor: state.ctx.organization.brand_color ?? undefined,
  });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="hallazgos-${date}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
