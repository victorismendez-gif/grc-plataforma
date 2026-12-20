import { getPeople, getProcesses } from "@/lib/lookups";
import { FINDING_SOURCE, FINDING_TYPE } from "@/lib/auditing";
import { EnumField, TextArea, TextField } from "@/components/fields";
import ComboField from "@/components/combo-field";
import { saveFinding } from "./actions";

export type FindingValues = {
  id: string; title: string; finding_type: string; description: string | null; criterion: string | null; evidence: string | null;
  process_id: string | null; owner_id: string | null; owner_text: string | null; due_on: string | null;
};

export default async function FindingForm({ finding }: { finding?: FindingValues }) {
  const [people, processes] = await Promise.all([getPeople(), getProcesses()]);
  const owner = finding?.owner_id ? people.find((p) => p.id === finding.owner_id)?.label ?? "" : finding?.owner_text ?? "";
  const process = finding?.process_id ? processes.find((p) => p.id === finding.process_id)?.label ?? "" : "";
  const sources = Object.fromEntries(Object.entries(FINDING_SOURCE).filter(([k]) => k !== "auditoria" && k !== "continuidad"));
  return (
    <form action={saveFinding} className="stack">
      {finding && <input type="hidden" name="id" value={finding.id} />}
      <div className="row">
        <TextField name="title" label="Hallazgo" value={finding?.title} required wide maxLength={300} />
        <EnumField name="finding_type" label="Tipo" map={FINDING_TYPE} value={finding?.finding_type ?? "nc_menor"} />
        {!finding && <EnumField name="source" label="Origen" map={sources} value="incidente" />}
        {!finding && <TextField name="detected_on" label="Detectado el" type="date" />}
      </div>
      <div className="row">
        <TextArea name="description" label="Descripción (qué se encontró)" value={finding?.description} rows={2} />
        <TextArea name="evidence" label="Evidencia" value={finding?.evidence} rows={2} />
      </div>
      <div className="row">
        <TextField name="criterion" label="Criterio (requisito, política o control incumplido)" value={finding?.criterion} wide maxLength={1000} />
      </div>
      <div className="row">
        <ComboField name="owner" label="Responsable del tratamiento" options={people} value={owner} placeholder="Elige o escribe" />
        <ComboField name="process" label="Proceso" options={processes} value={process} placeholder="Elige o escribe" />
        <TextField name="due_on" label="Fecha límite" type="date" value={finding?.due_on} />
      </div>
      <div><button type="submit">{finding ? "Guardar" : "Registrar hallazgo"}</button></div>
    </form>
  );
}
