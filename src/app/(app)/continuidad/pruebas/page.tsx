import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { label } from "@/lib/labels";
import { EXERCISE_RESULT, EXERCISE_STATUS, EXERCISE_TYPE, hoursLabel, resultTone } from "@/lib/continuity";
import Flash from "@/components/flash";
import ContinuitySubnav from "../subnav";
import ExerciseForm from "./exercise-form";

export const metadata: Metadata = { title: "Pruebas de continuidad" };

type Ex = {
  id: string; code: string; exercise_type: string; scenario: string; planned_on: string; executed_on: string | null; status: string;
  result: string | null; rto_target_hours: number | null; rto_achieved_hours: number | null; plan: { id: string; code: string; title: string } | null;
  findings: { id: string }[];
};

export default async function ExercisesPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; plan?: string; anio?: string }> }) {
  const ctx = await requirePermission("continuity.read");
  const sp = await searchParams;
  const year = Number.parseInt(sp.anio ?? "", 10) || new Date().getFullYear();
  const supabase = await createClient();
  const [{ data }, { data: plans }] = await Promise.all([
    supabase.from("continuity_exercises")
      .select("id, code, exercise_type, scenario, planned_on, executed_on, status, result, rto_target_hours, rto_achieved_hours, plan:continuity_plans(id, code, title), findings(id)")
      .gte("planned_on", `${year}-01-01`).lte("planned_on", `${year}-12-31`).order("planned_on"),
    supabase.from("continuity_plans").select("id, code, title").neq("status", "obsoleto").order("code"),
  ]);
  const list = (data ?? []) as unknown as Ex[];
  const today = new Date().toISOString().slice(0, 10);
  const live = list.filter((e) => e.status !== "cancelada");
  const done = live.filter((e) => e.status === "ejecutada");
  return (
    <>
      <div className="head">
        <h1>Pruebas de continuidad</h1>
        <p className="lead">Programa anual de ejercicios y pruebas de los planes: escenario, resultado, tiempo de recuperación logrado frente al RTO y lecciones aprendidas.</p>
      </div>
      <ContinuitySubnav active="/continuidad/pruebas" />
      <Flash error={sp.error} ok={sp.ok} />
      <form method="get" className="row" style={{ marginBottom: 10 }}>
        <label>Año<select name="anio" defaultValue={String(year)}>{[year + 1, year, year - 1, year - 2].map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
        <button type="submit" className="ghost">Ver</button>
      </form>
      <div className="kpis">
        <div className="kpi"><b>{live.length}</b><small>pruebas programadas en {year}</small></div>
        <div className="kpi"><b>{live.length ? Math.round((100 * done.length) / live.length) : 0} %</b><small>ejecutadas ({done.length})</small></div>
        <div className={`kpi ${live.some((e) => e.status === "planificada" && e.planned_on < today) ? "warn" : ""}`}><b>{live.filter((e) => e.status === "planificada" && e.planned_on < today).length}</b><small>atrasadas</small></div>
        <div className={`kpi ${done.some((e) => e.result === "fallida") ? "warn" : ""}`}><b>{done.filter((e) => e.result === "exitosa").length} / {done.filter((e) => e.result === "fallida").length}</b><small>exitosas / fallidas</small></div>
      </div>
      <section className="panel">
        <div className="tablewrap">
          <table>
            <thead><tr><th>Prueba</th><th>Plan</th><th>Tipo</th><th>Fecha</th><th>Estado</th><th>Resultado</th><th>RTO meta / logrado</th><th>Hallazgos</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td><Link href={`/continuidad/pruebas/${e.id}`}>{e.code}</Link><div className="small muted">{e.scenario.slice(0, 80)}</div></td>
                  <td className="small">{e.plan ? <Link href={`/continuidad/planes/${e.plan.id}`}>{e.plan.code}</Link> : "—"}</td>
                  <td className="small">{label(EXERCISE_TYPE, e.exercise_type)}</td>
                  <td className="small">{e.executed_on ?? e.planned_on}{e.status === "planificada" && e.planned_on < today && <span className="tag crit">Atrasada</span>}</td>
                  <td className="small">{label(EXERCISE_STATUS, e.status)}</td>
                  <td>{e.result ? <span className={`tag ${resultTone(e.result)}`}>{label(EXERCISE_RESULT, e.result)}</span> : "—"}</td>
                  <td className="small">{hoursLabel(e.rto_target_hours)} / {hoursLabel(e.rto_achieved_hours)}
                    {e.rto_achieved_hours !== null && e.rto_target_hours !== null && Number(e.rto_achieved_hours) > Number(e.rto_target_hours) && <span className="tag crit">Incumplido</span>}</td>
                  <td className="small">{e.findings.length || "—"}</td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={8} className="muted">No hay pruebas en {year}.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {ctx.can("continuity.write") && (
        <section className="panel">
          <h2>Programar prueba</h2>
          {(plans ?? []).length === 0 ? <p className="muted small">Primero crea un plan de continuidad.</p>
            : <ExerciseForm plans={(plans ?? []) as { id: string; code: string; title: string }[]} planId={sp.plan} />}
        </section>
      )}
    </>
  );
}
