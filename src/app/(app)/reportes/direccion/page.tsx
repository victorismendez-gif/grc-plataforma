import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { label, PLAN_ORIGIN } from "@/lib/labels";
import { AUDIT_STATUS, FINDING_STATUS, FINDING_TYPE } from "@/lib/auditing";
import { pct, type Summary } from "@/lib/dashboard";
import { TP_RISK } from "@/lib/third-party";
import PrintButton from "@/components/print-button";
import type { ContinuitySummary } from "@/lib/continuity";

export const metadata: Metadata = { title: "Revisión por la dirección" };

type SP = { anio?: string };

function Blank({ title, hint }: { title: string; hint: string }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      <p className="small muted">{hint}</p>
      <div style={{ border: "1px dashed var(--line)", minHeight: 80, borderRadius: 4 }} />
    </section>
  );
}

export default async function ManagementReviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("reports.read");
  const sp = await searchParams;
  const year = Number.parseInt(sp.anio ?? "", 10) || new Date().getFullYear();
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const supabase = await createClient();
  const can = (p: Parameters<typeof ctx.can>[0]) => ctx.can(p);
  const empty = Promise.resolve({ data: null });
  const [{ data: s }, prevRes, findingsRes, auditsRes, risksRes, tpRes] = await Promise.all([
    supabase.rpc("dashboard_summary"),
    can("plans.read")
      ? supabase.from("actions").select("title, status, due_on, progress, plan:action_plans!inner(origin)").eq("plan.origin", "direccion").limit(500)
      : empty,
    can("findings.read")
      ? supabase.from("findings").select("code, title, finding_type, status, source, detected_on, due_on, effective").gte("detected_on", from).lte("detected_on", to).order("code").limit(2000)
      : empty,
    can("audits.read")
      ? supabase.from("audits").select("code, title, status, planned_start, actual_end, conclusion, findings(finding_type)").gte("planned_start", from).lte("planned_start", to).order("planned_start")
      : empty,
    can("risks.read")
      ? supabase.from("risk_entries_view").select("code, risk_name, cause, residual_zone, residual_score, out_of_tolerance, has_treatment, accepted_at").eq("active", true).eq("out_of_tolerance", true).order("residual_score", { ascending: false }).limit(100)
      : empty,
    can("third_parties.read")
      ? supabase.from("third_parties").select("code, name, criticality, risk_level, compliance, next_review_on").eq("status", "activo").in("risk_level", ["alto", "critico"]).order("name")
      : empty,
  ]);
  const { data: csData } = can("continuity.read") ? await supabase.rpc("continuity_summary") : { data: null };
  const cont = csData as ContinuitySummary | null;
  const sum = (s ?? {}) as Summary;
  const prev = (prevRes.data ?? []) as unknown as { title: string; status: string; due_on: string | null; progress: number }[];
  const findings = (findingsRes.data ?? []) as { code: string; title: string; finding_type: string; status: string; source: string; detected_on: string; due_on: string | null; effective: boolean | null }[];
  const audits = (auditsRes.data ?? []) as unknown as { code: string; title: string; status: string; planned_start: string | null; actual_end: string | null; conclusion: string | null; findings: { finding_type: string }[] }[];
  const risks = (risksRes.data ?? []) as { code: string; risk_name: string; cause: string | null; residual_zone: string | null; residual_score: number | null; has_treatment: boolean; accepted_at: string | null }[];
  const tps = (tpRes.data ?? []) as { code: string; name: string; criticality: number | null; risk_level: string; compliance: number | null; next_review_on: string | null }[];
  const nc = findings.filter((f) => f.finding_type === "nc_mayor" || f.finding_type === "nc_menor");
  const ncOpen = nc.filter((f) => f.status !== "cerrado" && f.status !== "anulado");
  const opportunities = findings.filter((f) => f.finding_type === "oportunidad" && f.status !== "cerrado" && f.status !== "anulado");
  const today = new Date().toISOString().slice(0, 10);
  let n = 0;
  const h = (t: string) => `${++n}. ${t}`;

  return (
    <div className="report stack">
      <div className="row no-print">
        <Link href="/reportes">← Reportes</Link>
        <form method="get" className="row">
          <label>Periodo
            <select name="anio" defaultValue={String(year)}>
              {[0, 1, 2, 3].map((k) => new Date().getFullYear() - k).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <button type="submit" className="ghost">Ver</button>
        </form>
        <PrintButton />
      </div>

      <section className="panel">
        <p className="small muted" style={{ margin: 0 }}>{ctx.organization.name} · generado el {today}</p>
        <h1 style={{ margin: "4px 0" }}>Informe para la revisión por la dirección · {year}</h1>
        <p className="small">Entradas de la revisión del sistema de gestión de seguridad de la información (ISO/IEC 27001, 9.3.2). Los datos de hallazgos y auditorías corresponden al periodo; los de riesgos, controles, planes y terceros, al estado actual.</p>
      </section>

      <section className="panel">
        <h2>{h("Estado de las acciones de revisiones anteriores")}</h2>
        {prev.length === 0 ? <p className="small">No hay acciones registradas con origen «{label(PLAN_ORIGIN, "direccion")}».</p> : (
          <p className="small">
            {prev.length} acciones: {prev.filter((a) => a.status === "terminada").length} terminadas, {prev.filter((a) => a.status === "pendiente" || a.status === "en_curso").length} abiertas
            ({prev.filter((a) => (a.status === "pendiente" || a.status === "en_curso") && a.due_on && a.due_on < today).length} vencidas).
          </p>
        )}
      </section>

      <Blank title={h("Cambios en las cuestiones externas e internas y en las partes interesadas")} hint="Para completar en la reunión: cambios del contexto, legales, tecnológicos, del negocio y de las necesidades de las partes interesadas." />

      <section className="panel">
        <h2>{h("Desempeño y eficacia del sistema")}</h2>
        <h3>No conformidades y acciones correctivas</h3>
        <table>
          <tbody>
            <tr><th style={{ width: 320 }}>No conformidades del periodo (mayores / menores)</th><td>{nc.filter((f) => f.finding_type === "nc_mayor").length} / {nc.filter((f) => f.finding_type === "nc_menor").length}</td></tr>
            <tr><th>Abiertas hoy</th><td>{ncOpen.length}{ncOpen.filter((f) => f.due_on && f.due_on < today).length ? ` (${ncOpen.filter((f) => f.due_on && f.due_on < today).length} vencidas)` : ""}</td></tr>
            <tr><th>Cerradas con acciones eficaces</th><td>{nc.filter((f) => f.status === "cerrado" && f.effective).length}</td></tr>
            <tr><th>Verificadas como no eficaces al menos una vez</th><td>{sum.hallazgos?.no_eficaces ?? "—"}</td></tr>
          </tbody>
        </table>
        {ncOpen.length > 0 && (
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>Código</th><th>No conformidad</th><th>Tipo</th><th>Estado</th><th>Fecha límite</th></tr></thead>
            <tbody>{ncOpen.map((f) => <tr key={f.code}><td className="mono small">{f.code}</td><td className="small">{f.title}</td><td className="small">{label(FINDING_TYPE, f.finding_type)}</td><td className="small">{label(FINDING_STATUS, f.status)}</td><td className="small">{f.due_on ?? "—"}</td></tr>)}</tbody>
          </table>
        )}

        <h3>Seguimiento y medición</h3>
        <table>
          <tbody>
            {sum.gap && <tr><th style={{ width: 320 }}>Cumplimiento del último diagnóstico GAP ({sum.gap.codigo})</th><td>{sum.gap.cumplimiento ?? "—"} %</td></tr>}
            {sum.controles && <tr><th style={{ width: 320 }}>Controles implementados</th><td>{sum.controles.implementados} de {sum.controles.total} ({pct(sum.controles.implementados, sum.controles.total) ?? "—"} %); {sum.controles.sin_evaluar} sin evaluación de eficacia</td></tr>}
            {sum.acciones && <tr><th>Planes de acción</th><td>{sum.acciones.abiertas} actividades abiertas, {sum.acciones.vencidas} vencidas; avance promedio {sum.acciones.avance ?? "—"} %</td></tr>}
            {sum.documentos && <tr><th>Documentos</th><td>{sum.documentos.vigentes} vigentes; {sum.documentos.revision_vencida} con revisión periódica vencida; {sum.documentos.en_flujo} versiones en revisión o aprobación</td></tr>}
          </tbody>
        </table>

        <h3>Resultados de auditoría</h3>
        {audits.length === 0 ? <p className="small">No hay auditorías planeadas en {year}.</p> : (
          <table>
            <thead><tr><th>Auditoría</th><th>Estado</th><th>NC</th><th>Conclusión</th></tr></thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.code}>
                  <td className="small"><span className="mono">{a.code}</span> {a.title}</td>
                  <td className="small">{label(AUDIT_STATUS, a.status)}{a.actual_end ? ` ${a.actual_end}` : ""}</td>
                  <td className="small">{a.findings.filter((f) => f.finding_type === "nc_mayor" || f.finding_type === "nc_menor").length}</td>
                  <td className="small" style={{ whiteSpace: "pre-wrap" }}>{a.conclusion ? a.conclusion.slice(0, 400) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <Blank title={h("Retroalimentación de las partes interesadas")} hint="Para completar: quejas, requerimientos de clientes, entes de control y otras partes interesadas." />

      {sum.riesgos && (
        <section className="panel">
          <h2>{h("Resultados de la valoración de riesgos y estado del tratamiento")}</h2>
          <p className="small">
            {sum.riesgos.valorados} escenarios valorados de {sum.riesgos.total}. Por zona residual: {Object.entries(sum.riesgos.zonas_residual).map(([z, k]) => `${z} ${k}`).join(" · ") || "—"}.
            {" "}{sum.riesgos.fuera_tolerancia} fuera de tolerancia sin aceptar, {sum.riesgos.sin_tratamiento} de ellos sin tratamiento; {sum.riesgos.aceptados} aceptados.
          </p>
          {risks.length > 0 && (
            <table>
              <thead><tr><th>Escenario</th><th>Riesgo · causa</th><th>Residual</th><th>Tratamiento</th></tr></thead>
              <tbody>
                {risks.map((r) => (
                  <tr key={r.code}>
                    <td className="mono small">{r.code}</td>
                    <td className="small">{r.risk_name}{r.cause ? ` · ${r.cause}` : ""}</td>
                    <td className="small">{r.residual_zone} ({r.residual_score})</td>
                    <td className="small">{r.accepted_at ? "Aceptado" : r.has_treatment ? "Con plan" : "Sin tratamiento"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {sum.terceros && (
        <section className="panel">
          <h2>{h("Proveedores y terceros")}</h2>
          <p className="small">
            {sum.terceros.activos} terceros activos ({sum.terceros.criticos} críticos); {sum.terceros.evaluacion_vencida} con evaluación vencida o pendiente;
            {" "}{sum.terceros.riesgo_alto} con riesgo alto o crítico; {sum.terceros.contratos_por_vencer} contratos vencen en 60 días.
          </p>
          {tps.length > 0 && (
            <table>
              <thead><tr><th>Tercero</th><th>Riesgo</th><th>Cumplimiento</th><th>Próxima evaluación</th></tr></thead>
              <tbody>{tps.map((t) => <tr key={t.code}><td className="small">{t.name}</td><td className="small">{label(TP_RISK, t.risk_level)}</td><td className="small">{t.compliance ?? "—"} %</td><td className="small">{t.next_review_on ?? "—"}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      )}

      {cont && (
        <section className="panel">
          <h2>{h("Continuidad del negocio")}</h2>
          <table>
            <tbody>
              <tr><th style={{ width: 320 }}>Análisis de impacto (BIA)</th><td>{cont.bia ? `${cont.bia.codigo} · ${cont.bia.estado}${cont.bia.aprobado ? ` el ${cont.bia.aprobado.slice(0, 10)}` : ""}${cont.bia.revision_vencida ? " · revisión vencida" : ""}` : "No se ha realizado"}</td></tr>
              <tr><th>Procesos analizados / validados</th><td>{cont.procesos_bia} / {cont.procesos_validados}</td></tr>
              <tr><th>Procesos críticos (nivel 1 y 2) sin plan aprobado</th><td>{cont.criticos_sin_plan} de {cont.criticos}</td></tr>
              <tr><th>Brechas en dependencias</th><td>{cont.brechas_dependencias}</td></tr>
              <tr><th>Planes aprobados / revisión vencida</th><td>{cont.planes_aprobados} de {cont.planes} / {cont.planes_revision_vencida}</td></tr>
              <tr><th>Pruebas del año ejecutadas</th><td>{cont.pruebas_ejecutadas_anio} de {cont.pruebas_anio}{cont.pruebas_atrasadas ? ` (${cont.pruebas_atrasadas} atrasadas)` : ""}</td></tr>
              <tr><th>Pruebas fallidas o con RTO incumplido (12 meses)</th><td>{cont.pruebas_fallidas_12m} / {cont.rto_incumplido_12m}</td></tr>
              <tr><th>Planes aprobados sin prueba en 12 meses</th><td>{cont.planes_sin_prueba_12m}</td></tr>
            </tbody>
          </table>
        </section>
      )}

      <section className="panel">
        <h2>{h("Oportunidades de mejora")}</h2>
        {opportunities.length === 0 ? <p className="small">No hay oportunidades de mejora abiertas registradas en el periodo.</p> : (
          <ul className="small">{opportunities.map((f) => <li key={f.code}><span className="mono">{f.code}</span> {f.title}</li>)}</ul>
        )}
      </section>

      <Blank title={h("Decisiones y acciones de la dirección")} hint="Resultados de la revisión (9.3.3): decisiones sobre oportunidades de mejora y cambios necesarios al sistema. Regístralas luego como un plan con origen «Revisión por la dirección»." />
      <section className="panel">
        <table>
          <tbody>
            <tr><th style={{ width: 220 }}>Fecha de la revisión</th><td /></tr>
            <tr><th>Participantes</th><td style={{ height: 40 }} /></tr>
            <tr><th>Firma de la alta dirección</th><td style={{ height: 40 }} /></tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}
