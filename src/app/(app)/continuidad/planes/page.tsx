import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import { PLAN_STATUS, PLAN_TYPE_SHORT, resultTone, EXERCISE_RESULT, statusTone } from "@/lib/continuity";
import Flash from "@/components/flash";
import ContinuitySubnav from "../subnav";
import PlanForm from "./plan-form";

export const metadata: Metadata = { title: "Planes de continuidad" };

type Plan = {
  id: string; code: string; title: string; plan_type: string; status: string; version_label: string; owner_id: string | null; owner_text: string | null;
  next_review_on: string | null; continuity_plan_processes: { process_id: string }[];
  continuity_exercises: { status: string; executed_on: string | null; result: string | null }[];
};

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; ver?: string }> }) {
  const ctx = await requirePermission("continuity.read");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("continuity_plans")
      .select("id, code, title, plan_type, status, version_label, owner_id, owner_text, next_review_on, continuity_plan_processes(process_id), continuity_exercises(status, executed_on, result)")
      .order("code"),
    getPeople(),
  ]);
  const person = new Map(people.map((p) => [p.id, p.label]));
  const all = (data ?? []) as unknown as Plan[];
  const list = sp.ver === "todos" ? all : all.filter((p) => p.status !== "obsoleto");
  const today = new Date().toISOString().slice(0, 10);
  const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  return (
    <>
      <div className="head">
        <h1>Planes de continuidad</h1>
        <p className="lead">
          Planes de continuidad del negocio (BCP), de recuperación de TI (DRP), de gestión de crisis y de comunicaciones: procesos que
          cubren, criterios de activación, estrategia, pasos por fase y árbol de contactos. Se aprueban, se revisan y se prueban.
        </p>
      </div>
      <ContinuitySubnav active="/continuidad/planes" />
      <Flash error={sp.error} ok={sp.ok} />
      <section className="panel">
        <div className="tablewrap">
          <table>
            <thead><tr><th>Plan</th><th>Tipo</th><th>Procesos</th><th>Responsable</th><th>Estado</th><th>Revisión</th><th>Última prueba</th></tr></thead>
            <tbody>
              {list.map((p) => {
                const last = p.continuity_exercises.filter((e) => e.status === "ejecutada" && e.executed_on).sort((a, b) => (b.executed_on ?? "").localeCompare(a.executed_on ?? ""))[0];
                return (
                  <tr key={p.id}>
                    <td><Link href={`/continuidad/planes/${p.id}`}>{p.title}</Link> <span className="mono muted small">{p.code} v{p.version_label}</span></td>
                    <td className="small">{label(PLAN_TYPE_SHORT, p.plan_type)}</td>
                    <td className="small">{p.continuity_plan_processes.length}</td>
                    <td className="small">{(p.owner_id ? person.get(p.owner_id) : p.owner_text) || "—"}</td>
                    <td><span className={`tag ${statusTone(p.status)}`}>{label(PLAN_STATUS, p.status)}</span></td>
                    <td className="small">{p.next_review_on ?? "—"}{p.status === "aprobado" && p.next_review_on && p.next_review_on < today && <span className="tag crit">Vencida</span>}</td>
                    <td className="small">
                      {last ? <>{last.executed_on} <span className={`tag ${resultTone(last.result)}`}>{label(EXERCISE_RESULT, last.result)}</span></> : <span className="muted">Nunca</span>}
                      {p.status === "aprobado" && (!last || (last.executed_on ?? "") < yearAgo) && <span className="tag warn">Probar</span>}
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && <tr><td colSpan={7} className="muted">Aún no hay planes.</td></tr>}
            </tbody>
          </table>
        </div>
        {all.some((p) => p.status === "obsoleto") && <p className="small"><Link href={sp.ver === "todos" ? "/continuidad/planes" : "/continuidad/planes?ver=todos"}>{sp.ver === "todos" ? "Ocultar obsoletos" : "Ver también los obsoletos"}</Link></p>}
      </section>
      {ctx.can("continuity.write") && (
        <section className="panel">
          <details>
            <summary>Nuevo plan</summary>
            <div style={{ marginTop: 10 }}><PlanForm /></div>
          </details>
        </section>
      )}
    </>
  );
}
