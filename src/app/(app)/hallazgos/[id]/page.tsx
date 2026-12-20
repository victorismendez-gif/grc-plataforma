import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { ACTION_STATUS, label, PRIORITY, priorityTone } from "@/lib/labels";
import {
  FINDING_SOURCE, FINDING_STATUS, FINDING_TYPE, findingStatusTone, findingTone, isNC, ISHIKAWA, parseAnalysis, ROOT_CAUSE_METHOD,
} from "@/lib/auditing";
import Flash from "@/components/flash";
import ComboField from "@/components/combo-field";
import FindingForm, { type FindingValues } from "../finding-form";
import { addFindingAction, cancelFinding, closeFinding, deleteFinding, saveAnalysis } from "../actions";

export const metadata: Metadata = { title: "Hallazgo" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Action = {
  id: string; title: string; status: string; priority: string; due_on: string | null; progress: number;
  owner_id: string | null; owner_text: string | null; closure_evidence: string | null; plan_id: string;
};

export default async function FindingPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("findings.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: f } = await supabase.from("findings")
    .select("*, audit:audits(id, code, title), exercise:continuity_exercises(id, code), process:processes(id, name), requirement:requirements(clause, title)").eq("id", id).maybeSingle();
  if (!f) notFound();
  const [{ data: actionsData }, people] = await Promise.all([
    ctx.can("plans.read")
      ? supabase.from("actions").select("id, title, status, priority, due_on, progress, owner_id, owner_text, closure_evidence, plan_id").eq("finding_id", id).order("created_at")
      : Promise.resolve({ data: null }),
    getPeople(),
  ]);
  const actions = (actionsData ?? []) as Action[];
  const person = new Map(people.map((p) => [p.id, p.label]));
  const live = f.status !== "cerrado" && f.status !== "anulado";
  const canWrite = ctx.can("findings.write") && live;
  const nc = isNC(f.finding_type);
  const analysis = parseAnalysis(f.analysis);
  const why = (k: number) => analysis.find((x) => x.label === `¿Por qué? ${k}`)?.text ?? "";
  const ish = (c: string) => analysis.find((x) => x.label === c)?.text ?? "";
  const owner = (f.owner_id ? person.get(f.owner_id) : f.owner_text) || null;
  const audit = f.audit as { id: string; code: string; title: string } | null;
  const exercise = f.exercise as { id: string; code: string } | null;
  const process = f.process as { id: string; name: string } | null;
  const req = f.requirement as { clause: string; title: string } | null;
  const isOwner = f.owner_id === ctx.userId;
  const method = (f.root_cause_method as string | null) ?? "cinco_porques";

  return (
    <>
      <div className="head">
        <p className="small"><Link href="/hallazgos">← Hallazgos</Link></p>
        <h1>{f.code} · {f.title}</h1>
        <p className="lead">
          <span className={`tag ${findingTone(f.finding_type)}`}>{label(FINDING_TYPE, f.finding_type)}</span>{" "}
          <span className={`tag ${findingStatusTone(f.status)}`}>{label(FINDING_STATUS, f.status)}</span>{" "}
          {label(FINDING_SOURCE, f.source)}{audit && <> · <Link href={`/auditorias/${audit.id}`}>{audit.code}</Link></>}
          {exercise && <> · <Link href={`/continuidad/pruebas/${exercise.id}`}>{exercise.code}</Link></>}
          {" "}· detectado el {f.detected_on}
          {process && <> · <Link href={`/procesos/${process.id}`}>{process.name}</Link></>}
          {owner && <> · Responsable: {owner}</>}
          {f.due_on && <> · Fecha límite {f.due_on}</>}
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />

      <section className="panel">
        <h2>Descripción</h2>
        <div className="small">
          {f.description && <p style={{ whiteSpace: "pre-wrap" }}>{f.description}</p>}
          <p><b>Criterio:</b> {f.criterion ?? (req ? `${req.clause} · ${req.title}` : "—")}</p>
          <p style={{ whiteSpace: "pre-wrap" }}><b>Evidencia:</b> {f.evidence ?? "—"}</p>
        </div>
        {canWrite && (
          <details>
            <summary>Editar hallazgo, tipo y responsable</summary>
            <div style={{ marginTop: 10 }}><FindingForm finding={f as FindingValues} /></div>
          </details>
        )}
      </section>

      <section className="panel" id="analisis">
        <h2>{nc ? "Corrección y análisis de causa raíz" : "Análisis"}</h2>
        {canWrite ? (
          <form action={saveAnalysis} className="stack">
            <input type="hidden" name="id" value={f.id} />
            <label>Corrección inmediata (qué se hizo para controlar y corregir la situación)
              <textarea name="correction" defaultValue={f.correction ?? ""} rows={2} maxLength={4000} />
            </label>
            <label style={{ maxWidth: 320 }}>Método de análisis
              <select name="root_cause_method" defaultValue={method}>
                {Object.entries(ROOT_CAUSE_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <details open={method === "cinco_porques"}>
              <summary className="small">5 porqués</summary>
              <div className="stack" style={{ marginTop: 6 }}>
                {[1, 2, 3, 4, 5].map((k) => (
                  <label key={k}>¿Por qué? {k}<input name={`why_${k}`} defaultValue={why(k)} maxLength={1000} /></label>
                ))}
              </div>
            </details>
            <details open={method === "ishikawa"}>
              <summary className="small">Espina de pescado</summary>
              <div className="grid2" style={{ marginTop: 6 }}>
                {ISHIKAWA.map((c, k) => (
                  <label key={c}>{c}<input name={`ish_${k}`} defaultValue={ish(c)} maxLength={1000} /></label>
                ))}
              </div>
            </details>
            <label>Causa raíz{nc ? " (obligatoria para definir acciones correctivas)" : ""}
              <textarea name="root_cause" defaultValue={f.root_cause ?? ""} rows={2} maxLength={4000} />
            </label>
            <label>¿Existen no conformidades similares o podrían ocurrir en otros procesos?
              <textarea name="similar_check" defaultValue={f.similar_check ?? ""} rows={2} maxLength={2000} />
            </label>
            <div><button type="submit">Guardar análisis</button></div>
          </form>
        ) : (
          <div className="small">
            <p style={{ whiteSpace: "pre-wrap" }}><b>Corrección:</b> {f.correction ?? "—"}</p>
            {analysis.length > 0 && (
              <>
                <p><b>{label(ROOT_CAUSE_METHOD, f.root_cause_method)}</b></p>
                <ul>{analysis.map((x) => <li key={x.label}><b>{x.label}:</b> {x.text}</li>)}</ul>
              </>
            )}
            <p style={{ whiteSpace: "pre-wrap" }}><b>Causa raíz:</b> {f.root_cause ?? "—"}</p>
            {f.similar_check && <p style={{ whiteSpace: "pre-wrap" }}><b>Similares:</b> {f.similar_check}</p>}
          </div>
        )}
      </section>

      {ctx.can("plans.read") && (
        <section className="panel" id="acciones">
          <h2>Acciones</h2>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Acción</th><th>Responsable</th><th>Prioridad</th><th>Vence</th><th>Estado</th><th>Avance</th></tr></thead>
              <tbody>
                {actions.map((a) => (
                  <tr key={a.id}>
                    <td className="small">{a.title}{a.closure_evidence && <div className="muted">Evidencia: {a.closure_evidence}</div>}</td>
                    <td className="small">{(a.owner_id ? person.get(a.owner_id) : a.owner_text) || "—"}</td>
                    <td><span className={`tag ${priorityTone(a.priority)}`}>{label(PRIORITY, a.priority)}</span></td>
                    <td className="small">{a.due_on ?? "—"}</td>
                    <td className="small">{label(ACTION_STATUS, a.status)}</td>
                    <td>{a.progress} %</td>
                  </tr>
                ))}
                {actions.length === 0 && <tr><td colSpan={6} className="muted">Sin acciones.</td></tr>}
              </tbody>
            </table>
          </div>
          {actions.length > 0 && <p className="small">El avance y el cierre de cada acción se registran en el <Link href={`/plan/${actions[0].plan_id}`}>Plan de acciones correctivas</Link>.</p>}
          {canWrite && (
            nc && !f.root_cause ? (
              <p className="small muted">Registra la causa raíz para definir las acciones correctivas.</p>
            ) : (
              <details open={actions.length === 0 || (f.status === "en_tratamiento" && f.effective === false)}>
                <summary>{nc ? "Agregar acción correctiva" : "Agregar acción"}</summary>
                <form action={addFindingAction} className="stack" style={{ marginTop: 10 }}>
                  <input type="hidden" name="finding_id" value={f.id} />
                  <label>Acción<input name="title" required maxLength={280} placeholder="Qué se hará para eliminar la causa" /></label>
                  <div className="row">
                    <ComboField name="owner" label="Responsable" options={people} value={owner ?? ""} placeholder="Elige o escribe" />
                    <label>Vence<input type="date" name="due_on" defaultValue={f.due_on ?? ""} /></label>
                  </div>
                  <label>Detalle<textarea name="description" rows={2} maxLength={4000} /></label>
                  <div><button type="submit">Agregar al plan</button></div>
                </form>
              </details>
            )
          )}
        </section>
      )}

      <section className="panel" id="cierre">
        <h2>{nc ? "Verificación de eficacia y cierre" : "Cierre"}</h2>
        {f.verification_notes && <p className="small" style={{ whiteSpace: "pre-wrap" }}>{f.verification_notes}</p>}
        {f.status === "cerrado" && <p className="small"><span className="tag good">Cerrado</span> el {String(f.closed_at ?? "").slice(0, 10)}{f.verified_by ? ` por ${person.get(f.verified_by) ?? "—"}` : ""}.</p>}
        {live && nc && (
          !ctx.can("findings.verify") ? <p className="small muted">La eficacia la verifica quien tiene el permiso «Verificar la eficacia y cerrar hallazgos».</p>
          : isOwner ? <p className="small muted">Eres el responsable del hallazgo: la eficacia la verifica otra persona.</p>
          : f.status !== "por_verificar" ? <p className="small muted">Se verifica cuando todas las acciones estén terminadas.</p>
          : (
            <form action={closeFinding} className="stack">
              <input type="hidden" name="id" value={f.id} />
              <div className="row">
                <label className="check"><input type="radio" name="effective" value="si" required /> Las acciones fueron eficaces: la no conformidad no se repite</label>
                <label className="check"><input type="radio" name="effective" value="no" /> No fueron eficaces</label>
              </div>
              <label>Evidencia de la verificación<textarea name="notes" required rows={2} maxLength={4000} placeholder="Qué se revisó, muestra, periodo observado" /></label>
              <div><button type="submit">Registrar verificación</button></div>
            </form>
          )
        )}
        {live && !nc && ctx.can("findings.write") && (
          <form action={closeFinding} className="stack">
            <input type="hidden" name="id" value={f.id} />
            <label>Cómo se atendió<textarea name="notes" required rows={2} maxLength={4000} /></label>
            <div><button type="submit">Cerrar como atendida</button></div>
          </form>
        )}
        {live && ctx.can("findings.verify") && (
          <details style={{ marginTop: 10 }}>
            <summary className="small">Anular hallazgo</summary>
            <form action={cancelFinding} className="row" style={{ marginTop: 8 }}>
              <input type="hidden" name="id" value={f.id} />
              <label style={{ flex: 1 }}>Motivo<input name="reason" required minLength={5} maxLength={500} placeholder="Duplicado, registrado por error…" /></label>
              <button type="submit" className="danger">Anular</button>
            </form>
          </details>
        )}
        {f.status === "abierto" && actions.length === 0 && ctx.can("findings.write") && (
          <form action={deleteFinding} style={{ marginTop: 10 }}>
            <input type="hidden" name="id" value={f.id} />
            <button type="submit" className="link small">Eliminar (solo si se registró por error y no tiene acciones)</button>
          </form>
        )}
      </section>
    </>
  );
}
