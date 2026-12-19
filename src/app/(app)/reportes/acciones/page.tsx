import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { ACTION_STATUS, label, PLAN_ORIGIN, PRIORITY } from "@/lib/labels";
import { loadActionRows } from "@/lib/report-actions";
import PrintButton from "@/components/print-button";

export const metadata: Metadata = { title: "Estado de los planes de acción" };

type SP = { origen?: string; estado?: string };

export default async function ActionsReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("reports.read");
  await requirePermission("plans.read");
  const sp = await searchParams;
  const rows = await loadActionRows(sp);
  const byPlan = new Map<string, typeof rows>();
  for (const r of rows) byPlan.set(r.plan_id, [...(byPlan.get(r.plan_id) ?? []), r]);
  const open = rows.filter((r) => r.status === "pendiente" || r.status === "en_curso");
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="report stack">
      <div className="row no-print">
        <Link href="/reportes">← Reportes</Link>
        <form method="get" className="row">
          <label>Origen
            <select name="origen" defaultValue={sp.origen ?? ""}>
              <option value="">Todos</option>
              {Object.entries(PLAN_ORIGIN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Estado
            <select name="estado" defaultValue={sp.estado ?? ""}>
              <option value="">Todos</option>
              <option value="abiertas">Abiertas</option>
              <option value="vencidas">Vencidas</option>
              {Object.entries(ACTION_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <button type="submit" className="ghost">Filtrar</button>
        </form>
        <PrintButton />
        {ctx.can("reports.export") && <a className="btn ghost" href={`/reportes/acciones/exportar${qs ? `?${qs}` : ""}`}>Descargar Excel</a>}
      </div>
      <section className="panel">
        <p className="small muted" style={{ margin: 0 }}>{ctx.organization.name} · {new Date().toISOString().slice(0, 10)}</p>
        <h1 style={{ margin: "4px 0" }}>Estado de los planes de acción</h1>
        <p className="small">
          {rows.length} actividades{sp.origen ? ` de origen ${label(PLAN_ORIGIN, sp.origen)}` : ""} · {open.length} abiertas ·{" "}
          {rows.filter((r) => r.overdue).length} vencidas · {rows.filter((r) => r.status === "terminada").length} terminadas
        </p>
      </section>
      {[...byPlan.values()].map((list) => {
        const p = list[0];
        const avg = Math.round(list.filter((r) => r.status !== "cancelada").reduce((acc, r) => acc + r.progress, 0) / Math.max(1, list.filter((r) => r.status !== "cancelada").length));
        return (
          <section key={p.plan_id} className="panel">
            <h2>{p.plan_code} · {p.plan_title} <span className="small muted">({label(PLAN_ORIGIN, p.origin)} · avance {avg} %)</span></h2>
            <table>
              <thead><tr><th>Actividad</th><th>Responsable</th><th>Prioridad</th><th>Inicio</th><th>Vence</th><th>Estado</th><th>Avance</th></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className="small">{r.title}</td>
                    <td className="small">{r.owner ?? "—"}</td>
                    <td className="small">{label(PRIORITY, r.priority)}</td>
                    <td className="small">{r.start_on ?? "—"}</td>
                    <td className="small">{r.due_on ?? "—"}{r.overdue && <span className="tag crit">Vencida</span>}</td>
                    <td className="small">{label(ACTION_STATUS, r.status)}{r.completed_on ? ` ${r.completed_on}` : ""}</td>
                    <td className="small">{r.progress} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
      {rows.length === 0 && <p className="muted">No hay actividades con esos filtros.</p>}
    </div>
  );
}
