import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { label } from "@/lib/labels";
import { AUDIT_STATUS, AUDIT_TYPE, auditStatusTone, PROGRAM_STATUS } from "@/lib/auditing";
import { TextArea } from "@/components/fields";
import Flash from "@/components/flash";
import AuditForm from "./audit-form";
import { approveProgram, saveProgram } from "./actions";

export const metadata: Metadata = { title: "Auditorías" };

type SP = { error?: string; ok?: string; anio?: string };
type Program = {
  id: string; year: number; title: string; objectives: string | null; scope: string | null; criteria: string | null;
  risks: string | null; resources: string | null; status: string; approved_at: string | null;
  approver: { full_name: string } | null;
};
type Audit = {
  id: string; code: string; title: string; audit_type: string; status: string; planned_start: string | null; planned_end: string | null;
  program_id: string | null; audit_team: { role: string; member_text: string | null; profile: { full_name: string } | null }[];
  findings: { finding_type: string; status: string }[];
};

export default async function AuditsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("audits.read");
  const sp = await searchParams;
  const canLead = ctx.can("audits.lead");
  const year = Number.parseInt(sp.anio ?? "", 10) || new Date().getFullYear();
  const supabase = await createClient();
  const [{ data: programsData }, { data: auditsData }] = await Promise.all([
    supabase.from("audit_programs").select("id, year, title, objectives, scope, criteria, risks, resources, status, approved_at, approver:profiles(full_name)").order("year", { ascending: false }),
    supabase.from("audits")
      .select("id, code, title, audit_type, status, planned_start, planned_end, program_id, audit_team(role, member_text, profile:profiles(full_name)), findings(finding_type, status)")
      .order("planned_start", { ascending: true, nullsFirst: false }).limit(1000),
  ]);
  const programs = (programsData ?? []) as unknown as Program[];
  const program = programs.find((p) => p.year === year);
  const all = (auditsData ?? []) as unknown as Audit[];
  const audits = all.filter((a) => (program && a.program_id === program.id) || (!a.program_id && (a.planned_start ?? "").startsWith(String(year))));
  const years = [...new Set([year, ...programs.map((p) => p.year), new Date().getFullYear() + 1])].sort((a, b) => b - a);
  const today = new Date().toISOString().slice(0, 10);
  const leader = (a: Audit) => {
    const l = a.audit_team.find((m) => m.role === "lider");
    return l ? l.profile?.full_name ?? l.member_text : null;
  };
  const k = {
    total: audits.filter((a) => a.status !== "cancelada").length,
    done: audits.filter((a) => a.status === "cerrada").length,
    late: audits.filter((a) => a.status === "planificada" && a.planned_start && a.planned_start < today).length,
    nc: audits.flatMap((a) => a.findings).filter((f) => (f.finding_type === "nc_mayor" || f.finding_type === "nc_menor") && f.status !== "cerrado" && f.status !== "anulado").length,
  };

  return (
    <>
      <div className="head">
        <h1>Auditorías</h1>
        <p className="lead">
          Programa anual y auditorías según ISO 19011: plan, equipo, lista de verificación sobre los requisitos de las normas,
          hallazgos e informe. Los hallazgos se tratan en <Link href="/hallazgos">Hallazgos</Link>.
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />
      <form method="get" className="row" style={{ marginBottom: 12 }}>
        <label>Año
          <select name="anio" defaultValue={String(year)}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <button type="submit" className="ghost">Ver</button>
      </form>

      <div className="kpis">
        <div className="kpi"><b>{k.total}</b><small>auditorías en {year}</small></div>
        <div className="kpi"><b>{k.total ? Math.round((100 * k.done) / k.total) : 0} %</b><small>ejecución del programa ({k.done} cerradas)</small></div>
        <div className={`kpi ${k.late ? "warn" : ""}`}><b>{k.late}</b><small>atrasadas (no iniciadas a tiempo)</small></div>
        <div className={`kpi ${k.nc ? "warn" : ""}`}><b>{k.nc}</b><small>no conformidades abiertas</small></div>
      </div>

      <section className="panel">
        <h2>Programa de auditoría {year}</h2>
        {program ? (
          <>
            <p className="small">
              <span className={`tag ${program.status === "aprobado" ? "good" : ""}`}>{label(PROGRAM_STATUS, program.status)}</span>{" "}
              {program.title}
              {program.approved_at && <> · aprobado por {program.approver?.full_name ?? "—"} el {program.approved_at.slice(0, 10)}</>}
            </p>
            {program.objectives && <p className="small" style={{ whiteSpace: "pre-wrap" }}><b>Objetivos:</b> {program.objectives}</p>}
            {program.scope && <p className="small" style={{ whiteSpace: "pre-wrap" }}><b>Alcance:</b> {program.scope}</p>}
            {canLead && program.status === "borrador" && (
              <form action={approveProgram} style={{ marginBottom: 10 }}>
                <input type="hidden" name="id" value={program.id} />
                <input type="hidden" name="year" value={year} />
                <button type="submit">Aprobar programa</button>
              </form>
            )}
          </>
        ) : <p className="muted">No hay programa para {year}.</p>}
        {canLead && (
          <details>
            <summary>{program ? "Editar programa" : `Crear el programa ${year}`}</summary>
            <form action={saveProgram} className="stack" style={{ marginTop: 10 }}>
              {program && <input type="hidden" name="id" value={program.id} />}
              <input type="hidden" name="year" value={year} />
              <label>Nombre<input name="title" defaultValue={program?.title ?? `Programa de auditoría ${year}`} maxLength={200} /></label>
              <div className="row">
                <TextArea name="objectives" label="Objetivos" value={program?.objectives} rows={2} />
                <TextArea name="scope" label="Alcance" value={program?.scope} rows={2} />
              </div>
              <div className="row">
                <TextArea name="criteria" label="Criterios" value={program?.criteria} rows={2} />
                <TextArea name="risks" label="Riesgos y oportunidades del programa" value={program?.risks} rows={2} />
                <TextArea name="resources" label="Recursos" value={program?.resources} rows={2} />
              </div>
              <div><button type="submit">Guardar programa</button></div>
            </form>
          </details>
        )}
      </section>

      <section className="panel">
        <h2>Auditorías</h2>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Auditoría</th><th>Tipo</th><th>Fechas</th><th>Auditor líder</th><th>Estado</th><th>Hallazgos</th></tr></thead>
            <tbody>
              {audits.map((a) => {
                const nc = a.findings.filter((f) => f.finding_type === "nc_mayor" || f.finding_type === "nc_menor").length;
                const late = a.status === "planificada" && a.planned_start && a.planned_start < today;
                return (
                  <tr key={a.id}>
                    <td><Link href={`/auditorias/${a.id}`}>{a.title}</Link> <span className="mono muted small">{a.code}</span></td>
                    <td className="small">{label(AUDIT_TYPE, a.audit_type)}</td>
                    <td className="small">{a.planned_start ?? "—"}{a.planned_end && a.planned_end !== a.planned_start ? ` → ${a.planned_end}` : ""}{late && <span className="tag crit">Atrasada</span>}</td>
                    <td className="small">{leader(a) ?? <span className="muted">Sin asignar</span>}</td>
                    <td><span className={`tag ${auditStatusTone(a.status)}`}>{label(AUDIT_STATUS, a.status)}</span></td>
                    <td className="small">{a.findings.length ? `${a.findings.length} (${nc} NC)` : "—"}</td>
                  </tr>
                );
              })}
              {audits.length === 0 && <tr><td colSpan={6} className="muted">No hay auditorías para {year}.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {canLead && (
        <section className="panel">
          <details>
            <summary>Nueva auditoría</summary>
            <div style={{ marginTop: 10 }}>
              <AuditForm programs={programs.map((p) => ({ id: p.id, year: p.year, title: p.title }))} defaultProgram={program?.id} />
            </div>
          </details>
        </section>
      )}
    </>
  );
}
