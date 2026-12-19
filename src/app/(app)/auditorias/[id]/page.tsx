import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import {
  AUDIT_METHOD, AUDIT_STATUS, AUDIT_TYPE, auditStatusTone, checklistSummary, FINDING_STATUS, FINDING_TYPE, findingStatusTone,
  findingTone, independenceConflicts, ITEM_RESULT, resultTone, TEAM_ROLE,
} from "@/lib/auditing";
import Flash from "@/components/flash";
import AuditForm, { type AuditValues } from "../audit-form";
import {
  addItem, addMember, deleteAudit, deleteItem, generateItems, raiseFindings, removeMember, saveItems, saveReport, setAuditStatus,
} from "../actions";

export const metadata: Metadata = { title: "Auditoría" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Member = { id: string; role: string; profile_id: string | null; member_text: string | null; profile: { full_name: string } | null };
type Item = {
  id: string; clause: string | null; topic: string; result: string | null; evidence: string | null; sort_key: string;
  process: { name: string } | null;
};
type Finding = { id: string; code: string; title: string; finding_type: string; status: string; owner_id: string | null; owner_text: string | null; item_id: string | null };

const NEXT: Record<string, { status: string; text: string; ghost?: boolean }[]> = {
  planificada: [{ status: "en_ejecucion", text: "Iniciar ejecución" }],
  en_ejecucion: [{ status: "informe", text: "Terminar ejecución y pasar a informe" }, { status: "planificada", text: "Volver a planificada", ghost: true }],
  informe: [{ status: "cerrada", text: "Emitir informe y cerrar" }, { status: "en_ejecucion", text: "Volver a ejecución", ghost: true }],
};

export default async function AuditPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("audits.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: a } = await supabase.from("audits").select("*, program:audit_programs(id, year, title), party:third_parties(id, name)").eq("id", id).maybeSingle();
  if (!a) notFound();
  const [{ data: team }, { data: fw }, { data: pr }, { data: itemsData }, { data: findingsData }, { data: programs }, people] = await Promise.all([
    supabase.from("audit_team").select("id, role, profile_id, member_text, profile:profiles(full_name)").eq("audit_id", id).order("role"),
    supabase.from("audit_frameworks").select("framework:frameworks(id, code, name, version)").eq("audit_id", id),
    supabase.from("audit_processes").select("process:processes(id, name, owner_id)").eq("audit_id", id),
    supabase.from("audit_items").select("id, clause, topic, result, evidence, sort_key, process:processes(name)").eq("audit_id", id).order("sort_key").limit(3000),
    ctx.can("findings.read")
      ? supabase.from("findings").select("id, code, title, finding_type, status, owner_id, owner_text, item_id").eq("audit_id", id).order("code")
      : Promise.resolve({ data: null }),
    supabase.from("audit_programs").select("id, year, title").order("year", { ascending: false }),
    getPeople(),
  ]);
  const members = (team ?? []) as unknown as Member[];
  const frameworks = ((fw ?? []) as unknown as { framework: { id: string; code: string; name: string; version: string } | null }[]).map((x) => x.framework!).filter(Boolean);
  const processes = ((pr ?? []) as unknown as { process: { id: string; name: string; owner_id: string | null } | null }[]).map((x) => x.process!).filter(Boolean);
  const items = (itemsData ?? []) as unknown as Item[];
  const findings = (findingsData ?? []) as Finding[];
  const sum = checklistSummary(items);
  const open = a.status === "planificada" || a.status === "en_ejecucion" || a.status === "informe";
  const canLead = ctx.can("audits.lead");
  const canExec = (ctx.can("audits.write") || canLead) && (a.status === "en_ejecucion" || a.status === "planificada");
  const name = (m: Member) => m.profile?.full_name ?? m.member_text ?? "—";
  const conflicts = independenceConflicts(members.map((m) => ({ profile_id: m.profile_id, name: name(m) })), processes);
  const raised = new Set(findings.map((f) => f.item_id));
  const withoutFinding = items.filter((i) => ["no_conforme", "observacion", "oportunidad"].includes(i.result ?? "") && !raised.has(i.id)).length;
  const person = new Map(people.map((p) => [p.id, p.label]));
  const program = a.program as { id: string; year: number; title: string } | null;
  const party = a.party as { id: string; name: string } | null;

  return (
    <>
      <div className="head">
        <p className="small"><Link href={`/auditorias${program ? `?anio=${program.year}` : ""}`}>← Auditorías</Link></p>
        <h1>{a.title} <span className="mono muted small">{a.code}</span></h1>
        <p className="lead">
          <span className={`tag ${auditStatusTone(a.status)}`}>{label(AUDIT_STATUS, a.status)}</span>{" "}
          {label(AUDIT_TYPE, a.audit_type)} · {label(AUDIT_METHOD, a.method)}
          {a.planned_start && <> · {a.planned_start}{a.planned_end && a.planned_end !== a.planned_start ? ` → ${a.planned_end}` : ""}</>}
          {program && <> · Programa {program.year}</>}
          {party && <> · Tercero <Link href={`/terceros/${party.id}`}>{party.name}</Link></>}
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />

      {canLead && open && (
        <section className="panel row">
          {(NEXT[a.status] ?? []).map((n) => (
            <form key={n.status} action={setAuditStatus}>
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="status" value={n.status} />
              <button type="submit" className={n.ghost ? "ghost" : undefined}>{n.text}</button>
            </form>
          ))}
          <Link className="btn ghost" href={`/auditorias/${a.id}/informe`}>Ver informe</Link>
          <form action={setAuditStatus} style={{ marginLeft: "auto" }}>
            <input type="hidden" name="id" value={a.id} />
            <input type="hidden" name="status" value="cancelada" />
            <button type="submit" className="danger">Cancelar auditoría</button>
          </form>
        </section>
      )}
      {!open && (
        <section className="panel row">
          <Link className="btn" href={`/auditorias/${a.id}/informe`}>Ver e imprimir el informe</Link>
          {a.report_at && <span className="small muted">Informe emitido el {String(a.report_at).slice(0, 10)}.</span>}
        </section>
      )}

      <div className="kpis">
        <div className="kpi"><b>{sum.total}</b><small>puntos de verificación</small></div>
        <div className={`kpi ${sum.pending ? "warn" : ""}`}><b>{sum.pending}</b><small>sin calificar</small></div>
        <div className="kpi"><b>{sum.pct === null ? "—" : `${sum.pct.toLocaleString("es-CO")} %`}</b><small>conformidad ({sum.conforme} conformes)</small></div>
        <div className={`kpi ${sum.no_conforme ? "warn" : ""}`}><b>{sum.no_conforme}</b><small>no conformes · {sum.observacion} obs. · {sum.oportunidad} OM</small></div>
      </div>

      <section className="panel">
        <h2>Plan de auditoría</h2>
        <div className="grid2">
          <div className="small">
            {a.objective && <p style={{ whiteSpace: "pre-wrap" }}><b>Objetivo:</b> {a.objective}</p>}
            {a.scope && <p style={{ whiteSpace: "pre-wrap" }}><b>Alcance:</b> {a.scope}</p>}
            <p><b>Criterios:</b> {frameworks.map((f) => `${f.code}${f.version ? `:${f.version}` : ""}`).join(", ") || "—"}{a.criteria ? ` · ${a.criteria}` : ""}</p>
            <p><b>Procesos:</b> {processes.map((p) => p.name).join(", ") || "—"}</p>
          </div>
          <div>
            <h3 style={{ marginTop: 0 }}>Equipo auditor</h3>
            <ul className="small" style={{ paddingLeft: 18 }}>
              {members.map((m) => (
                <li key={m.id}>
                  <b>{label(TEAM_ROLE, m.role)}:</b> {name(m)}{!m.profile_id && <span className="muted"> (externo)</span>}
                  {canLead && open && (
                    <form action={removeMember} style={{ display: "inline", marginLeft: 8 }}>
                      <input type="hidden" name="audit_id" value={a.id} />
                      <input type="hidden" name="id" value={m.id} />
                      <button type="submit" className="link small">quitar</button>
                    </form>
                  )}
                </li>
              ))}
              {members.length === 0 && <li className="muted">Sin equipo asignado.</li>}
            </ul>
            {conflicts.length > 0 && (
              <div className="alert error small">
                <b>Independencia (ISO 19011):</b> un auditor no debería auditar su propio trabajo.
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{conflicts.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            )}
            {canLead && open && (
              <form action={addMember} className="row">
                <input type="hidden" name="audit_id" value={a.id} />
                <label>Usuario
                  <select name="profile_id" defaultValue="" style={{ maxWidth: 220 }}>
                    <option value="">(externo)</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
                <label>o externo<input name="member_text" maxLength={120} placeholder="Nombre y empresa" /></label>
                <label>Rol
                  <select name="role" defaultValue={members.some((m) => m.role === "lider") ? "auditor" : "lider"}>
                    {Object.entries(TEAM_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <button type="submit" className="ghost">Agregar</button>
              </form>
            )}
          </div>
        </div>
        {canLead && (a.status === "planificada" || a.status === "en_ejecucion") && (
          <details style={{ marginTop: 10 }}>
            <summary>Editar plan</summary>
            <div style={{ marginTop: 10 }}>
              <AuditForm
                audit={a as AuditValues}
                frameworkIds={new Set(frameworks.map((f) => f.id))}
                processIds={new Set(processes.map((p) => p.id))}
                programs={(programs ?? []) as { id: string; year: number; title: string }[]}
              />
            </div>
          </details>
        )}
      </section>

      <section className="panel" id="lista">
        <h2>Lista de verificación</h2>
        {canExec && (
          <form action={generateItems} className="row" style={{ marginBottom: 10 }}>
            <input type="hidden" name="audit_id" value={a.id} />
            <button type="submit" className="ghost">Agregar los requisitos de las normas</button>
            <span className="small muted">Toma los requisitos auditables de las normas elegidas como criterio; no duplica los que ya están.</span>
          </form>
        )}
        {items.length === 0 ? <p className="muted">La lista está vacía.</p> : (
          <form action={saveItems}>
            <input type="hidden" name="audit_id" value={a.id} />
            <div className="tablewrap">
              <table>
                <thead><tr><th>Requisito</th><th style={{ width: "34%" }}>Qué se verifica</th><th>Resultado</th><th style={{ width: "34%" }}>Evidencia</th>{canLead && canExec && <th />}</tr></thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id}>
                      <td className="mono small">{i.clause ?? "—"}</td>
                      <td className="small" style={{ whiteSpace: "pre-wrap" }}>{i.topic}{i.process && <div className="muted">Proceso: {i.process.name}</div>}</td>
                      <td>
                        {canExec ? (
                          <select name={`r_${i.id}`} defaultValue={i.result ?? ""}>
                            <option value="">Sin calificar</option>
                            {Object.entries(ITEM_RESULT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        ) : i.result ? <span className={`tag ${resultTone(i.result)}`}>{label(ITEM_RESULT, i.result)}</span> : "—"}
                      </td>
                      <td>
                        {canExec
                          ? <textarea name={`e_${i.id}`} defaultValue={i.evidence ?? ""} rows={2} maxLength={4000} style={{ width: "100%" }} placeholder="Registros, entrevistas, observación" />
                          : <span className="small" style={{ whiteSpace: "pre-wrap" }}>{i.evidence ?? ""}</span>}
                      </td>
                      {canLead && canExec && (
                        <td>
                          <button type="submit" formAction={deleteItem} name="id" value={i.id} className="link small" title="Quitar de la lista">✕</button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canExec && <div style={{ marginTop: 10 }}><button type="submit">Guardar resultados</button></div>}
          </form>
        )}
        {canExec && (
          <details style={{ marginTop: 10 }}>
            <summary className="small">Agregar un punto propio</summary>
            <form action={addItem} className="row" style={{ marginTop: 8 }}>
              <input type="hidden" name="audit_id" value={a.id} />
              <label>Requisito<input name="clause" maxLength={30} style={{ width: 90 }} placeholder="A.5.15" /></label>
              <label style={{ flex: 1, minWidth: 260 }}>Qué se verifica<input name="topic" required maxLength={1000} /></label>
              {processes.length > 0 && (
                <label>Proceso
                  <select name="process_id" defaultValue="">
                    <option value="">—</option>
                    {processes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
              <button type="submit" className="ghost">Agregar</button>
            </form>
          </details>
        )}
      </section>

      {ctx.can("findings.read") && (
        <section className="panel" id="hallazgos">
          <h2>Hallazgos</h2>
          {ctx.can("findings.write") && (a.status === "en_ejecucion" || a.status === "informe") && withoutFinding > 0 && (
            <form action={raiseFindings} className="row" style={{ marginBottom: 10 }}>
              <input type="hidden" name="audit_id" value={a.id} />
              <button type="submit">Registrar hallazgos</button>
              <span className="small muted">Crea un hallazgo por cada resultado «No conforme» (NC menor), «Observación» u «Oportunidad de mejora» que aún no lo tenga.</span>
            </form>
          )}
          <div className="tablewrap">
            <table>
              <thead><tr><th>Hallazgo</th><th>Tipo</th><th>Responsable</th><th>Estado</th></tr></thead>
              <tbody>
                {findings.map((f) => (
                  <tr key={f.id}>
                    <td><Link href={`/hallazgos/${f.id}`}>{f.code}</Link> <span className="small">{f.title}</span></td>
                    <td><span className={`tag ${findingTone(f.finding_type)}`}>{label(FINDING_TYPE, f.finding_type)}</span></td>
                    <td className="small">{(f.owner_id ? person.get(f.owner_id) : f.owner_text) || <span className="muted">Sin asignar</span>}</td>
                    <td><span className={`tag ${findingStatusTone(f.status)}`}>{label(FINDING_STATUS, f.status)}</span></td>
                  </tr>
                ))}
                {findings.length === 0 && <tr><td colSpan={4} className="muted">Sin hallazgos.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="panel" id="informe">
        <h2>Conclusiones del informe</h2>
        {canLead && open ? (
          <form action={saveReport} className="stack">
            <input type="hidden" name="id" value={a.id} />
            <label>Fortalezas<textarea name="strengths" defaultValue={a.strengths ?? ""} rows={3} maxLength={4000} /></label>
            <label>Conclusión de la auditoría (cumplimiento de los criterios y eficacia del sistema)<textarea name="conclusion" defaultValue={a.conclusion ?? ""} rows={4} maxLength={8000} /></label>
            <div><button type="submit" className="ghost">Guardar conclusiones</button></div>
          </form>
        ) : (
          <div className="small">
            {a.strengths && <p style={{ whiteSpace: "pre-wrap" }}><b>Fortalezas:</b> {a.strengths}</p>}
            <p style={{ whiteSpace: "pre-wrap" }}><b>Conclusión:</b> {a.conclusion ?? "—"}</p>
          </div>
        )}
      </section>

      {canLead && a.status === "planificada" && (
        <section className="panel">
          <form action={deleteAudit}>
            <input type="hidden" name="id" value={a.id} />
            <button type="submit" className="danger">Eliminar esta auditoría planificada</button>
          </form>
        </section>
      )}
    </>
  );
}
