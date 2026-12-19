import { NextResponse, type NextRequest } from "next/server";
import { getSessionState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ACTION_STATUS, label, PLAN_ORIGIN, PRIORITY } from "@/lib/labels";
import { loadActionRows } from "@/lib/report-actions";
import { buildXlsx, STYLE, type Cell } from "@/lib/xlsx-writer";

const HEADERS = ["Plan", "Nombre del plan", "Origen", "Actividad", "Responsable", "Prioridad", "Inicio", "Vence", "Estado", "Avance %", "Terminada", "Vencida"];

/** GET /reportes/acciones/exportar → actividades de todos los planes. */
export async function GET(req: NextRequest) {
  const state = await getSessionState();
  if (state.status !== "ok" || !state.ctx.can("reports.export") || !state.ctx.can("plans.read")) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const rows = await loadActionRows({ origen: sp.get("origen") ?? undefined, estado: sp.get("estado") ?? undefined });
  const out: Cell[][] = [HEADERS.map((v) => ({ v, s: STYLE.header }))];
  for (const r of rows) {
    out.push([
      { v: r.plan_code, s: STYLE.text }, r.plan_title, label(PLAN_ORIGIN, r.origin), { v: r.title, s: STYLE.wrap }, r.owner,
      label(PRIORITY, r.priority), r.start_on, r.due_on, label(ACTION_STATUS, r.status), r.progress, r.completed_on, r.overdue ? "Sí" : "",
    ]);
  }
  const supabase = await createClient();
  await supabase.rpc("log_event", { p_action: "EXPORT", p_detail: { objeto: "acciones", filas: rows.length } });
  const bytes = buildXlsx({
    sheets: [{
      name: "Acciones", rows: out, columns: [14, 30, 18, 60, 26, 10, 12, 12, 12, 10, 12, 9].map((width) => ({ width })),
      freeze: { rows: 1, cols: 1 }, autoFilter: `A1:L${Math.max(2, out.length)}`, rowHeights: { 0: 24 }, fitWidth: true,
    }],
    brandColor: state.ctx.organization.brand_color ?? undefined,
  });
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="acciones-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
