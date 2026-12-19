import { getPeople, getProcesses } from "@/lib/lookups";
import { ASSET_CRITICALITY } from "@/lib/labels";
import { TP_ACCESS_TYPE, TP_DATA_ACCESS, TP_KIND, TP_STATUS } from "@/lib/third-party";
import { EnumField, TextArea, TextField } from "@/components/fields";
import ComboField from "@/components/combo-field";
import { saveParty } from "./actions";

export type PartyValues = {
  id: string; name: string; tax_id: string | null; kind: string; service: string | null; category: string | null;
  criticality: number | null; data_access: string; access_type: string; status: string; owner_id: string | null;
  owner_text: string | null; process_id: string | null; contact_name: string | null; contact_email: string | null;
  contact_phone: string | null; country: string | null; next_review_on: string | null; notes: string | null;
};

export default async function PartyForm({ party }: { party?: PartyValues }) {
  const [people, processes] = await Promise.all([getPeople(), getProcesses()]);
  const owner = party?.owner_id ? people.find((p) => p.id === party.owner_id)?.label ?? "" : party?.owner_text ?? "";
  const process = party?.process_id ? processes.find((p) => p.id === party.process_id)?.label ?? "" : "";
  return (
    <form action={saveParty} className="stack">
      {party && <input type="hidden" name="id" value={party.id} />}
      <div className="row">
        <TextField name="name" label="Tercero (razón social)" value={party?.name} required wide maxLength={200} />
        <TextField name="tax_id" label="NIT o identificación" value={party?.tax_id} maxLength={30} placeholder="900123456-7" />
        <EnumField name="kind" label="Tipo" map={TP_KIND} value={party?.kind ?? "proveedor"} />
        <EnumField name="status" label="Estado" map={TP_STATUS} value={party?.status ?? "activo"} />
      </div>
      <div className="row">
        <TextArea name="service" label="Servicio que presta" value={party?.service} rows={2} />
      </div>
      <div className="row">
        <EnumField name="criticality" label="Criticidad para la organización" map={ASSET_CRITICALITY} value={party?.criticality} empty="Sin calificar" />
        <EnumField name="data_access" label="Acceso a la información" map={TP_DATA_ACCESS} value={party?.data_access ?? "ninguna"} />
        <EnumField name="access_type" label="Tipo de acceso" map={TP_ACCESS_TYPE} value={party?.access_type ?? "ninguno"} />
        <TextField name="category" label="Categoría" value={party?.category} maxLength={120} placeholder="Nube, software, mensajería…" />
      </div>
      <div className="row">
        <ComboField name="owner" label="Responsable interno" options={people} value={owner} placeholder="Supervisor del contrato" />
        <ComboField name="process" label="Proceso que apoya" options={processes} value={process} placeholder="Elige o escribe" />
        <TextField name="next_review_on" label="Próxima evaluación" type="date" value={party?.next_review_on} />
      </div>
      <div className="row">
        <TextField name="contact_name" label="Contacto" value={party?.contact_name} maxLength={120} />
        <TextField name="contact_email" label="Correo" type="email" value={party?.contact_email} maxLength={200} />
        <TextField name="contact_phone" label="Teléfono" value={party?.contact_phone} maxLength={40} />
        <TextField name="country" label="País" value={party?.country} maxLength={80} />
      </div>
      <TextArea name="notes" label="Notas" value={party?.notes} rows={2} />
      <p className="small muted" style={{ margin: 0 }}>
        La criticidad define qué preguntas se hacen y cada cuánto se reevalúa (muy alta: 6 meses; media o alta: 12; baja: 24).
        El acceso a la información define qué cláusulas debe tener el contrato.
      </p>
      <div><button type="submit">{party ? "Guardar" : "Crear tercero"}</button></div>
    </form>
  );
}
