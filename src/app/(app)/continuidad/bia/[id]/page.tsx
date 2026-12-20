import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import {
  BIA_ENTRY_STATUS, BIA_STATUS, hoursLabel, IMPACT_SCALE, IMPACTS, impactTone, statusTone, TIER_SHORT, tierTone,
} from "@/lib/continuity";
import { TextArea } from "@/components/fields";
import Flash from "@/components/flash";
import PrintButton from "@/components/print-button";
import ContinuitySubnav from "../../subnav";
import { addBiaProcesses, approveBia, deleteBia, newBiaVersion, removeBiaProcess, saveBia, validateBiaProcess } from "../../actions";

export const metadata: Metadata = { title: "BIA" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Entry = {
  id: string; status: string; tier: number | null; max_impact: number | null; mtpd_hours: number | null; rto_hours: number | null;
  rpo_hours: number | null; owner_id: string | null; owner_text: string | null; workaround: string | null; mbco: string | null;
  impact_financial: number | null; impact_operational: number | null; impact_legal: number | null; impact_reputational: number | null; impact_customer: number | null;
  process: { id: string; name: string; code: string | null; criticality: number | null } | null;
  bia_dependencies: { id: string }[];
};

export default async function BiaPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("continuity.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: b } = await supabase.from("bia_analyses").select("*").eq("id", id).maybeSingle();
  if (!b) notFound();
  const [{ data: entriesData }, { data: gaps }, { data: procs }, people] = await Promise.all([
    supabase.from("bia_processes")
      .select("id, status, tier, max_impact, mtpd_hours, rto_hours, rpo_hours, owner_id, owner_text, workaround, mbco, impact_financial, impact_operational, impact_legal, impact_reputational, impact_customer, process:processes(id, name, code, criticality), bia_dependencies(id)")
      .eq("analysis_id", id).limit(2000),
    supabase.from("bia_dependency_gaps").select("entry_id").eq("analysis_id", id).not("gap", "is", null),
    supabase.from("processes").select("id, name, code, criticality, typology").eq("active", true).neq("typology", "subproceso").order("name").limit(2000),
    getPeople(),
  ]);
  const entries = ((entriesData ?? []) as unknown as Entry[])
    .sort((x, y) => (x.tier ?? 9) - (y.tier ?? 9) || (y.max_impact ?? 0) - (x.max_impact ?? 0) || (x.process?.name ?? "").localeCompare(y.process?.name ?? "", "es"));
  const gapCount = new Map<string, number>();
  for (const g of (gaps ?? []) as { entry_id: string }[]) gapCount.set(g.entry_id, (gapCount.get(g.entry_id) ?? 0) + 1);
  const inBia = new Set(entries.map((e) => e.process?.id));
  const available = ((procs ?? []) as { id: string; name: string; code: string | null; criticality: number | null }[]).filter((p) => !inBia.has(p.id));
  const person = new Map(people.map((p) => [p.id, p.label]));
  const canWrite = ctx.can("continuity.write") && b.status !== "obsoleto";
  const canApprove = ctx.can("continuity.approve");
  const pending = entries.filter((e) => e.status === "pendiente").length;
  const toValidate = entries.filter((e) => e.status === "diligenciado");
  const byTier = [1, 2, 3, 4].map((t) => entries.filter((e) => e.tier === t).length);

  return (
    <>
      <div className="head">
        <h1>{b.title} <span className="mono muted small">{b.code}</span></h1>
        <p className="lead">
          <span className={`tag ${statusTone(b.status)}`}>{label(BIA_STATUS, b.status)}</span>
          {b.approved_at && <> · aprobado el {String(b.approved_at).slice(0, 10)} por {person.get(b.approved_by) ?? "—"}</>}
          {b.next_review_on && <> · próxima revisión {b.next_review_on}</>}
        </p>
      </div>
      <ContinuitySubnav active="/continuidad/bia" />
      <Flash error={sp.error} ok={sp.ok} />

      <div className="kpis">
        <div className="kpi"><b>{entries.length}</b><small>procesos analizados</small></div>
        <div className={`kpi ${pending ? "warn" : ""}`}><b>{pending}</b><small>sin diligenciar</small></div>
        <div className={`kpi ${toValidate.length ? "warn" : ""}`}><b>{toValidate.length}</b><small>por validar</small></div>
        <div className="kpi"><b>{byTier[0]} · {byTier[1]} · {byTier[2]} · {byTier[3]}</b><small>por nivel 1 · 2 · 3 · 4</small></div>
        <div className={`kpi ${gapCount.size ? "warn" : ""}`}><b>{[...gapCount.values()].reduce((a, n) => a + n, 0)}</b><small>brechas en dependencias</small></div>
      </div>

      <section className="panel row no-print">
        <PrintButton label="Imprimir o guardar el BIA en PDF" />
        {ctx.can("reports.export") && <a className="btn ghost" href={`/continuidad/bia/${b.id}/exportar`}>Descargar Excel</a>}
        {canApprove && b.status === "borrador" && (
          <form action={approveBia} className="row">
            <input type="hidden" name="id" value={b.id} />
            <label className="small">Revisar en
              <select name="months" defaultValue="12"><option value="6">6 meses</option><option value="12">12 meses</option><option value="24">24 meses</option></select>
            </label>
            <button type="submit" disabled={entries.length === 0 || pending > 0 || toValidate.length > 0}>Aprobar BIA</button>
          </form>
        )}
        {ctx.can("continuity.write") && b.status !== "borrador" && (
          <form action={newBiaVersion}><input type="hidden" name="id" value={b.id} /><button type="submit" className="ghost">Nueva versión</button></form>
        )}
      </section>
      {b.status === "aprobado" && canWrite && <p className="small muted no-print">Si cambias algo de este BIA aprobado, vuelve a borrador y debe aprobarse otra vez.</p>}

      <section className="panel">
        <h2>Procesos</h2>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Proceso</th>
                {IMPACTS.map((i) => <th key={i.key} title={i.hint} className="small">{i.label}</th>)}
                <th>MTPD</th><th>RTO</th><th>RPO</th><th>Nivel</th><th>Responsable</th><th>Estado</th><th className="no-print" />
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Link href={`/continuidad/bia/proceso/${e.id}`}>{e.process?.name}</Link>
                    {e.bia_dependencies.length > 0 && <div className="small muted">{e.bia_dependencies.length} dependencias{gapCount.get(e.id) ? <span className="tag warn">{gapCount.get(e.id)} brecha(s)</span> : null}</div>}
                  </td>
                  {IMPACTS.map((i) => {
                    const v = e[i.key];
                    return <td key={i.key} title={v ? label(IMPACT_SCALE, v) : ""}>{v ? <span className={`tag ${impactTone(v)}`}>{v}</span> : "—"}</td>;
                  })}
                  <td className="small">{hoursLabel(e.mtpd_hours)}</td>
                  <td className="small">{hoursLabel(e.rto_hours)}</td>
                  <td className="small">{hoursLabel(e.rpo_hours)}</td>
                  <td>{e.tier ? <span className={`tag ${tierTone(e.tier)}`}>{label(TIER_SHORT, e.tier)}</span> : "—"}</td>
                  <td className="small">{(e.owner_id ? person.get(e.owner_id) : e.owner_text) || "—"}</td>
                  <td><span className={`tag ${statusTone(e.status)}`}>{label(BIA_ENTRY_STATUS, e.status)}</span></td>
                  <td className="no-print">
                    {canApprove && e.status === "diligenciado" && (
                      <form action={validateBiaProcess} style={{ display: "inline" }}>
                        <input type="hidden" name="id" value={e.id} />
                        <input type="hidden" name="back" value={`/continuidad/bia/${b.id}`} />
                        <button type="submit" className="link small">validar</button>
                      </form>
                    )}
                    {canWrite && (
                      <form action={removeBiaProcess} style={{ display: "inline", marginLeft: 6 }}>
                        <input type="hidden" name="analysis_id" value={b.id} />
                        <input type="hidden" name="id" value={e.id} />
                        <button type="submit" className="link small" title="Quitar del BIA">✕</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
              {entries.length === 0 && <tr><td colSpan={IMPACTS.length + 8} className="muted">Agrega los procesos que se van a analizar.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="small muted">
          Impacto de 1 (insignificante) a 5 (catastrófico) si el proceso se interrumpe hasta el MTPD. Nivel según el RTO: 1 ≤ 4 h · 2 ≤ 24 h · 3 ≤ 72 h · 4 &gt; 72 h.
        </p>
        {canWrite && (
          <div className="no-print">
            <form action={addBiaProcesses} className="row" style={{ marginTop: 10 }}>
              <input type="hidden" name="analysis_id" value={b.id} />
              <button type="submit" name="preset" value="criticos" className="ghost">Agregar procesos de criticidad 4 y 5</button>
              <button type="submit" name="preset" value="todos" className="ghost">Agregar todos los procesos (sin subprocesos)</button>
            </form>
            <details style={{ marginTop: 8 }}>
              <summary className="small">Elegir procesos ({available.length} disponibles)</summary>
              <form action={addBiaProcesses} className="stack" style={{ marginTop: 6 }}>
                <input type="hidden" name="analysis_id" value={b.id} />
                <fieldset className="checks" style={{ maxHeight: 280, overflow: "auto" }}>
                  {available.map((p) => (
                    <label key={p.id} className="check">
                      <input type="checkbox" name="process_ids" value={p.id} /> {p.name}
                      {p.code && <span className="mono muted small"> {p.code}</span>}
                      {p.criticality && <span className="muted small"> · criticidad {p.criticality}</span>}
                    </label>
                  ))}
                </fieldset>
                <div><button type="submit">Agregar seleccionados</button></div>
              </form>
            </details>
          </div>
        )}
      </section>

      {canWrite && (
        <section className="panel no-print">
          <details>
            <summary>Editar datos del BIA</summary>
            <form action={saveBia} className="stack" style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={b.id} />
              <label>Nombre<input name="title" required maxLength={200} defaultValue={b.title} /></label>
              <div className="row">
                <TextArea name="scope" label="Alcance" value={b.scope} rows={2} />
                <TextArea name="notes" label="Criterios y supuestos" value={b.notes} rows={2} />
              </div>
              <div><button type="submit">Guardar</button></div>
            </form>
          </details>
          {b.status === "borrador" && (
            <form action={deleteBia} style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={b.id} />
              <button type="submit" className="danger">Eliminar este BIA en borrador</button>
            </form>
          )}
        </section>
      )}
      {(b.scope || b.notes) && (
        <section className="panel small">
          {b.scope && <p style={{ whiteSpace: "pre-wrap" }}><b>Alcance:</b> {b.scope}</p>}
          {b.notes && <p style={{ whiteSpace: "pre-wrap" }}><b>Criterios y supuestos:</b> {b.notes}</p>}
        </section>
      )}
    </>
  );
}
