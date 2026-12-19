import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ASSET_CRITICALITY, label } from "@/lib/labels";
import { TP_DOMAIN } from "@/lib/third-party";
import Flash from "@/components/flash";
import { saveQuestion, seedQuestions } from "../actions";

export const metadata: Metadata = { title: "Banco de preguntas de terceros" };

type Q = {
  id: string; code: string; domain: string; question: string; guidance: string | null; weight: number;
  min_criticality: number; active: boolean; sort_order: number;
};

function QuestionForm({ q }: { q?: Q }) {
  return (
    <form action={saveQuestion} className="stack">
      {q && <input type="hidden" name="id" value={q.id} />}
      <div className="row">
        <label>Código<input name="code" defaultValue={q?.code ?? ""} required maxLength={20} style={{ width: 90 }} /></label>
        <label>Dominio
          <select name="domain" defaultValue={q?.domain ?? "seguridad"}>
            {Object.entries(TP_DOMAIN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Peso
          <select name="weight" defaultValue={String(q?.weight ?? 1)}>
            <option value="1">1 · normal</option><option value="2">2 · importante</option><option value="3">3 · esencial</option>
          </select>
        </label>
        <label>Aplica desde criticidad
          <select name="min_criticality" defaultValue={String(q?.min_criticality ?? 1)}>
            {Object.entries(ASSET_CRITICALITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Orden<input name="sort_order" type="number" defaultValue={q?.sort_order ?? 0} style={{ width: 80 }} /></label>
        <label className="check"><input type="checkbox" name="active" defaultChecked={q?.active ?? true} /> Activa</label>
      </div>
      <label>Pregunta<textarea name="question" defaultValue={q?.question ?? ""} rows={2} required maxLength={500} /></label>
      <label>Qué evidencia pedir<textarea name="guidance" defaultValue={q?.guidance ?? ""} rows={1} maxLength={1000} /></label>
      <div><button type="submit">{q ? "Guardar" : "Agregar pregunta"}</button></div>
    </form>
  );
}

export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const ctx = await requirePermission("third_parties.read");
  const sp = await searchParams;
  const canWrite = ctx.can("third_parties.write");
  const supabase = await createClient();
  const { data } = await supabase.from("third_party_questions").select("*").order("sort_order").order("code");
  const qs = (data ?? []) as Q[];
  return (
    <>
      <div className="head">
        <p className="small"><Link href="/terceros">← Terceros</Link></p>
        <h1>Banco de preguntas</h1>
        <p className="lead">
          Cuestionario de debida diligencia para proveedores y aliados. Cada evaluación copia las preguntas activas que aplican a la
          criticidad del tercero; si cambias una pregunta, el cambio aplica a las evaluaciones nuevas.
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />
      <section className="panel">
        <div className="tablewrap">
          <table>
            <thead><tr><th>Código</th><th>Dominio</th><th>Pregunta</th><th>Peso</th><th>Desde criticidad</th><th>Estado</th></tr></thead>
            <tbody>
              {qs.map((q) => (
                <tr key={q.id}>
                  <td className="mono">{q.code}</td>
                  <td className="small">{label(TP_DOMAIN, q.domain)}</td>
                  <td>
                    {canWrite ? (
                      <details>
                        <summary>{q.question}</summary>
                        <div style={{ marginTop: 8 }}><QuestionForm q={q} /></div>
                      </details>
                    ) : q.question}
                    {q.guidance && <div className="small muted">{q.guidance}</div>}
                  </td>
                  <td>{q.weight}</td>
                  <td className="small">{label(ASSET_CRITICALITY, q.min_criticality)}</td>
                  <td>{q.active ? <span className="tag good">Activa</span> : <span className="tag">Inactiva</span>}</td>
                </tr>
              ))}
              {qs.length === 0 && <tr><td colSpan={6} className="muted">Aún no hay preguntas. Carga las preguntas base o crea las tuyas.</td></tr>}
            </tbody>
          </table>
        </div>
        {canWrite && (
          <form action={seedQuestions} className="row" style={{ marginTop: 10 }}>
            <button type="submit" className="ghost">{qs.length ? "Restaurar las preguntas base que falten" : "Cargar las 16 preguntas base"}</button>
            <span className="small muted">Basadas en ISO/IEC 27001:2022 (5.19 a 5.23) y la Ley 1581 de 2012. No cambia las que ya editaste.</span>
          </form>
        )}
      </section>
      {canWrite && (
        <section className="panel">
          <details>
            <summary>Nueva pregunta</summary>
            <div style={{ marginTop: 10 }}><QuestionForm /></div>
          </details>
        </section>
      )}
    </>
  );
}
