import { NextResponse, type NextRequest } from "next/server";
import { getSessionState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import { BIA_ENTRY_STATUS, DEPENDENCY_KIND, IMPACTS, TIER } from "@/lib/continuity";
import { buildXlsx, STYLE, type Cell } from "@/lib/xlsx-writer";

type Entry = Record<string, unknown> & {
  id: string; process: { name: string; code: string | null } | null; owner_id: string | null; owner_text: string | null;
  bia_dependencies: { kind: string; name: string | null; process: { name: string } | null; asset_type: { label: string } | null;
    asset: { code: string; name: string } | null; third_party: { name: string } | null }[];
};

/** GET /continuidad/bia/[id]/exportar → matriz del BIA en Excel. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const state = await getSessionState();
  if (state.status !== "ok" || !state.ctx.can("continuity.read") || !state.ctx.can("reports.export")) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const supabase = await createClient();
  const { data: b } = await supabase.from("bia_analyses").select("code, title, status, approved_at").eq("id", id).maybeSingle();
  if (!b) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const [{ data }, people] = await Promise.all([
    supabase.from("bia_processes")
      .select("*, process:processes(name, code), bia_dependencies(kind, name, process:processes(name), asset_type:catalog_items(label), asset:assets(code, name), third_party:third_parties(name))")
      .eq("analysis_id", id).limit(2000),
    getPeople(),
  ]);
  const person = new Map(people.map((p) => [p.id, p.label]));
  const headers = ["Código", "Proceso", "Actividades críticas", ...IMPACTS.map((i) => i.label), "Impacto máximo", "MTPD (h)", "RTO (h)", "RPO (h)",
    "Nivel", "Nivel mínimo de servicio", "Alternativa", "Personal mínimo", "Periodos pico", "Dependencias", "Responsable", "Estado"];
  const rows: Cell[][] = [
    [{ v: `${b.code} · ${b.title} · ${state.ctx.organization.name}${b.approved_at ? ` · aprobado ${String(b.approved_at).slice(0, 10)}` : " · borrador"}`, s: STYLE.title }],
    [],
    headers.map((v) => ({ v, s: STYLE.header })),
  ];
  const w = (v: unknown) => (v ? { v: String(v), s: STYLE.wrap } : null);
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const list = ((data ?? []) as unknown as Entry[]).sort((x, y) => Number(x.tier ?? 9) - Number(y.tier ?? 9));
  for (const e of list) {
    const deps = e.bia_dependencies.map((d) => `${label(DEPENDENCY_KIND, d.kind)}: ${d.process?.name ?? d.asset_type?.label ?? (d.asset ? `${d.asset.code} ${d.asset.name}` : null) ?? d.third_party?.name ?? d.name ?? ""}`);
    rows.push([
      e.process?.code ? { v: e.process.code, s: STYLE.text } : null, e.process?.name ?? null, w(e.critical_activities),
      ...IMPACTS.map((i) => num(e[i.key])), num(e.max_impact), num(e.mtpd_hours), num(e.rto_hours), num(e.rpo_hours),
      e.tier ? label(TIER, e.tier) : null, w(e.mbco), w(e.workaround), num(e.min_staff), w(e.peak_periods), w(deps.join("\n")),
      (e.owner_id ? person.get(e.owner_id) : e.owner_text) ?? null, label(BIA_ENTRY_STATUS, e.status),
    ]);
  }
  await supabase.rpc("log_event", { p_action: "EXPORT", p_detail: { objeto: "bia", codigo: b.code, filas: list.length } });
  const last = String.fromCharCode(64 + headers.length);
  const bytes = buildXlsx({
    sheets: [{
      name: "BIA", rows,
      columns: [12, 30, 40, ...IMPACTS.map(() => 11), 10, 9, 9, 9, 22, 36, 36, 10, 22, 40, 24, 12].map((width) => ({ width })),
      freeze: { rows: 3, cols: 2 }, autoFilter: `A3:${last}${Math.max(4, rows.length)}`, merges: [`A1:${last}1`], rowHeights: { 2: 30 }, fitWidth: true,
    }],
    brandColor: state.ctx.organization.brand_color ?? undefined,
  });
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${b.code}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
