import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import { CONTACT_ROLE, hoursLabel, PLAN_PHASE, PLAN_STATUS, PLAN_TYPE, TIER_SHORT } from "@/lib/continuity";
import PrintButton from "@/components/print-button";

export const metadata: Metadata = { title: "Plan de continuidad" };

export default async function PlanPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("continuity.read");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data: p } = await supabase.from("continuity_plans").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [{ data: procData }, { data: steps }, { data: contacts }, people] = await Promise.all([
    supabase.from("continuity_plan_processes").select("process:processes(id, name)").eq("plan_id", id),
    supabase.from("continuity_plan_steps").select("phase, action, responsible, target_hours, resources").eq("plan_id", id).order("sort_order"),
    supabase.from("continuity_plan_contacts").select("role, name, responsibility, phone, email, profile:profiles(full_name, email)").eq("plan_id", id).order("sort_order"),
    getPeople(),
  ]);
  const processes = ((procData ?? []) as unknown as { process: { id: string; name: string } | null }[]).map((x) => x.process!).filter(Boolean);
  const { data: bia } = processes.length
    ? await supabase.from("bia_processes").select("process_id, tier, rto_hours, rpo_hours, mbco, workaround, analysis:bia_analyses!inner(status)")
        .in("process_id", processes.map((x) => x.id)).neq("analysis.status", "obsoleto")
    : { data: [] };
  const biaBy = new Map(((bia ?? []) as { process_id: string; tier: number | null; rto_hours: number | null; rpo_hours: number | null; mbco: string | null; workaround: string | null }[]).map((b) => [b.process_id, b]));
  const person = new Map(people.map((x) => [x.id, x.label]));
  const st = (steps ?? []) as { phase: string; action: string; responsible: string | null; target_hours: number | null; resources: string | null }[];
  const ct = (contacts ?? []) as unknown as { role: string; name: string | null; responsibility: string | null; phone: string | null; email: string | null; profile: { full_name: string; email: string } | null }[];
  return (
    <div className="report stack">
      <div className="row no-print">
        <Link href={`/continuidad/planes/${id}`}>← Volver al plan</Link>
        <PrintButton />
        {p.status !== "aprobado" && <span className="small muted">Borrador: no está aprobado.</span>}
      </div>
      <section className="panel">
        <p className="small muted" style={{ margin: 0 }}>{ctx.organization.name} · {label(PLAN_TYPE, p.plan_type)}</p>
        <h1 style={{ margin: "4px 0" }}>{p.title}</h1>
        <table>
          <tbody>
            <tr><th style={{ width: 200 }}>Código y versión</th><td>{p.code} · v{p.version_label} · {label(PLAN_STATUS, p.status)}</td></tr>
            <tr><th>Responsable</th><td>{(p.owner_id ? person.get(p.owner_id) : p.owner_text) || "—"}</td></tr>
            <tr><th>Aprobación</th><td>{p.approved_at ? `${String(p.approved_at).slice(0, 10)} · ${person.get(p.approved_by) ?? "—"}` : "Pendiente"}</td></tr>
            <tr><th>Próxima revisión</th><td>{p.next_review_on ?? "—"}</td></tr>
          </tbody>
        </table>
      </section>
      <section className="panel">
        <h2>1. Objetivo y alcance</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>{p.objective ?? "—"}</p>
        <p style={{ whiteSpace: "pre-wrap" }}>{p.scope ?? ""}</p>
      </section>
      <section className="panel">
        <h2>2. Procesos y objetivos de recuperación</h2>
        <table>
          <thead><tr><th>Proceso</th><th>Nivel</th><th>RTO</th><th>RPO</th><th>Nivel mínimo de servicio</th><th>Alternativa</th></tr></thead>
          <tbody>
            {processes.map((x) => {
              const b = biaBy.get(x.id);
              return <tr key={x.id}><td>{x.name}</td><td>{b?.tier ? label(TIER_SHORT, b.tier) : "—"}</td><td>{hoursLabel(b?.rto_hours)}</td><td>{hoursLabel(b?.rpo_hours)}</td><td className="small">{b?.mbco ?? ""}</td><td className="small">{b?.workaround ?? ""}</td></tr>;
            })}
          </tbody>
        </table>
      </section>
      <section className="panel">
        <h2>3. Criterios de activación</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>{p.activation_criteria ?? "—"}</p>
      </section>
      <section className="panel">
        <h2>4. Estrategia</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>{p.strategy ?? "—"}</p>
      </section>
      <section className="panel">
        <h2>5. Árbol de contactos</h2>
        <table>
          <thead><tr><th>Rol</th><th>Nombre</th><th>Responsabilidad</th><th>Teléfono</th><th>Correo</th></tr></thead>
          <tbody>{ct.map((c, k) => <tr key={k}><td>{label(CONTACT_ROLE, c.role)}</td><td>{c.profile?.full_name ?? c.name}</td><td className="small">{c.responsibility ?? ""}</td><td>{c.phone ?? ""}</td><td className="small">{c.email ?? c.profile?.email ?? ""}</td></tr>)}</tbody>
        </table>
      </section>
      <section className="panel">
        <h2>6. Procedimiento</h2>
        {Object.entries(PLAN_PHASE).map(([ph, title]) => {
          const list = st.filter((s) => s.phase === ph);
          if (!list.length) return null;
          return (
            <div key={ph}>
              <h3>{title}</h3>
              <table>
                <thead><tr><th style={{ width: 30 }}>#</th><th>Acción</th><th>Responsable</th><th>Meta</th><th>Recursos</th></tr></thead>
                <tbody>{list.map((s, k) => <tr key={k}><td>{k + 1}</td><td style={{ whiteSpace: "pre-wrap" }}>{s.action}</td><td className="small">{s.responsible ?? ""}</td><td className="small">{s.target_hours !== null ? hoursLabel(s.target_hours) : ""}</td><td className="small">{s.resources ?? ""}</td></tr>)}</tbody>
              </table>
            </div>
          );
        })}
      </section>
      <p className="small muted">Generado por la Plataforma GRC el {new Date().toISOString().slice(0, 10)}. Mantén una copia impresa o fuera de línea disponible durante una contingencia.</p>
    </div>
  );
}
