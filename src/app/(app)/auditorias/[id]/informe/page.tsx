import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import {
  AUDIT_METHOD, AUDIT_STATUS, AUDIT_TYPE, checklistSummary, FINDING_STATUS, FINDING_TYPE, ITEM_RESULT, TEAM_ROLE,
} from "@/lib/auditing";
import PrintButton from "@/components/print-button";

export const metadata: Metadata = { title: "Informe de auditoría" };

type Props = { params: Promise<{ id: string }> };

export default async function AuditReportPage({ params }: Props) {
  const ctx = await requirePermission("audits.read");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: a } = await supabase.from("audits").select("*, program:audit_programs(year, title), party:third_parties(name)").eq("id", id).maybeSingle();
  if (!a) notFound();
  const [{ data: team }, { data: fw }, { data: pr }, { data: itemsData }, { data: findingsData }, people] = await Promise.all([
    supabase.from("audit_team").select("role, member_text, profile:profiles(full_name)").eq("audit_id", id).order("role"),
    supabase.from("audit_frameworks").select("framework:frameworks(code, name, version)").eq("audit_id", id),
    supabase.from("audit_processes").select("process:processes(name)").eq("audit_id", id),
    supabase.from("audit_items").select("clause, topic, result, evidence").eq("audit_id", id).order("sort_key").limit(3000),
    ctx.can("findings.read")
      ? supabase.from("findings").select("code, title, finding_type, criterion, evidence, description, owner_id, owner_text, due_on, status").eq("audit_id", id).order("code")
      : Promise.resolve({ data: null }),
    getPeople(),
  ]);
  const members = (team ?? []) as unknown as { role: string; member_text: string | null; profile: { full_name: string } | null }[];
  const frameworks = ((fw ?? []) as unknown as { framework: { code: string; name: string; version: string } }[]).map((x) => x.framework).filter(Boolean);
  const processes = ((pr ?? []) as unknown as { process: { name: string } }[]).map((x) => x.process?.name).filter(Boolean);
  const items = (itemsData ?? []) as { clause: string | null; topic: string; result: string | null; evidence: string | null }[];
  const findings = (findingsData ?? []) as {
    code: string; title: string; finding_type: string; criterion: string | null; evidence: string | null; description: string | null;
    owner_id: string | null; owner_text: string | null; due_on: string | null; status: string;
  }[];
  const sum = checklistSummary(items);
  const person = new Map(people.map((p) => [p.id, p.label]));
  const count = (t: string) => findings.filter((f) => f.finding_type === t).length;
  const program = a.program as { year: number; title: string } | null;
  const party = a.party as { name: string } | null;
  const issued = a.report_at ? String(a.report_at).slice(0, 10) : null;

  return (
    <div className="report stack">
      <div className="row no-print">
        <Link href={`/auditorias/${id}`}>← Volver a la auditoría</Link>
        <PrintButton />
        {!issued && <span className="small muted">Borrador: el informe se emite al cerrar la auditoría.</span>}
      </div>

      <section className="panel">
        <p className="small muted" style={{ margin: 0 }}>{ctx.organization.name} · Informe de auditoría {issued ? `emitido el ${issued}` : "(borrador)"}</p>
        <h1 style={{ margin: "4px 0" }}>{a.title}</h1>
        <p className="small" style={{ margin: 0 }}>
          {a.code} · {label(AUDIT_TYPE, a.audit_type)} · {label(AUDIT_METHOD, a.method)} · Estado: {label(AUDIT_STATUS, a.status)}
          {program && <> · Programa {program.year}</>}{party && <> · Tercero: {party.name}</>}
        </p>
      </section>

      <section className="panel">
        <h2>1. Datos de la auditoría</h2>
        <table>
          <tbody>
            <tr><th style={{ width: 180 }}>Objetivo</th><td style={{ whiteSpace: "pre-wrap" }}>{a.objective ?? "—"}</td></tr>
            <tr><th>Alcance</th><td style={{ whiteSpace: "pre-wrap" }}>{a.scope ?? "—"}</td></tr>
            <tr><th>Criterios</th><td>{frameworks.map((f) => `${f.code}${f.version ? `:${f.version}` : ""} (${f.name})`).join("; ") || "—"}{a.criteria ? `; ${a.criteria}` : ""}</td></tr>
            <tr><th>Procesos auditados</th><td>{processes.join(", ") || "—"}</td></tr>
            <tr><th>Fechas</th><td>Planeadas: {a.planned_start ?? "—"} a {a.planned_end ?? "—"} · Reales: {a.actual_start ?? "—"} a {a.actual_end ?? "—"}</td></tr>
            <tr><th>Equipo auditor</th><td>{members.map((m) => `${m.profile?.full_name ?? m.member_text} (${label(TEAM_ROLE, m.role)})`).join("; ") || "—"}</td></tr>
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>2. Resumen de resultados</h2>
        <table>
          <tbody>
            <tr><th style={{ width: 280 }}>Puntos verificados</th><td>{sum.total} ({sum.no_aplica} no aplican{sum.pending ? `; ${sum.pending} sin calificar` : ""})</td></tr>
            <tr><th>Conformidad sobre lo evaluado</th><td>{sum.pct === null ? "—" : `${sum.pct.toLocaleString("es-CO")} %`}</td></tr>
            <tr><th>No conformidades mayores / menores</th><td>{count("nc_mayor")} / {count("nc_menor")}</td></tr>
            <tr><th>Observaciones / oportunidades de mejora</th><td>{count("observacion")} / {count("oportunidad")}</td></tr>
          </tbody>
        </table>
      </section>

      {a.strengths && (
        <section className="panel">
          <h2>3. Fortalezas</h2>
          <p style={{ whiteSpace: "pre-wrap" }}>{a.strengths}</p>
        </section>
      )}

      <section className="panel">
        <h2>{a.strengths ? 4 : 3}. Hallazgos</h2>
        {findings.length === 0 ? <p>No se registraron hallazgos.</p> : (
          <table>
            <thead><tr><th>Código</th><th>Tipo</th><th>Hallazgo y evidencia</th><th>Criterio</th><th>Responsable</th><th>Estado</th></tr></thead>
            <tbody>
              {findings.map((f) => (
                <tr key={f.code}>
                  <td className="mono">{f.code}</td>
                  <td>{label(FINDING_TYPE, f.finding_type)}</td>
                  <td style={{ whiteSpace: "pre-wrap" }}><b>{f.title}</b>{f.description ? `\n${f.description}` : ""}{f.evidence ? `\nEvidencia: ${f.evidence}` : ""}</td>
                  <td className="small">{f.criterion ?? "—"}</td>
                  <td className="small">{(f.owner_id ? person.get(f.owner_id) : f.owner_text) || "—"}{f.due_on ? ` · ${f.due_on}` : ""}</td>
                  <td className="small">{label(FINDING_STATUS, f.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h2>{a.strengths ? 5 : 4}. Conclusión</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>{a.conclusion ?? "—"}</p>
      </section>

      <section className="panel">
        <h2>Anexo · Lista de verificación</h2>
        <table>
          <thead><tr><th>Requisito</th><th>Qué se verificó</th><th>Resultado</th><th>Evidencia</th></tr></thead>
          <tbody>
            {items.map((i, k) => (
              <tr key={k}>
                <td className="mono small">{i.clause ?? "—"}</td>
                <td className="small" style={{ whiteSpace: "pre-wrap" }}>{i.topic}</td>
                <td className="small">{label(ITEM_RESULT, i.result)}</td>
                <td className="small" style={{ whiteSpace: "pre-wrap" }}>{i.evidence ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="small muted">Generado por la Plataforma GRC el {new Date().toISOString().slice(0, 10)}.</p>
    </div>
  );
}
