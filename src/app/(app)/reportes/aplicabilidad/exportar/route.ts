import { NextResponse, type NextRequest } from "next/server";
import { getSessionState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { GAP_STATUS, IMPLEMENTATION, label } from "@/lib/labels";
import { loadSoa } from "@/lib/soa";
import { SOA_IMPLEMENTATION } from "@/lib/soa-rules";
import { buildXlsx, STYLE, type Cell } from "@/lib/xlsx-writer";

const HEADERS = ["Grupo", "Control", "Nombre", "¿Aplica?", "Justificación", "Controles de la organización", "Implementación", "Resultado GAP"];

/** GET /reportes/aplicabilidad/exportar?norma=… → declaración de aplicabilidad en Excel. */
export async function GET(req: NextRequest) {
  const state = await getSessionState();
  if (state.status !== "ok" || !state.ctx.can("reports.export")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const supabase = await createClient();
  const { data: fws } = await supabase.from("frameworks").select("id, code, name, version").eq("active", true).order("code");
  const list = (fws ?? []) as { id: string; code: string; name: string; version: string }[];
  const want = req.nextUrl.searchParams.get("norma");
  const fw = list.find((f) => f.id === want) ?? list.find((f) => /27001/.test(f.code)) ?? list[0];
  if (!fw) return NextResponse.json({ error: "No hay normas" }, { status: 404 });
  const { rows } = await loadSoa(fw.id);
  const out: Cell[][] = [
    [{ v: `Declaración de aplicabilidad · ${fw.code}${fw.version ? `:${fw.version}` : ""} · ${state.ctx.organization.name} · ${new Date().toISOString().slice(0, 10)}`, s: STYLE.title }],
    [],
    HEADERS.map((v) => ({ v, s: STYLE.header })),
  ];
  for (const r of rows) {
    out.push([
      r.group, { v: r.clause, s: STYLE.text }, { v: r.title, s: STYLE.wrap }, r.applicable ? "Sí" : "No",
      r.justification ? { v: r.justification, s: STYLE.wrap } : null,
      r.controls.length ? { v: r.controls.map((c) => `${c.code} ${c.name} (${label(IMPLEMENTATION, c.status)})`).join("\n"), s: STYLE.wrap } : null,
      label(SOA_IMPLEMENTATION, r.implementation), r.gap ? label(GAP_STATUS, r.gap) : null,
    ]);
  }
  await supabase.rpc("log_event", { p_action: "EXPORT", p_detail: { objeto: "declaracion_aplicabilidad", filas: rows.length } });
  const bytes = buildXlsx({
    sheets: [{
      name: "Aplicabilidad", rows: out, columns: [28, 10, 44, 9, 40, 44, 20, 16].map((width) => ({ width })),
      freeze: { rows: 3, cols: 2 }, autoFilter: `A3:H${Math.max(4, out.length)}`, merges: ["A1:H1"], fitWidth: true,
    }],
    brandColor: state.ctx.organization.brand_color ?? undefined,
  });
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="declaracion-aplicabilidad-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
