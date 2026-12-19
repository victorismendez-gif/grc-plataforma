import { createClient } from "@/lib/supabase/server";
import { AUDIT_METHOD, AUDIT_TYPE } from "@/lib/auditing";
import { EnumField, TextArea, TextField } from "@/components/fields";
import { saveAudit } from "./actions";

export type AuditValues = {
  id: string; title: string; program_id: string | null; audit_type: string; method: string; objective: string | null;
  scope: string | null; criteria: string | null; third_party_id: string | null; planned_start: string | null; planned_end: string | null;
};

export default async function AuditForm({
  audit, frameworkIds, processIds, programs, defaultProgram,
}: {
  audit?: AuditValues;
  frameworkIds?: Set<string>;
  processIds?: Set<string>;
  programs: { id: string; year: number; title: string }[];
  defaultProgram?: string;
}) {
  const supabase = await createClient();
  const [{ data: fws }, { data: procs }, { data: tps }] = await Promise.all([
    supabase.from("frameworks").select("id, code, name, version").eq("active", true).order("code"),
    supabase.from("processes").select("id, code, name, typology").eq("active", true).neq("typology", "subproceso").order("name").limit(2000),
    supabase.from("third_parties").select("id, code, name").neq("status", "terminado").order("name").limit(2000),
  ]);
  return (
    <form action={saveAudit} className="stack">
      {audit && <input type="hidden" name="id" value={audit.id} />}
      <div className="row">
        <TextField name="title" label="Auditoría" value={audit?.title} required wide maxLength={200} placeholder="Auditoría interna del SGSI" />
        <EnumField name="audit_type" label="Tipo" map={AUDIT_TYPE} value={audit?.audit_type ?? "interna"} />
        <EnumField name="method" label="Modalidad" map={AUDIT_METHOD} value={audit?.method ?? "presencial"} />
      </div>
      <div className="row">
        <label>Programa
          <select name="program_id" defaultValue={audit?.program_id ?? defaultProgram ?? ""}>
            <option value="">(fuera de programa)</option>
            {programs.map((p) => <option key={p.id} value={p.id}>{p.year} · {p.title}</option>)}
          </select>
        </label>
        <TextField name="planned_start" label="Inicio planeado" type="date" value={audit?.planned_start} />
        <TextField name="planned_end" label="Fin planeado" type="date" value={audit?.planned_end} />
        {(tps ?? []).length > 0 && (
          <label>Tercero auditado
            <select name="third_party_id" defaultValue={audit?.third_party_id ?? ""} style={{ maxWidth: 260 }}>
              <option value="">(no aplica)</option>
              {(tps ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <TextArea name="objective" label="Objetivo" value={audit?.objective} rows={2} />
        <TextArea name="scope" label="Alcance (sedes, áreas, procesos, periodo)" value={audit?.scope} rows={2} />
      </div>
      <TextField name="criteria" label="Otros criterios (políticas, contratos, leyes)" value={audit?.criteria} wide maxLength={2000} />
      <fieldset className="checks">
        <legend>Normas que son criterio de auditoría</legend>
        <input type="hidden" name="framework_ids_present" value="1" />
        {(fws ?? []).map((f) => (
          <label key={f.id} className="check">
            <input type="checkbox" name="framework_ids" value={f.id} defaultChecked={frameworkIds?.has(f.id)} />
            {f.code}{f.version ? `:${f.version}` : ""} · {f.name}
          </label>
        ))}
        {(fws ?? []).length === 0 && <span className="small muted">Aún no hay normas cargadas (sección Normas).</span>}
      </fieldset>
      <details>
        <summary className="small">Procesos auditados ({processIds?.size ?? 0})</summary>
        <fieldset className="checks" style={{ maxHeight: 260, overflow: "auto", marginTop: 6 }}>
          <input type="hidden" name="process_ids_present" value="1" />
          {(procs ?? []).map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" name="process_ids" value={p.id} defaultChecked={processIds?.has(p.id)} />
              {p.name}{p.code ? <span className="mono muted small"> {p.code}</span> : null}
            </label>
          ))}
        </fieldset>
      </details>
      <div><button type="submit">{audit ? "Guardar plan" : "Crear auditoría"}</button></div>
    </form>
  );
}
