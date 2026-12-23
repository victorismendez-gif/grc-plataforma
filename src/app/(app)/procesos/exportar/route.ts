import { NextResponse } from "next/server";
import { getSessionState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { ASSET_CRITICALITY, label, PROCESS_TYPE_HELP, PROCESS_TYPES, PROCESS_TYPOLOGY } from "@/lib/labels";
import { buildXlsx, STYLE, type Cell } from "@/lib/xlsx-writer";

type P = {
  id: string; code: string | null; name: string; typology: string | null; parent_id: string | null; version: string | null;
  owner_id: string | null; owner_text: string | null; lead_area: string | null; valid_from: string | null;
  criticality: number | null; process_type: string | null; active: boolean;
};

const HEADERS = ["Código", "Versión", "Nombre", "Tipología", "Código documento padre", "Responsable del documento", "Área líder", "Estado", "Vigencia", "Criticidad", "Clasificación"];

/** GET /procesos/exportar → procesos en el formato del listado maestro, para completar criticidad y clasificación. */
export async function GET() {
  const state = await getSessionState();
  if (state.status !== "ok" || !state.ctx.can("assets.read")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("processes").select("id, code, name, typology, parent_id, version, owner_id, owner_text, lead_area, valid_from, criticality, process_type, active")
      .order("code").limit(10000),
    getPeople(),
  ]);
  const all = (data ?? []) as P[];
  const byId = new Map(all.map((p) => [p.id, p]));
  const person = new Map(people.map((p) => [p.id, p.label]));
  const order = { macroproceso: 0, proceso: 1, subproceso: 2 } as Record<string, number>;
  const list = all.filter((p) => p.code && p.active).sort((a, b) => (order[a.typology ?? ""] ?? 3) - (order[b.typology ?? ""] ?? 3) || (a.code ?? "").localeCompare(b.code ?? "", "es"));
  const rows: Cell[][] = [HEADERS.map((v) => ({ v, s: STYLE.header }))];
  for (const p of list) {
    rows.push([
      { v: p.code!, s: STYLE.text }, p.version ? { v: p.version, s: STYLE.text } : null, p.name,
      p.typology ? label(PROCESS_TYPOLOGY, p.typology) : "Proceso",
      p.parent_id && byId.get(p.parent_id)?.code ? { v: byId.get(p.parent_id)!.code!, s: STYLE.text } : null,
      (p.owner_id ? person.get(p.owner_id) : p.owner_text) ?? null, p.lead_area, "Vigente",
      p.valid_from ? { v: p.valid_from, s: STYLE.text } : null,
      p.criticality ?? null, p.process_type ? label(PROCESS_TYPES, p.process_type) : null,
    ]);
  }
  const last = Math.max(2, rows.length) + 300;
  const listRows: Cell[][] = [[{ v: "Criticidad", s: STYLE.header }, { v: "Clasificación", s: STYLE.header }]];
  const crit = Object.entries(ASSET_CRITICALITY).map(([k, v]) => `${k} - ${v}`);
  const cls = Object.values(PROCESS_TYPES);
  for (let i = 0; i < Math.max(crit.length, cls.length); i++) listRows.push([crit[i] ?? null, cls[i] ?? null]);
  const ins: Cell[][] = [];
  const line = (t: string, s: number = STYLE.wrap) => ins.push([{ v: t, s }]);
  line(`Listado maestro de procesos · ${state.ctx.organization.name} · ${new Date().toISOString().slice(0, 10)}`, STYLE.title);
  [
    "1. Completa o cambia la Criticidad (1 muy baja a 5 muy alta; puedes escribir el número o el nombre) y la Clasificación en el mapa de procesos (Estratégico, Misional, Apoyo o Evaluación).",
    "2. Carga el archivo en Procesos → Listado maestro. Los procesos se reconocen por el código; una celda vacía no borra lo registrado.",
    "3. Puedes cambiar también el nombre, la tipología, el padre, la versión, el área líder y la vigencia. El responsable solo se actualiza si en la plataforma no está asignado a un usuario.",
    "4. La criticidad alimenta el análisis de impacto (BIA): «Agregar procesos de criticidad 4 y 5».",
    "5. Solo aparecen los procesos activos que tienen código.",
  ].forEach((t) => line(t));
  line("");
  line("Clasificación en el mapa de procesos", STYLE.subheader);
  (Object.keys(PROCESS_TYPES) as (keyof typeof PROCESS_TYPES)[]).forEach((k) => {
    const h = PROCESS_TYPE_HELP[k];
    line(`${PROCESS_TYPES[k]}: ${h.text} Pregunta guía: ${h.question} Ejemplos: ${h.examples}`);
  });
  line("La clasificación no reemplaza la criticidad: un proceso de apoyo, como tecnología, puede tener criticidad 5 si los misionales dependen de él.");
  const bytes = buildXlsx({
    sheets: [
      {
        name: "Procesos", rows,
        columns: [18, 9, 50, 14, 20, 28, 28, 10, 12, 16, 16].map((width) => ({ width })),
        freeze: { rows: 1, cols: 1 }, autoFilter: `A1:K${Math.max(2, rows.length)}`, rowHeights: { 0: 30 }, fitWidth: true,
        validations: [
          { sqref: `J2:J${last}`, type: "list", formula1: "Lista_Criticidad" },
          { sqref: `K2:K${last}`, type: "list", formula1: "Lista_Clasificacion" },
        ],
      },
      { name: "Instrucciones", rows: ins, columns: [{ width: 120 }], fitWidth: true },
      { name: "Listas", rows: listRows, hidden: true },
    ],
    definedNames: {
      Lista_Criticidad: `Listas!$A$2:$A$${crit.length + 1}`,
      Lista_Clasificacion: `Listas!$B$2:$B$${cls.length + 1}`,
    },
    brandColor: state.ctx.organization.brand_color ?? undefined,
  });
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="procesos-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
