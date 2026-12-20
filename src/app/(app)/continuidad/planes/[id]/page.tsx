import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import {
  CONTACT_ROLE, EXERCISE_RESULT, EXERCISE_STATUS, EXERCISE_TYPE, hoursLabel, PLAN_PHASE, PLAN_STATUS, PLAN_TYPE, resultTone, statusTone,
  TIER_SHORT, tierTone,
} from "@/lib/continuity";
import Flash from "@/components/flash";
import ContinuitySubnav from "../../subnav";
import PlanForm, { type PlanValues } from "../plan-form";
import { addContact, addStep, approvePlan, deletePlan, removeContact, removeStep, retirePlan } from "../../actions";

export const metadata: Metadata = { title: "Plan de continuidad" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };
type Step = { id: string; phase: string; sort_order: number; action: string; responsible: string | null; target_hours: number | null; resources: string | null };
type Contact = { id: string; role: string; profile_id: string | null; name: string | null; responsibility: string | null; phone: string | null; email: string | null; profile: { full_name: string; email: string } | null };

export default async function PlanPage({ params, searchParams }: Props) {
  const ctx = await requirePermission("continuity.read");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase.from("continuity_plans").select("*, document:documents(id, code, title)").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [{ data: procData }, { data: stepsData }, { data: contactsData }, { data: exData }, people] = await Promise.all([
    supabase.from("continuity_plan_processes").select("process:processes(id, name)").eq("plan_id", id),
    supabase.from("continuity_plan_steps").select("id, phase, sort_order, action, responsible, target_hours, resources").eq("plan_id", id).order("sort_order"),
    supabase.from("continuity_plan_contacts").select("id, role, profile_id, name, responsibility, phone, email, profile:profiles(full_name, email)").eq("plan_id", id).order("sort_order"),
    supabase.from("continuity_exercises").select("id, code, exercise_type, planned_on, executed_on, status, result, rto_target_hours, rto_achieved_hours").eq("plan_id", id).order("planned_on", { ascending: false }),
    getPeople(),
  ]);
  const processes = ((procData ?? []) as unknown as { process: { id: string; name: string } | null }[]).map((x) => x.process!).filter(Boolean);
  const { data: bia } = processes.length
    ? await supabase.from("bia_processes").select("id, process_id, tier, rto_hours, rpo_hours, analysis:bia_analyses!inner(status)")
        .in("process_id", processes.map((x) => x.id)).neq("analysis.status", "obsoleto")
    : { data: [] };
  const biaBy = new Map(((bia ?? []) as { id: string; process_id: string; tier: number | null; rto_hours: number | null; rpo_hours: number | null }[]).map((b) => [b.process_id, b]));
  const steps = (stepsData ?? []) as Step[];
  const contacts = (contactsData ?? []) as unknown as Contact[];
  const exercises = (exData ?? []) as { id: string; code: string; exercise_type: string; planned_on: string; executed_on: string | null; status: string; result: string | null; rto_target_hours: number | null; rto_achieved_hours: number | null }[];
  const person = new Map(people.map((x) => [x.id, x.label]));
  const canWrite = ctx.can("continuity.write") && p.status !== "obsoleto";
  const canApprove = ctx.can("continuity.approve");
  const minRto = Math.min(...processes.map((x) => Number(biaBy.get(x.id)?.rto_hours ?? Infinity)));
  const recoveryHours = Math.max(0, ...steps.filter((s) => s.phase !== "retorno" && s.phase !== "restauracion").map((s) => Number(s.target_hours ?? 0)));
  const doc = p.document as { id: string; code: string; title: string } | null;

  return (
    <>
      <div className="head">
        <h1>{p.title} <span className="mono muted small">{p.code} v{p.version_label}</span></h1>
        <p className="lead">
          <span className={`tag ${statusTone(p.status)}`}>{label(PLAN_STATUS, p.status)}</span> {label(PLAN_TYPE, p.plan_type)}
          {" "}· responsable {(p.owner_id ? person.get(p.owner_id) : p.owner_text) || "sin asignar"}
          {p.approved_at && <> · aprobado el {String(p.approved_at).slice(0, 10)}</>}
          {p.next_review_on && <> · revisión {p.next_review_on}</>}
          {doc && <> · documento <Link href={`/documentos/${doc.id}`}>{doc.code}</Link></>}
        </p>
      </div>
      <ContinuitySubnav active="/continuidad/planes" />
      <Flash error={sp.error} ok={sp.ok} />

      <section className="panel row">
        <Link className="btn ghost" href={`/continuidad/planes/${p.id}/imprimir`}>Ver e imprimir el plan</Link>
        {canApprove && p.status === "borrador" && (
          <form action={approvePlan} className="row">
            <input type="hidden" name="id" value={p.id} />
            <label className="small">Revisar en
              <select name="months" defaultValue="12"><option value="6">6 meses</option><option value="12">12 meses</option><option value="24">24 meses</option></select>
            </label>
            <button type="submit">Aprobar plan</button>
          </form>
        )}
        {ctx.can("continuity.write") && p.status === "aprobado" && <Link className="btn ghost" href={`/continuidad/pruebas?plan=${p.id}`}>Programar prueba</Link>}
        {canApprove && p.status !== "obsoleto" && (
          <form action={retirePlan} style={{ marginLeft: "auto" }}><input type="hidden" name="id" value={p.id} /><button type="submit" className="ghost">Marcar obsoleto</button></form>
        )}
      </section>
      {p.status === "aprobado" && canWrite && <p className="small muted">Cualquier cambio en este plan aprobado lo devuelve a borrador hasta una nueva aprobación.</p>}

      <section className="panel">
        <h2>Procesos cubiertos</h2>
        {processes.length === 0 ? <p className="muted small">El plan aún no cubre procesos (edita el plan).</p> : (
          <table>
            <thead><tr><th>Proceso</th><th>Nivel BIA</th><th>RTO</th><th>RPO</th></tr></thead>
            <tbody>
              {processes.map((x) => {
                const b = biaBy.get(x.id);
                return (
                  <tr key={x.id}>
                    <td>{b ? <Link href={`/continuidad/bia/proceso/${b.id}`}>{x.name}</Link> : x.name}</td>
                    <td>{b?.tier ? <span className={`tag ${tierTone(b.tier)}`}>{label(TIER_SHORT, b.tier)}</span> : <span className="small muted">Sin BIA</span>}</td>
                    <td className="small">{hoursLabel(b?.rto_hours)}</td>
                    <td className="small">{hoursLabel(b?.rpo_hours)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {Number.isFinite(minRto) && recoveryHours > minRto && (
          <div className="alert error small" style={{ marginTop: 8 }}>
            Los pasos de activación, respuesta y recuperación suman hasta {hoursLabel(recoveryHours)}, más que el RTO más exigente de los procesos cubiertos ({hoursLabel(minRto)}).
          </div>
        )}
      </section>

      <section className="panel small">
        <h2>Contenido</h2>
        <p style={{ whiteSpace: "pre-wrap" }}><b>Objetivo:</b> {p.objective ?? "—"}</p>
        <p style={{ whiteSpace: "pre-wrap" }}><b>Alcance:</b> {p.scope ?? "—"}</p>
        <p style={{ whiteSpace: "pre-wrap" }}><b>Criterios de activación:</b> {p.activation_criteria ?? <span className="tag warn">Pendiente</span>}</p>
        <p style={{ whiteSpace: "pre-wrap" }}><b>Estrategia:</b> {p.strategy ?? "—"}</p>
        {canWrite && (
          <details>
            <summary>Editar plan</summary>
            <div style={{ marginTop: 10 }}><PlanForm plan={p as PlanValues} processIds={new Set(processes.map((x) => x.id))} /></div>
          </details>
        )}
      </section>

      <section className="panel" id="contactos">
        <h2>Árbol de contactos</h2>
        <table>
          <thead><tr><th>Rol</th><th>Nombre</th><th>Responsabilidad</th><th>Teléfono</th><th>Correo</th>{canWrite && <th />}</tr></thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.id}>
                <td className="small">{label(CONTACT_ROLE, c.role)}</td>
                <td className="small">{c.profile?.full_name ?? c.name}</td>
                <td className="small">{c.responsibility ?? ""}</td>
                <td className="small">{c.phone ?? ""}</td>
                <td className="small">{c.email ?? c.profile?.email ?? ""}</td>
                {canWrite && (
                  <td><form action={removeContact}><input type="hidden" name="plan_id" value={p.id} /><input type="hidden" name="id" value={c.id} /><button type="submit" className="link small">✕</button></form></td>
                )}
              </tr>
            ))}
            {contacts.length === 0 && <tr><td colSpan={6} className="muted">Sin contactos. El plan necesita al menos un líder.</td></tr>}
          </tbody>
        </table>
        {canWrite && (
          <form action={addContact} className="row" style={{ marginTop: 10 }}>
            <input type="hidden" name="plan_id" value={p.id} />
            <label>Rol
              <select name="role" defaultValue={contacts.some((c) => c.role === "lider") ? "equipo" : "lider"}>
                {Object.entries(CONTACT_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Usuario
              <select name="profile_id" defaultValue="" style={{ maxWidth: 200 }}>
                <option value="">(externo)</option>
                {people.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            <label>o nombre<input name="name" maxLength={120} /></label>
            <label>Responsabilidad<input name="responsibility" maxLength={500} /></label>
            <label>Teléfono<input name="phone" maxLength={40} style={{ width: 130 }} /></label>
            <label>Correo<input name="email" type="email" maxLength={200} /></label>
            <button type="submit" className="ghost">Agregar</button>
          </form>
        )}
      </section>

      <section className="panel" id="pasos">
        <h2>Pasos del plan</h2>
        {Object.entries(PLAN_PHASE).map(([ph, title]) => {
          const list = steps.filter((s) => s.phase === ph);
          if (!list.length) return null;
          return (
            <div key={ph}>
              <h3>{title}</h3>
              <table>
                <thead><tr><th style={{ width: 40 }}>#</th><th>Acción</th><th>Responsable</th><th>Meta</th><th>Recursos</th>{canWrite && <th />}</tr></thead>
                <tbody>
                  {list.map((s, k) => (
                    <tr key={s.id}>
                      <td className="small">{k + 1}</td>
                      <td className="small" style={{ whiteSpace: "pre-wrap" }}>{s.action}</td>
                      <td className="small">{s.responsible ?? ""}</td>
                      <td className="small">{s.target_hours !== null ? hoursLabel(s.target_hours) : ""}</td>
                      <td className="small">{s.resources ?? ""}</td>
                      {canWrite && (
                        <td><form action={removeStep}><input type="hidden" name="plan_id" value={p.id} /><input type="hidden" name="id" value={s.id} /><button type="submit" className="link small">✕</button></form></td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
        {steps.length === 0 && <p className="muted small">Sin pasos. Agrega al menos uno de activación y uno de respuesta o recuperación.</p>}
        {canWrite && (
          <form action={addStep} className="stack" style={{ marginTop: 10 }}>
            <input type="hidden" name="plan_id" value={p.id} />
            <div className="row">
              <label>Fase
                <select name="phase" defaultValue={steps.length ? "recuperacion" : "activacion"}>
                  {Object.entries(PLAN_PHASE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>Orden<input type="number" name="sort_order" min={0} defaultValue={(steps.length + 1) * 10} style={{ width: 80 }} /></label>
              <label style={{ flex: 1, minWidth: 260 }}>Acción<input name="action" required maxLength={2000} /></label>
            </div>
            <div className="row">
              <label>Responsable<input name="responsible" maxLength={200} /></label>
              <label>Meta (horas desde la activación)<input name="target_hours" inputMode="decimal" style={{ width: 120 }} /></label>
              <label style={{ flex: 1 }}>Recursos<input name="resources" maxLength={1000} /></label>
              <button type="submit" className="ghost">Agregar paso</button>
            </div>
          </form>
        )}
      </section>

      <section className="panel">
        <h2>Pruebas</h2>
        <table>
          <thead><tr><th>Prueba</th><th>Tipo</th><th>Fecha</th><th>Estado</th><th>Resultado</th><th>RTO meta / logrado</th></tr></thead>
          <tbody>
            {exercises.map((e) => (
              <tr key={e.id}>
                <td><Link href={`/continuidad/pruebas/${e.id}`}>{e.code}</Link></td>
                <td className="small">{label(EXERCISE_TYPE, e.exercise_type)}</td>
                <td className="small">{e.executed_on ?? e.planned_on}</td>
                <td className="small">{label(EXERCISE_STATUS, e.status)}</td>
                <td>{e.result ? <span className={`tag ${resultTone(e.result)}`}>{label(EXERCISE_RESULT, e.result)}</span> : "—"}</td>
                <td className="small">{hoursLabel(e.rto_target_hours)} / {hoursLabel(e.rto_achieved_hours)}
                  {e.rto_achieved_hours !== null && e.rto_target_hours !== null && Number(e.rto_achieved_hours) > Number(e.rto_target_hours) && <span className="tag crit">Incumplido</span>}</td>
              </tr>
            ))}
            {exercises.length === 0 && <tr><td colSpan={6} className="muted">Este plan aún no se ha probado.</td></tr>}
          </tbody>
        </table>
      </section>

      {ctx.can("continuity.write") && p.status === "borrador" && !p.approved_at && (
        <form action={deletePlan}><input type="hidden" name="id" value={p.id} /><button type="submit" className="danger">Eliminar este plan en borrador</button></form>
      )}
    </>
  );
}
