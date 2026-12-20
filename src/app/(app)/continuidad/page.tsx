import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { label } from "@/lib/labels";
import {
  BIA_STATUS, DEPENDENCY_KIND, EXERCISE_TYPE, hoursLabel, PLAN_TYPE_SHORT, statusTone, TIER, tierTone, type ContinuitySummary,
} from "@/lib/continuity";
import ContinuitySubnav from "./subnav";

export const metadata: Metadata = { title: "Continuidad del negocio" };

function Kpi({ href, value, text, warn }: { href?: string; value: string | number; text: string; warn?: boolean }) {
  const body = <><b>{value}</b><small>{text}</small></>;
  return href
    ? <Link href={href} className={`kpi ${warn ? "warn" : ""}`} style={{ textDecoration: "none", color: "inherit" }}>{body}</Link>
    : <div className={`kpi ${warn ? "warn" : ""}`}>{body}</div>;
}

export default async function ContinuityPage() {
  await requirePermission("continuity.read");
  const supabase = await createClient();
  const { data: s } = await supabase.rpc("continuity_summary");
  const sum = s as ContinuitySummary | null;
  const biaId = sum?.bia?.id ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const [critRes, gapsRes, exRes] = await Promise.all([
    biaId
      ? supabase.from("bia_processes").select("id, tier, rto_hours, rpo_hours, mtpd_hours, max_impact, process:processes(id, name)")
          .eq("analysis_id", biaId).lte("tier", 2).order("rto_hours")
      : Promise.resolve({ data: [] }),
    biaId
      ? supabase.from("bia_dependency_gaps").select("dependency_id, entry_id, kind, gap, required_rto_hours, dependency_rto_hours").eq("analysis_id", biaId).not("gap", "is", null).limit(50)
      : Promise.resolve({ data: [] }),
    supabase.from("continuity_exercises").select("id, code, exercise_type, planned_on, plan:continuity_plans(title)").eq("status", "planificada").order("planned_on").limit(10),
  ]);
  type Crit = { id: string; tier: number; rto_hours: number; rpo_hours: number; mtpd_hours: number; max_impact: number; process: { id: string; name: string } | null };
  const crit = (critRes.data ?? []) as unknown as Crit[];
  const { data: covered } = crit.length
    ? await supabase.from("continuity_plan_processes").select("process_id, plan:continuity_plans!inner(code, status, plan_type)").in("process_id", crit.map((c) => c.process?.id ?? ""))
    : { data: [] };
  const plansBy = new Map<string, { code: string; status: string; plan_type: string }[]>();
  for (const c of (covered ?? []) as unknown as { process_id: string; plan: { code: string; status: string; plan_type: string } }[]) {
    plansBy.set(c.process_id, [...(plansBy.get(c.process_id) ?? []), c.plan]);
  }
  const gaps = (gapsRes.data ?? []) as { dependency_id: string; entry_id: string; kind: string; gap: string }[];
  const exercises = (exRes.data ?? []) as unknown as { id: string; code: string; exercise_type: string; planned_on: string; plan: { title: string } | null }[];

  return (
    <>
      <div className="head">
        <h1>Continuidad del negocio</h1>
        <p className="lead">
          Análisis de impacto (BIA), planes de continuidad y recuperación, y sus pruebas, según ISO 22301 e ISO/IEC 27001
          (controles 5.29 y 5.30).
        </p>
      </div>
      <ContinuitySubnav active="/continuidad" />

      {!sum?.bia ? (
        <section className="panel">
          <h2>Empieza por el BIA</h2>
          <p className="small">
            El análisis de impacto define qué procesos son críticos, en cuánto tiempo deben recuperarse (RTO), cuánta información se puede
            perder (RPO) y de qué dependen. Con eso se diseñan los planes de continuidad.
          </p>
          <Link className="btn" href="/continuidad/bia">Crear el BIA</Link>
        </section>
      ) : (
        <>
          <div className="kpis">
            <Kpi href={`/continuidad/bia/${sum.bia.id}`} value={sum.bia.codigo}
              text={`${label(BIA_STATUS, sum.bia.estado)}${sum.bia.proxima_revision ? ` · revisión ${sum.bia.proxima_revision}` : ""}`} warn={sum.bia.estado !== "aprobado" || !!sum.bia.revision_vencida} />
            <Kpi href={`/continuidad/bia/${sum.bia.id}`} value={`${sum.procesos_validados}/${sum.procesos_bia}`} text={`procesos validados${sum.procesos_pendientes ? ` · ${sum.procesos_pendientes} sin diligenciar` : ""}`} warn={sum.procesos_pendientes > 0} />
            <Kpi value={sum.criticos} text="procesos críticos (nivel 1 y 2)" />
            <Kpi value={sum.criticos_sin_plan} text="críticos sin plan aprobado" warn={sum.criticos_sin_plan > 0} />
            <Kpi value={sum.brechas_dependencias} text="brechas en dependencias" warn={sum.brechas_dependencias > 0} />
            {sum.procesos_maestro_criticos_sin_bia > 0 && <Kpi href="/procesos" value={sum.procesos_maestro_criticos_sin_bia} text="procesos de criticidad 4-5 sin BIA" warn />}
          </div>
        </>
      )}
      <div className="kpis">
        <Kpi href="/continuidad/planes" value={`${sum?.planes_aprobados ?? 0}/${sum?.planes ?? 0}`} text="planes aprobados" />
        <Kpi href="/continuidad/planes" value={sum?.planes_revision_vencida ?? 0} text="planes con revisión vencida" warn={(sum?.planes_revision_vencida ?? 0) > 0} />
        <Kpi href="/continuidad/planes" value={sum?.planes_sin_prueba_12m ?? 0} text="planes aprobados sin prueba en 12 meses" warn={(sum?.planes_sin_prueba_12m ?? 0) > 0} />
        <Kpi href="/continuidad/pruebas" value={`${sum?.pruebas_ejecutadas_anio ?? 0}/${sum?.pruebas_anio ?? 0}`} text={`pruebas ejecutadas en ${today.slice(0, 4)}`} />
        <Kpi href="/continuidad/pruebas" value={sum?.pruebas_atrasadas ?? 0} text="pruebas atrasadas" warn={(sum?.pruebas_atrasadas ?? 0) > 0} />
        <Kpi href="/continuidad/pruebas" value={(sum?.pruebas_fallidas_12m ?? 0) + (sum?.rto_incumplido_12m ?? 0)} text="pruebas fallidas o con RTO incumplido (12 meses)" warn={((sum?.pruebas_fallidas_12m ?? 0) + (sum?.rto_incumplido_12m ?? 0)) > 0} />
      </div>

      {crit.length > 0 && (
        <section className="panel">
          <h2>Procesos críticos</h2>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Proceso</th><th>Nivel</th><th>MTPD</th><th>RTO</th><th>RPO</th><th>Planes</th></tr></thead>
              <tbody>
                {crit.map((c) => {
                  const plans = plansBy.get(c.process?.id ?? "") ?? [];
                  const approved = plans.some((p) => p.status === "aprobado");
                  return (
                    <tr key={c.id}>
                      <td><Link href={`/continuidad/bia/proceso/${c.id}`}>{c.process?.name}</Link></td>
                      <td><span className={`tag ${tierTone(c.tier)}`}>{label(TIER, c.tier)}</span></td>
                      <td className="small">{hoursLabel(c.mtpd_hours)}</td>
                      <td className="small">{hoursLabel(c.rto_hours)}</td>
                      <td className="small">{hoursLabel(c.rpo_hours)}</td>
                      <td className="small">
                        {plans.map((p) => <span key={p.code} className={`tag ${statusTone(p.status)}`}>{p.code} {label(PLAN_TYPE_SHORT, p.plan_type)}</span>)}
                        {!approved && <span className="tag crit">Sin plan aprobado</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {gaps.length > 0 && (
        <section className="panel">
          <h2>Brechas en dependencias</h2>
          <ul className="small">
            {gaps.map((g) => <li key={g.dependency_id}><Link href={`/continuidad/bia/proceso/${g.entry_id}#dependencias`}>{label(DEPENDENCY_KIND, g.kind)}</Link>: {g.gap}</li>)}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>Próximas pruebas</h2>
        {exercises.length === 0 ? <p className="muted small">No hay pruebas planificadas. <Link href="/continuidad/pruebas">Programar una prueba</Link></p> : (
          <ul className="small">
            {exercises.map((e) => (
              <li key={e.id}>
                <Link href={`/continuidad/pruebas/${e.id}`}>{e.code}</Link> · {e.planned_on} · {label(EXERCISE_TYPE, e.exercise_type)} · {e.plan?.title}
                {e.planned_on < today && <span className="tag crit">Atrasada</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
