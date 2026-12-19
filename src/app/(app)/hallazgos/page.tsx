import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPeople } from "@/lib/lookups";
import { label } from "@/lib/labels";
import { normalize } from "@/lib/text";
import { FINDING_SOURCE, FINDING_STATUS, FINDING_TYPE, findingStatusTone, findingTone, isNC } from "@/lib/auditing";
import Flash from "@/components/flash";
import FindingForm from "./finding-form";

export const metadata: Metadata = { title: "Hallazgos" };

type SP = { error?: string; ok?: string; q?: string; tipo?: string; estado?: string; origen?: string; ver?: string };
type Row = {
  id: string; code: string; title: string; finding_type: string; source: string; status: string; detected_on: string;
  due_on: string | null; owner_id: string | null; owner_text: string | null; root_cause: string | null;
  audit: { code: string } | null; process: { name: string } | null; actions: { status: string; due_on: string | null }[];
};

export default async function FindingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("findings.read");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data }, people] = await Promise.all([
    supabase.from("findings")
      .select("id, code, title, finding_type, source, status, detected_on, due_on, owner_id, owner_text, root_cause, audit:audits(code), process:processes(name), actions(status, due_on)")
      .order("detected_on", { ascending: false }).limit(5000),
    getPeople(),
  ]);
  const all = (data ?? []) as unknown as Row[];
  const person = new Map(people.map((p) => [p.id, p.label]));
  const today = new Date().toISOString().slice(0, 10);
  const live = (f: Row) => f.status !== "cerrado" && f.status !== "anulado";
  const overdue = (f: Row) => live(f) && ((f.due_on !== null && f.due_on < today)
    || f.actions.some((a) => a.status !== "terminada" && a.status !== "cancelada" && a.due_on !== null && a.due_on < today));
  const noCause = (f: Row) => live(f) && isNC(f.finding_type) && !f.root_cause;

  const estado = sp.estado ?? "abiertos";
  const term = normalize(sp.q);
  const visible = all.filter((f) => {
    if (estado === "abiertos" && !live(f)) return false;
    if (estado !== "abiertos" && estado !== "todos" && f.status !== estado) return false;
    if (term && !normalize(`${f.code} ${f.title} ${f.audit?.code ?? ""}`).includes(term)) return false;
    if (sp.tipo && f.finding_type !== sp.tipo) return false;
    if (sp.origen && f.source !== sp.origen) return false;
    if (sp.ver === "vencidos" && !overdue(f)) return false;
    if (sp.ver === "sin_causa" && !noCause(f)) return false;
    return true;
  });
  const openNC = all.filter((f) => live(f) && isNC(f.finding_type));
  const closedNC = all.filter((f) => f.status === "cerrado" && isNC(f.finding_type));
  const kpi = (href: string, value: number | string, text: string, warn = false) => (
    <Link href={href} className={`kpi ${warn ? "warn" : ""}`} style={{ textDecoration: "none", color: "inherit" }}><b>{value}</b><small>{text}</small></Link>
  );

  return (
    <>
      <div className="head">
        <h1>Hallazgos y acciones correctivas</h1>
        <p className="lead">
          No conformidades, observaciones y oportunidades de mejora de auditorías y de otras fuentes (incidentes, revisión por la
          dirección, quejas). Para cada no conformidad: corrección, causa raíz, acciones y verificación de eficacia (ISO/IEC 27001, 10.2).
        </p>
      </div>
      <Flash error={sp.error} ok={sp.ok} />
      <div className="kpis">
        {kpi("/hallazgos?tipo=nc_mayor", openNC.filter((f) => f.finding_type === "nc_mayor").length, "NC mayores abiertas", openNC.some((f) => f.finding_type === "nc_mayor"))}
        {kpi("/hallazgos?tipo=nc_menor", openNC.filter((f) => f.finding_type === "nc_menor").length, "NC menores abiertas")}
        {kpi("/hallazgos?estado=por_verificar", all.filter((f) => f.status === "por_verificar").length, "por verificar eficacia")}
        {kpi("/hallazgos?ver=vencidos", all.filter(overdue).length, "con fecha vencida", all.some(overdue))}
        {kpi("/hallazgos?ver=sin_causa", all.filter(noCause).length, "NC sin análisis de causa", all.some(noCause))}
        {kpi("/hallazgos?estado=cerrado", closedNC.length ? `${Math.round((100 * closedNC.length) / (closedNC.length + openNC.length))} %` : "—", "NC cerradas")}
      </div>

      <section className="panel">
        <form method="get" className="row">
          {sp.ver && <input type="hidden" name="ver" value={sp.ver} />}
          <label style={{ flex: 1, minWidth: 200 }}>Buscar<input name="q" defaultValue={sp.q ?? ""} placeholder="Código, texto o auditoría" /></label>
          <label>Tipo
            <select name="tipo" defaultValue={sp.tipo ?? ""}>
              <option value="">Todos</option>
              {Object.entries(FINDING_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Origen
            <select name="origen" defaultValue={sp.origen ?? ""}>
              <option value="">Todos</option>
              {Object.entries(FINDING_SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Estado
            <select name="estado" defaultValue={estado}>
              <option value="abiertos">Sin cerrar</option>
              {Object.entries(FINDING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              <option value="todos">Todos</option>
            </select>
          </label>
          <button type="submit">Filtrar</button>
          <Link href="/hallazgos" className="small">Quitar filtros</Link>
        </form>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Hallazgo</th><th>Tipo</th><th>Origen</th><th>Proceso</th><th>Responsable</th><th>Acciones</th><th>Fecha límite</th><th>Estado</th></tr></thead>
            <tbody>
              {visible.slice(0, 1000).map((f) => {
                const done = f.actions.filter((a) => a.status === "terminada" || a.status === "cancelada").length;
                return (
                  <tr key={f.id}>
                    <td><Link href={`/hallazgos/${f.id}`}>{f.code}</Link> <span className="small">{f.title}</span></td>
                    <td><span className={`tag ${findingTone(f.finding_type)}`}>{label(FINDING_TYPE, f.finding_type)}</span></td>
                    <td className="small">{label(FINDING_SOURCE, f.source)}{f.audit ? ` · ${f.audit.code}` : ""}</td>
                    <td className="small">{f.process?.name ?? "—"}</td>
                    <td className="small">{(f.owner_id ? person.get(f.owner_id) : f.owner_text) || <span className="muted">Sin asignar</span>}</td>
                    <td className="small">{f.actions.length ? `${done}/${f.actions.length}` : "—"}</td>
                    <td className="small">{f.due_on ?? "—"}{overdue(f) && <span className="tag crit">Vencido</span>}</td>
                    <td><span className={`tag ${findingStatusTone(f.status)}`}>{label(FINDING_STATUS, f.status)}</span></td>
                  </tr>
                );
              })}
              {visible.length === 0 && <tr><td colSpan={8} className="muted">{all.length ? "Ningún hallazgo coincide con los filtros." : "Aún no hay hallazgos."}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <a className="btn ghost" href="/hallazgos/exportar">Descargar Excel</a>
        </div>
      </section>

      {ctx.can("findings.write") && (
        <section className="panel">
          <details>
            <summary>Registrar un hallazgo de otra fuente</summary>
            <p className="small muted">Los hallazgos de auditoría se registran desde la lista de verificación de cada auditoría.</p>
            <FindingForm />
          </details>
        </section>
      )}
    </>
  );
}
