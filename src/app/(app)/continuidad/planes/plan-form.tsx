import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { PLAN_TYPE } from "@/lib/continuity";
import { EnumField, TextArea, TextField } from "@/components/fields";
import ComboField from "@/components/combo-field";
import { savePlan } from "../actions";

export type PlanValues = {
  id: string; title: string; plan_type: string; objective: string | null; scope: string | null; activation_criteria: string | null;
  strategy: string | null; owner_id: string | null; owner_text: string | null; version_label: string; next_review_on: string | null;
  document_id: string | null;
};

export default async function PlanForm({ plan, processIds }: { plan?: PlanValues; processIds?: Set<string> }) {
  const supabase = await createClient();
  const [people, { data: procs }, { data: bia }, { data: docs }] = await Promise.all([
    getPeople(),
    supabase.from("processes").select("id, name").eq("active", true).neq("typology", "subproceso").order("name").limit(2000),
    supabase.from("bia_processes").select("process_id, tier, analysis:bia_analyses!inner(status)").neq("analysis.status", "obsoleto").limit(3000),
    supabase.from("documents").select("id, code, title").eq("active", true).order("code").limit(3000),
  ]);
  const tierBy = new Map(((bia ?? []) as { process_id: string; tier: number | null }[]).map((b) => [b.process_id, b.tier]));
  const owner = plan?.owner_id ? people.find((p) => p.id === plan.owner_id)?.label ?? "" : plan?.owner_text ?? "";
  const list = ((procs ?? []) as { id: string; name: string }[])
    .sort((a, b) => (tierBy.get(a.id) ?? 9) - (tierBy.get(b.id) ?? 9) || a.name.localeCompare(b.name, "es"));
  return (
    <form action={savePlan} className="stack">
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <div className="row">
        <TextField name="title" label="Nombre del plan" value={plan?.title} required wide maxLength={200} placeholder="Plan de continuidad de pagos" />
        <EnumField name="plan_type" label="Tipo" map={PLAN_TYPE} value={plan?.plan_type ?? "bcp"} />
        <TextField name="version_label" label="Versión" value={plan?.version_label ?? "1.0"} maxLength={20} />
      </div>
      <div className="row">
        <ComboField name="owner" label="Responsable del plan" options={people} value={owner} placeholder="Elige o escribe" />
        <TextField name="next_review_on" label="Próxima revisión" type="date" value={plan?.next_review_on} />
        <label>Documento formal (opcional)
          <select name="document_id" defaultValue={plan?.document_id ?? ""} style={{ maxWidth: 300 }}>
            <option value="">—</option>
            {((docs ?? []) as { id: string; code: string; title: string }[]).map((d) => <option key={d.id} value={d.id}>{d.code} · {d.title}</option>)}
          </select>
        </label>
      </div>
      <div className="row">
        <TextArea name="objective" label="Objetivo" value={plan?.objective} rows={2} />
        <TextArea name="scope" label="Alcance (sedes, servicios, escenarios cubiertos)" value={plan?.scope} rows={2} />
      </div>
      <TextArea name="activation_criteria" label="Criterios de activación (cuándo y quién declara la contingencia)" value={plan?.activation_criteria} rows={2} />
      <TextArea name="strategy" label="Estrategia de continuidad o recuperación (sitio alterno, trabajo remoto, respaldo, proveedor alterno…)" value={plan?.strategy} rows={3} />
      <details>
        <summary className="small">Procesos que cubre ({processIds?.size ?? 0})</summary>
        <fieldset className="checks" style={{ maxHeight: 280, overflow: "auto", marginTop: 6 }}>
          <input type="hidden" name="process_ids_present" value="1" />
          {list.map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" name="process_ids" value={p.id} defaultChecked={processIds?.has(p.id)} /> {p.name}
              {tierBy.get(p.id) && <span className="muted small"> · BIA nivel {tierBy.get(p.id)}</span>}
            </label>
          ))}
        </fieldset>
      </details>
      <div><button type="submit">{plan ? "Guardar plan" : "Crear plan"}</button></div>
    </form>
  );
}
