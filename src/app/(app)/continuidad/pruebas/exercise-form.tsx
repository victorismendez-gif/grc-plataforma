import { EXERCISE_RESULT, EXERCISE_STATUS, EXERCISE_TYPE } from "@/lib/continuity";
import { saveExercise } from "../actions";

export type ExerciseValues = {
  id: string; exercise_type: string; scenario: string; objectives: string | null; planned_on: string; executed_on: string | null;
  status: string; result: string | null; rto_target_hours: number | null; rto_achieved_hours: number | null; participants: string | null; lessons: string | null;
};

export default function ExerciseForm({ e, plans, planId, defaultRto }: {
  e?: ExerciseValues; plans?: { id: string; code: string; title: string }[]; planId?: string; defaultRto?: number | null;
}) {
  return (
    <form action={saveExercise} className="stack">
      {e && <input type="hidden" name="id" value={e.id} />}
      <div className="row">
        {!e && plans && (
          <label>Plan
            <select name="plan_id" defaultValue={planId ?? ""} required style={{ maxWidth: 320 }}>
              <option value="">Elige el plan</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}
            </select>
          </label>
        )}
        <label>Tipo
          <select name="exercise_type" defaultValue={e?.exercise_type ?? "escritorio"}>
            {Object.entries(EXERCISE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Fecha planeada<input type="date" name="planned_on" required defaultValue={e?.planned_on ?? ""} /></label>
        <label>RTO meta (horas)<input name="rto_target_hours" inputMode="decimal" defaultValue={e?.rto_target_hours ?? defaultRto ?? ""} style={{ width: 110 }} /></label>
      </div>
      <label>Escenario<textarea name="scenario" required rows={2} maxLength={2000} defaultValue={e?.scenario ?? ""} placeholder="Ej.: indisponibilidad del centro de datos principal por 24 horas" /></label>
      <label>Objetivos<textarea name="objectives" rows={2} maxLength={4000} defaultValue={e?.objectives ?? ""} /></label>
      {e && (
        <>
          <div className="row">
            <label>Estado
              <select name="status" defaultValue={e.status}>
                {Object.entries(EXERCISE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Fecha real<input type="date" name="executed_on" defaultValue={e.executed_on ?? ""} /></label>
            <label>Resultado
              <select name="result" defaultValue={e.result ?? ""}>
                <option value="">—</option>
                {Object.entries(EXERCISE_RESULT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>RTO logrado (horas)<input name="rto_achieved_hours" inputMode="decimal" defaultValue={e.rto_achieved_hours ?? ""} style={{ width: 110 }} /></label>
          </div>
          <label>Participantes<textarea name="participants" rows={2} maxLength={2000} defaultValue={e.participants ?? ""} /></label>
          <label>Resultados y lecciones aprendidas<textarea name="lessons" rows={4} maxLength={8000} defaultValue={e.lessons ?? ""} /></label>
        </>
      )}
      <div><button type="submit">{e ? "Guardar" : "Programar prueba"}</button></div>
    </form>
  );
}
