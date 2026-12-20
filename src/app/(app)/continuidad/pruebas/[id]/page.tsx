import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { label } from "@/lib/labels";
import { EXERCISE_RESULT, EXERCISE_STATUS, EXERCISE_TYPE, hoursLabel, resultTone } from "@/lib/continuity";
import { FINDING_STATUS, FINDING_TYPE, findingStatusTone, findingTone } from "@/lib/auditing";
import Flash from "@/components/flash";
import ContinuitySubnav from "../../subnav";
import ExerciseForm, { type ExerciseValues } from "../exercise-form";
import { exerciseFinding } from "../../actions";

export const metadata: Metadata = { title: "Prueba de continuidad" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };

export default async function ExercisePage({ params, searchParams }: Props) {
  const ctx = await requirePermission("continuity.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: e } = await supabase.from("continuity_exercises").select("*, plan:continuity_plans(id, code, title, status)").eq("id", id).maybeSingle();
  if (!e) notFound();
  const plan = e.plan as { id: string; code: string; title: string; status: string };
  const { data: findings } = ctx.can("findings.read")
    ? await supabase.from("findings").select("id, code, title, finding_type, status").eq("exercise_id", id).order("code")
    : { data: [] };
  const late = e.rto_achieved_hours !== null && e.rto_target_hours !== null && Number(e.rto_achieved_hours) > Number(e.rto_target_hours);
  return (
    <>
      <div className="head">
        <h1>Prueba {e.code}</h1>
        <p className="lead">
          <Link href={`/continuidad/planes/${plan.id}`}>{plan.code} · {plan.title}</Link> · {label(EXERCISE_TYPE, e.exercise_type)} · {label(EXERCISE_STATUS, e.status)}
          {e.result && <> · <span className={`tag ${resultTone(e.result)}`}>{label(EXERCISE_RESULT, e.result)}</span></>}
          {e.rto_achieved_hours !== null && <> · RTO logrado {hoursLabel(e.rto_achieved_hours)} de {hoursLabel(e.rto_target_hours)} {late && <span className="tag crit">Incumplido</span>}</>}
        </p>
      </div>
      <ContinuitySubnav active="/continuidad/pruebas" />
      <Flash error={sp.error} ok={sp.ok} />
      <section className="panel">
        {ctx.can("continuity.write") ? <ExerciseForm e={e as ExerciseValues} /> : (
          <div className="small">
            <p style={{ whiteSpace: "pre-wrap" }}><b>Escenario:</b> {e.scenario}</p>
            <p style={{ whiteSpace: "pre-wrap" }}><b>Objetivos:</b> {e.objectives ?? "—"}</p>
            <p style={{ whiteSpace: "pre-wrap" }}><b>Participantes:</b> {e.participants ?? "—"}</p>
            <p style={{ whiteSpace: "pre-wrap" }}><b>Lecciones aprendidas:</b> {e.lessons ?? "—"}</p>
          </div>
        )}
      </section>
      {ctx.can("findings.read") && (
        <section className="panel" id="hallazgos">
          <h2>Hallazgos de la prueba</h2>
          <ul className="small">
            {((findings ?? []) as { id: string; code: string; title: string; finding_type: string; status: string }[]).map((f) => (
              <li key={f.id}>
                <Link href={`/hallazgos/${f.id}`}>{f.code}</Link> {f.title} <span className={`tag ${findingTone(f.finding_type)}`}>{label(FINDING_TYPE, f.finding_type)}</span>
                <span className={`tag ${findingStatusTone(f.status)}`}>{label(FINDING_STATUS, f.status)}</span>
              </li>
            ))}
            {(findings ?? []).length === 0 && <li className="muted">Sin hallazgos.</li>}
          </ul>
          {ctx.can("findings.write") && (
            <form action={exerciseFinding} className="row">
              <input type="hidden" name="exercise_id" value={e.id} />
              <label style={{ flex: 1, minWidth: 260 }}>Hallazgo<input name="title" required maxLength={300} placeholder="Ej.: la restauración del respaldo tardó más que el RPO" /></label>
              <label>Tipo
                <select name="finding_type" defaultValue={late || e.result === "fallida" ? "nc_menor" : "oportunidad"}>
                  {Object.entries(FINDING_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <button type="submit" className="ghost">Registrar</button>
            </form>
          )}
        </section>
      )}
    </>
  );
}
