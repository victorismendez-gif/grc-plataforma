import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { ACTION_STATUS, ASSET_CRITICALITY, label, level5Tone, PRIORITY, priorityTone } from "@/lib/labels";
import {
  daysUntil, missingClauses, requiredClauses, riskTone, TP_ACCESS_TYPE, TP_ASSESSMENT_STATUS, TP_CLAUSES, TP_DATA_ACCESS,
  TP_KIND, TP_RISK, TP_STATUS, type ClauseKey,
} from "@/lib/third-party";
import Flash from "@/components/flash";
import PartyForm, { type PartyValues } from "../party-form";
import { deleteContract, deleteParty, saveContract, startAssessment } from "../actions";

export const metadata: Metadata = { title: "Tercero" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Contract = {
  id: string; number: string | null; object: string; start_on: string | null; end_on: string | null;
  clauses: Record<string, unknown>; document_id: string | null; notes: string | null; active: boolean;
  document: { code: string; title: string } | null;
};
type Assessment = {
  id: string; code: string; assessed_on: string; status: string; compliance: number | null; risk_level: string | null;
  next_review_on: string | null; criticality: number | null;
};
type Action = { id: string; title: string; status: string; priority: string; due_on: string | null; progress: number };

function ContractForm({ partyId, c, required }: { partyId: string; c?: Contract; required: ClauseKey[] }) {
  return (
    <form action={saveContract} className="stack">
      <input type="hidden" name="party_id" value={partyId} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="row">
        <label>N.º de contrato<input name="number" defaultValue={c?.number ?? ""} maxLength={60} /></label>
        <label style={{ flex: 1, minWidth: 260 }}>Objeto<input name="object" defaultValue={c?.object ?? ""} required maxLength={500} /></label>
        <label>Inicio<input type="date" name="start_on" defaultValue={c?.start_on ?? ""} /></label>
        <label>Fin<input type="date" name="end_on" defaultValue={c?.end_on ?? ""} /></label>
        {c && (
          <label>Estado
            <select name="active" defaultValue={c.active ? "true" : "false"}>
              <option value="true">Vigente</option>
              <option value="false">Terminado</option>
            </select>
          </label>
        )}
      </div>
      <fieldset className="checks">
        <legend>Cláusulas de seguridad incluidas</legend>
        {(Object.entries(TP_CLAUSES) as [ClauseKey, string][]).map(([k, v]) => (
          <label key={k} className="check">
            <input type="checkbox" name={`clause_${k}`} defaultChecked={c?.clauses?.[k] === true} />
            {v}{required.includes(k) && <span className="small muted"> · requerida</span>}
          </label>
        ))}
      </fieldset>
      <label>Notas<textarea name="notes" defaultValue={c?.notes ?? ""} rows={2} maxLength={2000} /></label>
      <div><button type="submit">{c ? "Guardar contrato" : "Registrar contrato"}</button></div>
    </form>
  );
}

export default async function ThirdPartyPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("third_parties.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase.from("third_parties").select("*, process:processes(id, name)").eq("id", id).maybeSingle();
  if (!p) notFound();
  const canWrite = ctx.can("third_parties.write");
  const [{ data: contractsData }, { data: assessData }, actionsRes, people] = await Promise.all([
    supabase.from("third_party_contracts").select("*, document:documents(code, title)").eq("party_id", id).order("start_on", { ascending: false, nullsFirst: false }),
    supabase.from("third_party_assessments").select("id, code, assessed_on, status, compliance, risk_level, next_review_on, criticality").eq("party_id", id).order("assessed_on", { ascending: false }),
    ctx.can("plans.read")
      ? supabase.from("actions").select("id, title, status, priority, due_on, progress").eq("third_party_id", id).order("due_on").limit(200)
      : Promise.resolve({ data: null }),
    getPeople(),
  ]);
  const contracts = (contractsData ?? []) as unknown as Contract[];
  const assessments = (assessData ?? []) as Assessment[];
  const actions = (actionsRes.data ?? []) as Action[];
  const required = requiredClauses(p.data_access, p.criticality);
  const inProgress = assessments.find((a) => a.status === "en_curso");
  const owner = p.owner_id ? people.find((x) => x.id === p.owner_id)?.label : p.owner_text;
  const review = daysUntil(p.next_review_on);
  const process = p.process as { id: string; name: string } | null;

  return (
    <>
      <div className="head">
        <p className="small"><Link href="/terceros">← Terceros</Link></p>
        <h1>{p.name} <span className="mono muted small">{p.code}</span></h1>
        <p className="lead">
          {label(TP_KIND, p.kind)} · {label(TP_STATUS, p.status)}
          {p.tax_id && <> · NIT {p.tax_id}</>}
          {process && <> · Proceso <Link href={`/procesos/${process.id}`}>{process.name}</Link></>}
          {owner && <> · Responsable: {owner}</>}
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />

      <div className="kpis">
        <div className="kpi">
          <b>{p.criticality ? <span className={`tag ${level5Tone(p.criticality)}`}>{label(ASSET_CRITICALITY, p.criticality)}</span> : "—"}</b>
          <small>criticidad</small>
        </div>
        <div className="kpi"><b style={{ fontSize: 16 }}>{label(TP_DATA_ACCESS, p.data_access)}</b><small>{label(TP_ACCESS_TYPE, p.access_type)}</small></div>
        <div className="kpi">
          <b>{p.risk_level ? <span className={`tag ${riskTone(p.risk_level)}`}>{label(TP_RISK, p.risk_level)}</span> : "—"}</b>
          <small>riesgo{p.compliance !== null ? ` · cumplimiento ${Number(p.compliance).toLocaleString("es-CO")} %` : " · sin evaluar"}</small>
        </div>
        <div className={`kpi ${review !== null && review < 0 ? "warn" : ""}`}>
          <b style={{ fontSize: 18 }}>{p.next_review_on ?? "—"}</b>
          <small>{review !== null && review < 0 ? "evaluación vencida" : "próxima evaluación"}</small>
        </div>
      </div>

      {p.service && <section className="panel"><h2>Servicio</h2><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.service}</p></section>}

      <section className="panel">
        <h2>Evaluaciones de debida diligencia</h2>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Evaluación</th><th>Fecha</th><th>Estado</th><th>Cumplimiento</th><th>Riesgo</th><th>Siguiente</th></tr></thead>
            <tbody>
              {assessments.map((a) => (
                <tr key={a.id}>
                  <td><Link href={`/terceros/evaluaciones/${a.id}`}>{a.code}</Link></td>
                  <td className="small">{a.assessed_on}</td>
                  <td><span className={`tag ${a.status === "en_curso" ? "warn" : ""}`}>{label(TP_ASSESSMENT_STATUS, a.status)}</span></td>
                  <td>{a.compliance !== null ? `${Number(a.compliance).toLocaleString("es-CO")} %` : "—"}</td>
                  <td>{a.risk_level ? <span className={`tag ${riskTone(a.risk_level)}`}>{label(TP_RISK, a.risk_level)}</span> : "—"}</td>
                  <td className="small">{a.next_review_on ?? "—"}</td>
                </tr>
              ))}
              {assessments.length === 0 && <tr><td colSpan={6} className="muted">Aún no se ha evaluado este tercero.</td></tr>}
            </tbody>
          </table>
        </div>
        {canWrite && !inProgress && (
          <form action={startAssessment} style={{ marginTop: 10 }}>
            <input type="hidden" name="party_id" value={p.id} />
            <button type="submit">Nueva evaluación</button>{" "}
            <span className="small muted">
              Usa las preguntas del <Link href="/terceros/preguntas">banco</Link> que aplican a la criticidad
              {p.criticality ? ` ${label(ASSET_CRITICALITY, p.criticality).toLowerCase()}` : " (sin calificar se toma como media)"}.
            </span>
          </form>
        )}
        {inProgress && <p className="small" style={{ marginTop: 10 }}>Hay una evaluación en curso: <Link href={`/terceros/evaluaciones/${inProgress.id}`}>{inProgress.code}</Link>.</p>}
      </section>

      <section className="panel">
        <h2>Contratos</h2>
        {required.length > 0 && (
          <p className="small muted">
            Por su acceso a la información y criticidad, el contrato debe incluir: {required.map((k) => TP_CLAUSES[k]).join(", ")}.
          </p>
        )}
        {contracts.length === 0 && <p className="muted">Sin contratos registrados.</p>}
        {contracts.map((c) => {
          const missing = c.active ? missingClauses(c.clauses, required) : [];
          const left = daysUntil(c.end_on);
          return (
            <details key={c.id} className="card" style={{ marginBottom: 8 }}>
              <summary>
                <b>{c.number ?? "Sin número"}</b> · {c.object}{" "}
                <span className="small muted">{c.start_on ?? "?"} → {c.end_on ?? "sin fecha de fin"}</span>{" "}
                {!c.active && <span className="tag">Terminado</span>}
                {c.active && left !== null && left < 0 && <span className="tag crit">Vencido</span>}
                {c.active && left !== null && left >= 0 && left <= 60 && <span className="tag warn">Vence en {left} d</span>}
                {missing.length > 0 && <span className="tag warn">Faltan: {missing.map((k) => TP_CLAUSES[k]).join(", ")}</span>}
                {c.active && missing.length === 0 && required.length > 0 && <span className="tag good">Cláusulas completas</span>}
              </summary>
              <div style={{ marginTop: 10 }}>
                {c.document && <p className="small">Documento: {c.document.code} · {c.document.title}</p>}
                {canWrite ? (
                  <>
                    <ContractForm partyId={p.id} c={c} required={required} />
                    <form action={deleteContract} style={{ marginTop: 8 }}>
                      <input type="hidden" name="party_id" value={p.id} />
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="danger">Eliminar contrato</button>
                    </form>
                  </>
                ) : (
                  <ul className="small">
                    {(Object.entries(TP_CLAUSES) as [ClauseKey, string][]).map(([k, v]) => (
                      <li key={k}>{c.clauses?.[k] === true ? "✓" : "✗"} {v}</li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          );
        })}
        {canWrite && (
          <details style={{ marginTop: 10 }}>
            <summary>Registrar contrato</summary>
            <div style={{ marginTop: 10 }}><ContractForm partyId={p.id} required={required} /></div>
          </details>
        )}
      </section>

      {ctx.can("plans.read") && (
        <section className="panel">
          <h2>Actividades de seguimiento</h2>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Actividad</th><th>Prioridad</th><th>Vence</th><th>Estado</th><th>Avance</th></tr></thead>
              <tbody>
                {actions.map((a) => (
                  <tr key={a.id}>
                    <td className="small">{a.title}</td>
                    <td><span className={`tag ${priorityTone(a.priority)}`}>{label(PRIORITY, a.priority)}</span></td>
                    <td className="small">{a.due_on ?? "—"}</td>
                    <td className="small">{label(ACTION_STATUS, a.status)}</td>
                    <td>{a.progress} %</td>
                  </tr>
                ))}
                {actions.length === 0 && <tr><td colSpan={5} className="muted">Sin actividades. Se crean desde una evaluación cerrada con brechas.</td></tr>}
              </tbody>
            </table>
          </div>
          {actions.length > 0 && <p className="small"><Link href="/plan">Ver en el plan de trabajo</Link></p>}
        </section>
      )}

      {canWrite && (
        <section className="panel">
          <details>
            <summary>Editar datos del tercero</summary>
            <div style={{ marginTop: 10 }}><PartyForm party={p as PartyValues} /></div>
          </details>
          <details style={{ marginTop: 10 }}>
            <summary className="small">Eliminar tercero</summary>
            <form action={deleteParty} className="row" style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={p.id} />
              <label>Escribe ELIMINAR para confirmar<input name="confirm" autoComplete="off" /></label>
              <button type="submit" className="danger">Eliminar con sus contratos y evaluaciones</button>
            </form>
            <p className="small muted">Si la relación terminó, es mejor cambiar el estado a «Terminado» y conservar el historial.</p>
          </details>
        </section>
      )}
    </>
  );
}
