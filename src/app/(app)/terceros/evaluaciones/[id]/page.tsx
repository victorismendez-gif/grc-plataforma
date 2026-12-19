import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { ASSET_CRITICALITY, label } from "@/lib/labels";
import { answerTone, riskTone, TP_ANSWER, TP_ASSESSMENT_STATUS, TP_DOMAIN, TP_RISK } from "@/lib/third-party";
import Flash from "@/components/flash";
import { deleteAssessment, generatePlan, saveAnswers } from "../../actions";

export const metadata: Metadata = { title: "Evaluación de tercero" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Answer = {
  id: string; code: string; domain: string; question: string; weight: number; answer: string | null; comment: string | null;
  sort_order: number; q: { guidance: string | null } | null;
};

export default async function AssessmentPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("third_parties.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: a } = await supabase.from("third_party_assessments")
    .select("*, party:third_parties(id, code, name, criticality)").eq("id", id).maybeSingle();
  if (!a) notFound();
  const [{ data: ans }, people] = await Promise.all([
    supabase.from("third_party_answers").select("id, code, domain, question, weight, answer, comment, sort_order, q:third_party_questions(guidance)")
      .eq("assessment_id", id).order("sort_order").order("code"),
    getPeople(),
  ]);
  const ids = (ans ?? []).map((x) => x.id as string);
  const { count: planned } = ctx.can("plans.read") && ids.length
    ? await supabase.from("actions").select("id", { count: "exact", head: true }).in("third_party_answer_id", ids)
    : { count: 0 };
  const answers = (ans ?? []) as unknown as Answer[];
  const party = a.party as { id: string; code: string; name: string; criticality: number | null };
  const open = a.status === "en_curso";
  const canWrite = ctx.can("third_parties.write") && open;
  const assessor = people.find((x) => x.id === a.assessor_id)?.label;
  const pending = answers.filter((x) => !x.answer).length;
  const gaps = answers.filter((x) => x.answer === "no_cumple" || x.answer === "parcial");
  const byDomain = new Map<string, Answer[]>();
  for (const x of answers) byDomain.set(x.domain, [...(byDomain.get(x.domain) ?? []), x]);

  return (
    <>
      <div className="head">
        <p className="small"><Link href={`/terceros/${party.id}`}>← {party.name}</Link></p>
        <h1>Evaluación {a.code}</h1>
        <p className="lead">
          {party.code} · {party.name} · criticidad {a.criticality ? label(ASSET_CRITICALITY, a.criticality).toLowerCase() : "sin calificar"}
          {assessor && <> · evaluó {assessor}</>} · <span className={`tag ${open ? "warn" : ""}`}>{label(TP_ASSESSMENT_STATUS, a.status)}</span>
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />

      <div className="kpis">
        <div className="kpi"><b>{answers.length}</b><small>preguntas</small></div>
        <div className={`kpi ${pending ? "warn" : ""}`}><b>{pending}</b><small>sin responder</small></div>
        <div className={`kpi ${gaps.length ? "warn" : ""}`}><b>{gaps.length}</b><small>brechas (no cumple o parcial)</small></div>
        <div className="kpi">
          <b>{a.compliance !== null ? `${Number(a.compliance).toLocaleString("es-CO")} %` : "—"}</b>
          <small>cumplimiento{a.risk_level ? <> · riesgo <span className={`tag ${riskTone(a.risk_level)}`}>{label(TP_RISK, a.risk_level)}</span></> : ""}</small>
        </div>
      </div>

      {!open && (
        <section className="panel">
          <p style={{ marginTop: 0 }}>
            Cerrada el {String(a.closed_at ?? "").slice(0, 10)}. Próxima evaluación: <b>{a.next_review_on ?? "—"}</b>.
            {a.summary && <><br /><span className="small" style={{ whiteSpace: "pre-wrap" }}>{a.summary}</span></>}
          </p>
          {gaps.length > 0 && ctx.can("plans.write") && (
            <form action={generatePlan} className="row">
              <input type="hidden" name="assessment_id" value={a.id} />
              <button type="submit" disabled={(planned ?? 0) >= gaps.length}>
                {(planned ?? 0) >= gaps.length ? "Brechas ya enviadas al plan" : `Enviar ${gaps.length - (planned ?? 0)} brecha(s) al plan de trabajo`}
              </button>
              <span className="small muted">Crea una actividad por brecha en el «Plan de seguimiento a terceros», con plazo según la criticidad (30, 60 o 90 días).</span>
            </form>
          )}
        </section>
      )}

      <form action={saveAnswers}>
        <input type="hidden" name="assessment_id" value={a.id} />
        {[...byDomain.entries()].map(([domain, list]) => (
          <section className="panel" key={domain}>
            <h2>{label(TP_DOMAIN, domain)}</h2>
            <div className="tablewrap">
              <table>
                <thead><tr><th style={{ width: "45%" }}>Pregunta</th><th>Respuesta</th><th>Evidencia o comentario</th></tr></thead>
                <tbody>
                  {list.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <span className="mono muted small">{x.code}</span> {x.question}
                        {x.weight > 1 && <span className="small muted"> · peso {x.weight}</span>}
                        {x.q?.guidance && <div className="small muted">{x.q.guidance}</div>}
                      </td>
                      <td>
                        {canWrite ? (
                          <select name={`a_${x.id}`} defaultValue={x.answer ?? ""}>
                            <option value="">Sin responder</option>
                            {Object.entries(TP_ANSWER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        ) : x.answer ? <span className={`tag ${answerTone(x.answer)}`}>{label(TP_ANSWER, x.answer)}</span> : "—"}
                      </td>
                      <td>
                        {canWrite
                          ? <textarea name={`c_${x.id}`} defaultValue={x.comment ?? ""} rows={2} maxLength={2000} style={{ width: "100%" }} />
                          : <span className="small" style={{ whiteSpace: "pre-wrap" }}>{x.comment ?? ""}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
        {canWrite && (
          <section className="panel stack">
            <div className="row">
              <label>Fecha de la evaluación<input type="date" name="assessed_on" defaultValue={a.assessed_on} /></label>
              <label style={{ flex: 1, minWidth: 280 }}>Conclusión<textarea name="summary" defaultValue={a.summary ?? ""} rows={2} maxLength={4000} /></label>
            </div>
            <div className="row">
              <button type="submit" name="close" value="0" className="ghost">Guardar avance</button>
              <button type="submit" name="close" value="1">Guardar y cerrar evaluación</button>
              <span className="small muted">
                Al cerrar se calcula el cumplimiento (cumple = 1, parcial = ½, no cumple = 0, ponderado; «no aplica» no cuenta),
                el riesgo del tercero y la fecha de la siguiente evaluación. Una evaluación cerrada ya no cambia.
              </span>
            </div>
          </section>
        )}
      </form>
      {canWrite && (
        <form action={deleteAssessment} style={{ marginTop: 8 }}>
          <input type="hidden" name="assessment_id" value={a.id} />
          <input type="hidden" name="party_id" value={party.id} />
          <button type="submit" className="danger">Descartar esta evaluación en curso</button>
        </form>
      )}
    </>
  );
}
