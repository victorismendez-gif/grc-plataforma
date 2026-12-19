import "server-only";
import { createClient } from "@/lib/supabase/server";
import { implementationOf, type Implementation } from "@/lib/soa-rules";

export type SoaRow = {
  requirement_id: string; clause: string; title: string; group: string;
  decided: boolean; applicable: boolean; justification: string | null;
  controls: { code: string; name: string; status: string }[];
  implementation: Implementation;
  gap: string | null;
};

/**
 * Declaración de aplicabilidad de una norma: los controles del anexo (cláusulas «A.»)
 * o, si la norma no tiene anexo, todos los requisitos hoja.
 */
export async function loadSoa(frameworkId: string): Promise<{ rows: SoaRow[]; gapCode: string | null }> {
  const supabase = await createClient();
  const [{ data: reqs }, { data: links }, { data: decisions }, { data: gaps }] = await Promise.all([
    supabase.from("requirements").select("id, clause, title, parent_id, sort_key").eq("framework_id", frameworkId).order("sort_key").limit(5000),
    supabase.from("control_requirements").select("requirement_id, control:controls(code, name, implementation_status, active)").limit(20000),
    supabase.from("soa_decisions").select("requirement_id, applicable, justification").limit(5000),
    supabase.from("gap_assessments").select("id, code, status, started_on").order("started_on", { ascending: false }).limit(10),
  ]);
  const all = (reqs ?? []) as { id: string; clause: string; title: string; parent_id: string | null }[];
  const parents = new Set(all.map((r) => r.parent_id).filter(Boolean));
  const byId = new Map(all.map((r) => [r.id, r]));
  const leaves = all.filter((r) => !parents.has(r.id));
  const annex = leaves.filter((r) => /^A\./i.test(r.clause));
  const list = annex.length ? annex : leaves;

  const ctrl = new Map<string, SoaRow["controls"]>();
  type Link = { requirement_id: string; control: { code: string; name: string; implementation_status: string; active: boolean } | null };
  for (const l of (links ?? []) as unknown as Link[]) {
    if (!l.control?.active) continue;
    ctrl.set(l.requirement_id, [...(ctrl.get(l.requirement_id) ?? []), { code: l.control.code, name: l.control.name, status: l.control.implementation_status }]);
  }
  const dec = new Map(((decisions ?? []) as { requirement_id: string; applicable: boolean; justification: string | null }[]).map((d) => [d.requirement_id, d]));

  // GAP más reciente (cerrado si existe) para el resultado de cada requisito
  const g = ((gaps ?? []) as { id: string; code: string; status: string }[]);
  const gap = g.find((x) => x.status === "cerrado") ?? g[0] ?? null;
  const gapStatus = new Map<string, string>();
  if (gap) {
    const { data: items } = await supabase.from("gap_items").select("requirement_id, status").eq("assessment_id", gap.id).limit(5000);
    for (const i of (items ?? []) as { requirement_id: string; status: string | null }[]) if (i.status) gapStatus.set(i.requirement_id, i.status);
  }

  const rows = list.map((r) => {
    const d = dec.get(r.id);
    const controls = (ctrl.get(r.id) ?? []).sort((a, b) => a.code.localeCompare(b.code, "es", { numeric: true }));
    const applicable = d ? d.applicable : true;
    const parent = r.parent_id ? byId.get(r.parent_id) : null;
    return {
      requirement_id: r.id, clause: r.clause, title: r.title, group: parent ? `${parent.clause} · ${parent.title}` : "",
      decided: Boolean(d), applicable, justification: d?.justification ?? null, controls,
      implementation: implementationOf(applicable, controls.map((c) => c.status)),
      gap: gapStatus.get(r.id) ?? null,
    };
  });
  return { rows, gapCode: gap?.code ?? null };
}
